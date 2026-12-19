import { useContext, useState, useEffect, useRef, useCallback, useMemo } from "react";
import LigandContext from "../../../context/LigandContext";
import { Button, Card, Grid, Modal, Loader, Text, Group, Badge, Switch, NumberInput } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { useDisclosure } from "@mantine/hooks";
import TargetContext from "../../../context/TargetContext";
import TrashContext from "../../../context/TrashContext";
import RDKitContext from "../../../context/RDKitContext";
import { round } from "mathjs";
import NotificationContext from "../../../context/NotificationContext";
import { rdkitRpc, rdkitRequestId } from "../../../components/utils/rdkit_rpc";
import useTable from "../../../hooks/useTable";
import TableFooter from "../../ui-comps/TableFooter";
import GlossaryTip from "../../ui-comps/GlossaryTip";
import FAQComp from "../../ui-comps/FAQComp";

const CARD_WIDTH = 250;
const CARD_HEIGHT = 200;
const CARDS_PER_PAGE = 12;
// A series counts as an "activity cliff" only when BOTH hold (tunable in
// the UI below, these are just the starting defaults):
// - significance: p < cliffPThreshold - this core's molecules' activity
//   distribution is unlikely to match the rest of the dataset by chance.
// - effect size: KS D-statistic >= cliffDThreshold - the two
//   distributions are actually separated by a meaningful amount, not just
//   "detectably different". D is bounded in [0, 1] and, unlike the
//   p-value, doesn't shrink just because a series has a large count - a
//   big series with a barely-there shift in activity has small D even
//   though it may still cross the p-value bar easily.
const DEFAULT_CLIFF_P_THRESHOLD = 0.05;
const DEFAULT_CLIFF_D_THRESHOLD = 0.4;
// Stable fallback reference - `?? []` would otherwise allocate a new empty
// array every render, and useTable's effect depends on its `data` argument
// by reference, so a fresh array each render re-fires it forever.
const EMPTY_CORES: any[] = [];

type SvgItem = { key: string; structure: string; subStructure?: string };

// Batch-renders molecule SVGs in the RDKit worker instead of each card
// loading its own RDKit instance and drawing on the main thread (which is
// what made Common Motifs struggle once there were many cards on screen).
function useMoleculeSvgs(rdkit: any, items: SvgItem[]) {
  const [svgs, setSvgs] = useState<Record<string, string | null>>({});
  const cacheRef = useRef<Record<string, string | null>>({});
  const itemsKey = items.map((it) => `${it.key}::${it.structure}::${it.subStructure ?? ""}`).join("|");

  useEffect(() => {
    if (!rdkit || items.length === 0) return;
    const missing = items.filter((it) => !(it.key in cacheRef.current));
    if (missing.length === 0) return;

    let cancelled = false;
    const id = rdkitRequestId("render_svgs");
    rdkitRpc(
      rdkit,
      {
        function: "render_svgs",
        id,
        items: missing.map((it) => ({ id: it.key, structure: it.structure, subStructure: it.subStructure })),
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
      },
      "render_svgs",
    )
      .then((data) => {
        if (cancelled) return;
        const next = { ...cacheRef.current };
        for (const r of data.results) next[r.id] = r.svg;
        cacheRef.current = next;
        setSvgs(next);
      })
      .catch((e) => console.error("render_svgs failed:", e));

    return () => {
      cancelled = true;
    };
    // itemsKey captures everything items would - avoids re-fetching on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rdkit, itemsKey]);

  return svgs;
}

function MoleculeSvgCard({ svg }: { svg: string | null | undefined }) {
  if (svg === undefined) {
    return (
      <Group justify="center" style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}>
        <Loader size="sm" />
      </Group>
    );
  }
  if (svg === null) {
    return (
      <Group justify="center" style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}>
        <Text size="xs" c="dimmed">Render error.</Text>
      </Group>
    );
  }
  return (
    <div
      style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export default function MMA() {
  const { ligand } = useContext(LigandContext);
  // If your TargetContext exposes setTarget, this will update the global target.
  // If not, `setTarget` will be undefined and we fallback to local loaded flag.
  const { target, setTarget } = useContext(TargetContext);
  const { addTrash } = useContext(TrashContext);
  const { rdkit } = useContext(RDKitContext);
  const [opened, { open, close }] = useDisclosure(false);
  const [scaffCoreLoaded, setScaffCoresLoaded] = useState(false);
  const [specificMolArray, setSpecificMolArray] = useState([]);
  const [page, setPage] = useState(1);
  const [modalPage, setModalPage] = useState(1);
  const [cliffsOnly, setCliffsOnly] = useState(false);
  const [cliffPThreshold, setCliffPThreshold] = useState(DEFAULT_CLIFF_P_THRESHOLD);
  const [cliffDThreshold, setCliffDThreshold] = useState(DEFAULT_CLIFF_D_THRESHOLD);
  const currentRequestId = useRef(null);
  const mounted = useRef(true);
  const prevOnMessage = useRef(null);
  const { notifications, pushNotification } = useContext(NotificationContext);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // derive loaded from target so navigating back doesn't show loader if target already has results
  useEffect(() => {
    if (target && Array.isArray(target.scaffCores) && target.scaffCores.length > 0) {
      setScaffCoresLoaded(true);
    } else {
      setScaffCoresLoaded(false);
    }
  }, [target]);

  // worker message handling using rdkit.onmessage (since rdkit is a real Worker)
  useEffect(() => {
    if (!rdkit) return;

    // preserve any existing onmessage handler to restore on cleanup
    prevOnMessage.current = rdkit.onmessage;

    function handleMessage(event) {
      const data = event.data || {};
      // ignore unrelated messages
      if (!data.id) return;

      // only accept responses meant for the current request
      if (currentRequestId.current && data.id === currentRequestId.current) {
        // scaffoldArrayGetter's processScaffoldResults posts
        // { id, function: 'mma', data: [filteredArrayOfScaffolds, massive_array] }
        if (data.function === "mma" && data.data) {
          if (typeof setTarget === "function") {
            setTarget(prev => ({ ...prev, scaffCores: data.data }));
          } else if (mounted.current) {
            setScaffCoresLoaded(true);
          }

          // clear current request id
          currentRequestId.current = null;
        }
      }
    }

    // attach handler
    rdkit.onmessage = handleMessage;

    // cleanup - restore previous handler to avoid clobbering other users of the worker
    return () => {
      try {
        rdkit.onmessage = prevOnMessage.current || null;
      } catch (err) {
        // ignore if worker already terminated
      }
    };
  }, [rdkit, setTarget]);

  const mmaRunner = useCallback(() => {
    
    if (!rdkit) return;

    const requestId = `mma_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    currentRequestId.current = requestId;
    pushNotification({ message: "Running Matched Molecular Analysis...", id: requestId, done: false, autoClose: false });
    // optimistic UX: mark as not loaded while running (target-derived effect will override if context already had results)
    setScaffCoresLoaded(false);

    rdkit.postMessage({
      function: "mma",
      id: requestId,
      mol_data: ligand,
      activity_columns: target?.activity_columns ?? [],
      formStuff: null,
    });
  }, [rdkit, ligand, target]);

  function scaffoldFinder(cores) {
    if (!target || !target.scaffCores) return;
    // your original selection logic
    const selectedArrays = target.scaffCores[1].filter((array) => array[1] === cores);
    setSpecificMolArray(selectedArrays);
    setModalPage(1);
    open();
  }

  function deleteSeries(coreSmiles) {
    if (typeof setTarget !== "function" || !target?.scaffCores) return;
    const shortLabel = `${coreSmiles.slice(0, 40)}${coreSmiles.length > 40 ? "…" : ""}`;
    if (!window.confirm(`Delete this matched molecular series ("${shortLabel}")? You can undo this from the Recycle Bin.`)) {
      return;
    }

    const removedCore = target.scaffCores[0].find((c) => c[0] === coreSmiles);
    const removedRows = target.scaffCores[1].filter((row) => row[1] === coreSmiles);

    setTarget(prev => ({
      ...prev,
      scaffCores: [
        prev.scaffCores[0].filter((c) => c[0] !== coreSmiles),
        prev.scaffCores[1].filter((row) => row[1] !== coreSmiles),
      ],
    }));

    addTrash({
      label: shortLabel,
      kind: `MMA series (${removedRows.length} molecule${removedRows.length === 1 ? "" : "s"})`,
      restore: () => {
        setTarget(prev => {
          // The dataset can have been reset (scaffCores back to []) or re-run
          // between the delete and the restore - nothing to put this series
          // back into in that case.
          const cores = prev.scaffCores?.[0];
          const rows = prev.scaffCores?.[1];
          if (!Array.isArray(cores) || !Array.isArray(rows)) return prev;
          if (cores.some((c) => c[0] === coreSmiles)) return prev; // already restored/re-added
          return {
            ...prev,
            scaffCores: [
              removedCore ? [...cores, removedCore] : cores,
              [...rows, ...removedRows],
            ],
          };
        });
      },
    });
  }

  const isRunning = notifications.some(n => n.id.startsWith("mma_") && !n.done);

  const isCliff = (core) => core[1][1] < cliffPThreshold && core[1][2] >= cliffDThreshold;
  const allCoresUnfiltered = target?.scaffCores?.[0] ?? EMPTY_CORES;
  const allCores = useMemo(
    () => (cliffsOnly ? allCoresUnfiltered.filter(isCliff) : allCoresUnfiltered),
    [allCoresUnfiltered, cliffsOnly, cliffPThreshold, cliffDThreshold],
  );
  const { slice: pageCores, range: coresRange } = useTable(allCores, page, CARDS_PER_PAGE);
  const { slice: pageMatched, range: matchedRange } = useTable(specificMolArray, modalPage, CARDS_PER_PAGE);

  const coreSvgs = useMoleculeSvgs(
    rdkit,
    pageCores.map((cores) => ({ key: cores[0], structure: cores[0] })),
  );
  const matchedSvgs = useMoleculeSvgs(
    rdkit,
    pageMatched.map((cores) => ({ key: `${cores[0]}::${cores[1]}`, structure: cores[0], subStructure: cores[1] })),
  );

  if (scaffCoreLoaded) {
    return (
      <div className="main-container">
        <FAQComp title="What counts as an 'activity cliff' here?">
          <Text size="sm" mb="xs">
            For each core (scaffold), this compares the activity values of molecules that share it against
            every other molecule's activity, using a Kolmogorov-Smirnov (KS) test - not a single pairwise
            R-group swap, but whether this core's whole group of molecules looks unusually potent/weak
            compared to the rest of the dataset.
          </Text>
          <Text size="sm" mb="xs">
            Two numbers gate the "Activity Cliff" label, and both matter: <b>p</b> is how unlikely that
            difference is to be chance (lower = more confident there's a real difference), and <b>D</b> is how
            big the difference actually is (0-1, unaffected by how many molecules share the core). Use p alone
            and a big, common series can look "significant" from sample size alone even when the actual shift
            in activity is small - D is what rules that out.
          </Text>
          <Text size="sm">
            Lower the p threshold or raise the D threshold for a stricter, more conservative list; raise p or
            lower D to see more borderline series.
          </Text>
        </FAQComp>

        <Group justify="space-between" mb="sm" mt="sm" wrap="wrap">
          <Switch
            label={`Show only activity cliffs (p < ${cliffPThreshold}, D ≥ ${cliffDThreshold})`}
            checked={cliffsOnly}
            onChange={(e) => { setCliffsOnly(e.currentTarget.checked); setPage(1); }}
          />
          <Group gap="sm">
            <NumberInput
              label={
                <Group gap={4} wrap="nowrap">
                  <span>p threshold</span>
                  <GlossaryTip>
                    Significance cutoff for the KS test. Lower = stricter (fewer false positives, but can miss
                    real cliffs in smaller series). 0.05 is the conventional "unlikely by chance" cutoff.
                  </GlossaryTip>
                </Group>
              }
              value={cliffPThreshold}
              min={0.0001}
              max={1}
              step={0.01}
              decimalScale={4}
              w={140}
              onChange={(v) => { setCliffPThreshold(Number(v)); setPage(1); }}
            />
            <NumberInput
              label={
                <Group gap={4} wrap="nowrap">
                  <span>D threshold</span>
                  <GlossaryTip>
                    Minimum effect size (KS D-statistic, 0-1): how separated this core's activity distribution
                    is from the rest of the dataset's, regardless of sample size. Raise it to only flag large,
                    unmistakable shifts; lower it to see subtler ones too.
                  </GlossaryTip>
                </Group>
              }
              value={cliffDThreshold}
              min={0}
              max={1}
              step={0.05}
              decimalScale={2}
              w={140}
              onChange={(v) => { setCliffDThreshold(Number(v)); setPage(1); }}
            />
          </Group>
          <Text size="sm" c="dimmed">{allCores.length} series</Text>
        </Group>

        <Grid grow>
          {pageCores.map((cores, key) => (
            <Grid.Col span={4} key={key}>
              <Card shadow="sm" padding="lg" radius="md" withBorder>
                <MoleculeSvgCard svg={coreSvgs[cores[0]]} />
                <br />
                <Group gap="xs">
                  <span>Count : {cores[1][0]}</span>
                  {isCliff(cores) && <Badge color="red" variant="light">Activity Cliff (p={cores[1][1].toFixed(3)}, D={cores[1][2].toFixed(2)})</Badge>}
                </Group>
                <br />
                <Group gap="xs">
                  <Button onClick={() => scaffoldFinder(cores[0])}>Matched Molecules</Button>
                  <Button color="red" variant="light" leftSection={<IconTrash size={14} />} onClick={() => deleteSeries(cores[0])}>
                    Delete Series
                  </Button>
                </Group>
              </Card>
            </Grid.Col>
          ))}
        </Grid>

        <Group justify="center" mt="md">
          <TableFooter range={coresRange} slice={pageCores} setPage={setPage} page={page} />
        </Group>

        <Modal opened={opened} onClose={close} size="75rem">
          <Grid grow>
            {pageMatched.map((cores, key) => (
              <Grid.Col key={key} span={4}><Card key={key}>
                <MoleculeSvgCard svg={matchedSvgs[`${cores[0]}::${cores[1]}`]} />
                <br />
                <span>{target.activity_columns[0]} : {round(cores[4], 2)}</span>
              </Card>
              </Grid.Col>
            ))}
          </Grid>
          <Group justify="center" mt="md">
            <TableFooter range={matchedRange} slice={pageMatched} setPage={setModalPage} page={modalPage} />
          </Group>
        </Modal>
      </div>
    );
  } else {
    return (
      <div className="main-container">
        <Button disabled={isRunning} onClick={mmaRunner}>{isRunning ? "Running Matched Molecular Analysis..." : "Run Matched Molecular Analysis"}</Button>
      </div>
    );
  }
}

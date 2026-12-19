"use client";

import { useState, useEffect, useRef, useContext, useMemo } from "react";
import LigandContext from "../../../context/LigandContext";
import Histogram from "../../../components/tools/toolViz/Histogram";
import RDKitContext from "../../../context/RDKitContext";
import JSME from "../../../components/tools/toolViz/JSMEComp";
import MoleculeStructure from "../../../components/tools/toolComp/MoleculeStructure";
import FAQComp from "../../../components/ui-comps/FAQComp";
import GlossaryTip from "../../../components/ui-comps/GlossaryTip";
import {
  Badge,
  Button,
  Card,
  Collapse,
  Grid,
  Group,
  Paper,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconFlask, IconPencil, IconChevronDown, IconChevronUp } from "@tabler/icons-react";
import { mean, median, round } from "mathjs";
import NotificationContext from "../../../context/NotificationContext";

// A few recognisable starting points, so the page isn't a blank SMILES box
// for anyone who doesn't have a reference structure in mind already.
const PRESETS = [
  { label: "Ethanol", smiles: "CCO" },
  { label: "Benzene", smiles: "c1ccccc1" },
  { label: "Aspirin", smiles: "CC(=O)OC1=CC=CC=C1C(=O)O" },
  { label: "Caffeine", smiles: "CN1C=NC2=C1C(=O)N(C)C(=O)N2C" },
  { label: "Imatinib", smiles: "CC1=C(C=C(C=C1)NC(=O)C2=CC=C(C=C2)CN3CCN(CC3)C)NC4=NC=CC(=N4)C5=CN=CC=C5" },
];

export default function Tanimoto() {
  const { ligand } = useContext(LigandContext) || { ligand: [] };
  const { rdkit } = useContext(RDKitContext);
  const [selectedAnchorMol, setSelectedAnchorMol] = useState<string | null>(null);
  const containerRef = useRef(null);
  const [taniData, setTaniData] = useState<string[]>([]);
  const [anchorMol, setAnchorMol] = useState("CCO");
  const [sketcherOpen, setSketcherOpen] = useState(false);
  // JSME is remounted on preset/typing changes so the sketcher picks up the
  // new structure - its `smiles` prop is only read when it initialises.
  const [sketcherKey, setSketcherKey] = useState(0);

  const { notifications, pushNotification } = useContext(NotificationContext);

  // MoleculeStructure parses the SMILES with a main-thread RDKit instance on
  // every prop change, so the preview trails typing by a beat rather than
  // re-parsing a half-finished string on each keystroke.
  const [previewSmiles, setPreviewSmiles] = useState(anchorMol);
  useEffect(() => {
    const t = setTimeout(() => setPreviewSmiles(anchorMol.trim()), 350);
    return () => clearTimeout(t);
  }, [anchorMol]);

  const hasFingerprints = Array.isArray(ligand) && ligand.length > 0 && Array.isArray(ligand[0]?.fingerprint);

  const isRunning = notifications.some(
    (notification) => notification.id.startsWith("fingerprint_") && !notification.done,
  );

  const scores = useMemo(() => {
    if (!selectedAnchorMol || !Array.isArray(ligand)) return [];
    return ligand
      .map((mol) => mol?.[`${selectedAnchorMol}_tanimoto`])
      .filter((v) => typeof v === "number" && isFinite(v)) as number[];
  }, [ligand, selectedAnchorMol]);

  // Clear a stale selection if the dataset is replaced/reprocessed underneath
  // us - the previous anchor's scores no longer exist on these rows.
  useEffect(() => {
    if (selectedAnchorMol && scores.length === 0) {
      setTaniData((prev) => prev.filter((s) => s !== selectedAnchorMol));
      setSelectedAnchorMol(null);
    }
    // only when the dataset identity changes, not on every scores recompute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ligand]);

  function applyStructure(smiles: string) {
    setAnchorMol(smiles);
    setSketcherKey((k) => k + 1);
  }

  function tanimotoDist() {
    const query = anchorMol.trim();
    if (!query) {
      pushNotification({
        type: "warning",
        message: "Please provide a SMILES string (or draw a structure) to compare the dataset against.",
      });
      return;
    }
    if (!rdkit || isRunning) return;

    const requestId = `fingerprint_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    pushNotification({
      message: `Generating Tanimoto distances against ${query}...`,
      id: requestId,
      done: false,
      autoClose: false,
    });

    rdkit.postMessage({
      function: "tanimoto",
      id: requestId,
      mol_data: ligand,
      anchorMol: query,
      fp_dets: {
        // The worker switches on the lowercase keys the pre-processing step
        // stores ("maccs" / "morgan" / "rdkit_fp") - the old "Morgan"
        // fallback here didn't match any of them and failed outright.
        type: localStorage.getItem("fingerprint") || "morgan",
        path: parseInt(localStorage.getItem("path")) || 2,
        nBits: parseInt(localStorage.getItem("nBits")) || 2048,
      },
    });

    setSelectedAnchorMol(query);
    setTaniData((prev) => (prev.includes(query) ? prev : [...prev, query]));
  }

  return (
    <div className="tools-container" ref={containerRef}>
      <h1>Similarity Distribution</h1>

      <Paper shadow="sm" p="md" withBorder mb="md">
        <Grid gutter="md" align="flex-start">
          <Grid.Col span={{ base: 12, md: 7 }}>
            <Stack gap="sm">
              <TextInput
                label={
                  <Group gap={4} wrap="nowrap">
                    <span>Reference molecule (SMILES)</span>
                    <GlossaryTip>
                      Every molecule in the dataset is compared against this one. SMILES is a text
                      encoding of a structure - "CCO" is ethanol, "c1ccccc1" is benzene.
                    </GlossaryTip>
                  </Group>
                }
                placeholder="e.g. CC(=O)OC1=CC=CC=C1C(=O)O"
                value={anchorMol}
                onChange={(e) => setAnchorMol(e.currentTarget.value)}
                leftSection={<IconFlask size={16} />}
                spellCheck={false}
                autoComplete="off"
              />

              <Group gap="xs">
                <Text size="xs" c="dimmed">
                  Try:
                </Text>
                {PRESETS.map((preset) => (
                  <Badge
                    key={preset.smiles}
                    variant={anchorMol.trim() === preset.smiles ? "filled" : "light"}
                    style={{ cursor: "pointer" }}
                    onClick={() => applyStructure(preset.smiles)}
                  >
                    {preset.label}
                  </Badge>
                ))}
              </Group>

              <Group gap="sm">
                <Button
                  disabled={isRunning || !hasFingerprints || !anchorMol.trim()}
                  loading={isRunning}
                  onClick={tanimotoDist}
                >
                  {isRunning ? "Generating..." : "Generate Graph"}
                </Button>
                <Button
                  variant="subtle"
                  leftSection={<IconPencil size={14} />}
                  rightSection={sketcherOpen ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                  onClick={() => setSketcherOpen((o) => !o)}
                >
                  {sketcherOpen ? "Hide sketcher" : "Draw a structure"}
                </Button>
              </Group>

              {!hasFingerprints && (
                <Text size="sm" c="dimmed">
                  This tool compares molecular fingerprints, so the dataset needs to go through
                  Process Molecules first.
                </Text>
              )}

              {taniData.length > 0 && (
                <Select
                  label="Previously compared reference molecules"
                  placeholder="Pick a reference molecule"
                  value={selectedAnchorMol}
                  data={taniData}
                  onChange={setSelectedAnchorMol}
                  searchable
                  clearable={false}
                />
              )}
            </Stack>
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 5 }}>
            <Card withBorder padding="xs" h="100%">
              <Text size="xs" c="dimmed" ta="center" mb={4}>
                Reference structure
              </Text>
              {previewSmiles ? (
                <div style={{ display: "flex", justifyContent: "center" }}>
                  <MoleculeStructure
                    id="tanimoto-anchor-preview"
                    structure={previewSmiles}
                    svgMode
                    width={260}
                    height={180}
                  />
                </div>
              ) : (
                <Text size="sm" c="dimmed" ta="center" py="xl">
                  Nothing to preview yet.
                </Text>
              )}
            </Card>
          </Grid.Col>
        </Grid>

        <Collapse in={sketcherOpen}>
          <Group justify="center" mt="md">
            <JSME
              key={sketcherKey}
              width="400px"
              height="300px"
              smiles={anchorMol}
              onChange={(smiles) => setAnchorMol(smiles)}
            />
          </Group>
        </Collapse>
      </Paper>

      {selectedAnchorMol && scores.length > 0 && (
        <Paper shadow="sm" p="md" withBorder mb="md">
          <Histogram
            data={scores}
            toolTipData={ligand}
            xLabel={`Tanimoto similarity to ${selectedAnchorMol}`}
            yLabel="Count"
          >
            <Group gap="md" justify="center" wrap="wrap">
              <Text size="sm">Mean: {round(mean(scores), 3)}</Text>
              <Text size="sm">Median: {round(median(scores), 3)}</Text>
              <Text size="sm">Max: {round(Math.max(...scores), 3)}</Text>
              <Text size="sm">
                ≥ 0.85:{" "}
                {scores.filter((s) => s >= 0.85).length.toLocaleString()} of{" "}
                {scores.length.toLocaleString()}
              </Text>
            </Group>
          </Histogram>
        </Paper>
      )}

      <FAQComp title="How this histogram is generated">
        <p>
          QITB calculates Tanimoto coefficients to represent the mathematical similarity between two
          molecular fingerprints. This histogram presents these coefficients for every molecule in
          the dataset, compared to the provided reference molecule. The default molecule provided is
          'CCO' - ethanol, but you can draw any molecule or provide its SMILES string to use your own
          reference molecule.
        </p>
      </FAQComp>
      <FAQComp title="How to interpret this graph">
        <p>
          A maximum score of 1.0 represents high similarity between a given molecule and the provided
          reference molecule. A minimum score of 0.0 indicates low similarity between a given
          molecule and the reference molecule. Overall, a distribution close to 1.0 represents a high
          similarity between the dataset and the reference molecule, while a distribution nearer 0
          represents a low level of similarity between the reference molecule and the dataset. As
          Tanimoto coefficients are calculated from molecular fingerprints, this histogram changes
          dependent on the fingerprint chosen (MACCS, Morgan etc).
        </p>
      </FAQComp>
    </div>
  );
}

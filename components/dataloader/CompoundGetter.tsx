import { useContext, useState, useEffect, useRef } from "react";
import TargetContext from "../../context/TargetContext";
import LigandContext from "../../context/LigandContext";
import NotificationContext from "../../context/NotificationContext";
import Link from "next/link";
import FAQComp from "../ui-comps/FAQComp";
import { Button, Progress, Select, Grid, Paper } from "@mantine/core";

const CHEMBL_DOWN_MESSAGE =
  "ChEMBL's servers seem to be unavailable right now - this isn't an issue with QITB. Please try again in a little while.";

export default function CompoundGetter() {
  const [unit, setUnit] = useState("Ki");
  const [binding, setBinding] = useState("B");
  const [totalCount, setTotalCount] = useState<number | null>(null);

  const { target, setTarget } = useContext(TargetContext);
  const { ligand, setLigand } = useContext(LigandContext);
  const { pushNotification } = useContext(NotificationContext);

  const [ligandSearch, setLigandSearch] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  // `loading` alone can't gate the button: setState doesn't take effect until
  // the next render, so a double-click (or an impatient second click while the
  // first fetch is still in flight) would fire a whole second paginated
  // download that races the first one into setLigand. This ref flips
  // synchronously on the click itself.
  const fetchInFlight = useRef(false);

  // -----------------------------
  // Fetch count for selected combo
  // -----------------------------
useEffect(() => {
  if (!target?.target_id) return;

  async function fetchCount() {
    try {
      setTotalCount(null);
      const response = await fetch(
        `https://www.ebi.ac.uk/chembl/api/data/activity?format=json&target_chembl_id=${target.target_id}&type=${unit}&target_organism=Homo%20sapiens&assay_type=${binding}&relation==`
      );

      if (!response.ok) {
        throw new Error("Network response was not ok");
      }

      const json = await response.json();
      const totalCount = json?.page_meta?.total_count ?? null;
      setTotalCount(totalCount);
    } catch (err) {
      console.error("Count fetch failed:", err);
      setTotalCount(null);
      pushNotification({ type: "warning", message: CHEMBL_DOWN_MESSAGE });
    }
  }

  fetchCount();
}, [target?.target_id, unit, binding]);
  // -----------------------------
  // Fetch full activity data
  // -----------------------------
  async function getFullActivityData(url: string) {
    setLigandSearch(false);
    setLoading(true);
    setProgress(0);

    const chembl_url = "https://www.ebi.ac.uk";
    const limit = 1000;

    const firstResponse = await fetch(`${chembl_url}${url}&limit=${limit}&offset=0`);
    if (!firstResponse.ok) {
      throw new Error(`ChEMBL responded with status ${firstResponse.status}`);
    }
    const firstData = await firstResponse.json();
    const total: number = firstData.page_meta.total_count;

    const results: any[] = [...firstData.activities];
    setProgress((results.length / total) * 100);

    const offsets: number[] = [];
    for (let offset = limit; offset < total; offset += limit) {
      offsets.push(offset);
    }

    await Promise.all(
      offsets.map((offset) =>
        fetch(`${chembl_url}${url}&limit=${limit}&offset=${offset}`)
          .then((r) => {
            if (!r.ok) {
              throw new Error(`ChEMBL responded with status ${r.status}`);
            }
            return r.json();
          })
          .then((data) => {
            results.push(...data.activities);
            setProgress((results.length / total) * 100);
          })
      )
    );

    setLigandSearch(true);
    setLoading(false);
    return results;
  }

  function fetchData() {
    if (fetchInFlight.current) return;
    fetchInFlight.current = true;

    getFullActivityData(
      `/chembl/api/data/activity?format=json&target_chembl_id=${target.target_id}&type=${unit}&target_organism=Homo%20sapiens&assay_type=${binding}&relation==`
    )
      .then((data) => {
        data.forEach((x: any) => {
          x[unit] = x.standard_value;
          x.id = x.molecule_chembl_id;
          delete x.standard_value;
        });
        setLigand(data);
      })
      .catch((err) => {
        console.error("Fetching full activity data failed:", err);
        setLoading(false);
        setLigandSearch(false);
        pushNotification({ type: "warning", message: CHEMBL_DOWN_MESSAGE });
      })
      .finally(() => {
        fetchInFlight.current = false;
      });

    setTarget({
      ...target,
      activity_columns: [unit],
      data_source: "chembl",
    });
  }

  // -----------------------------
  // Layout
  // -----------------------------
  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: 20 }}>
      <h2 style={{ textAlign: "center", marginBottom: 30 }}>
        Select Activity Measurements
      </h2>

      <Paper shadow="sm" p="md">
        <p>
          Select Assay Type and Unit Type 
          to extract all small molecules listed 
          on ChEMBL for 
          your selected protein target of interest. {/* SZM please could we have this line replaced with the name of the selected target? */}
          Please note, some Assay Type-Unit Type combinations ('activities')
          do not have any small molecule data.
        </p>

        <Select
          label="Assay Type"
          value={binding}
          onChange={(v) => v && setBinding(v)}
          disabled={loading}
          data={[
            { value: "B", label: "Binding" },
            { value: "F", label: "Functional" },
            { value: "ADMET", label: "ADMET" },
            { value: "T", label: "Toxicity" },
            { value: "P", label: "Physiochemical" },
            { value: "U", label: "Unclassified" },
          ]}
          mb="md"
        />

        <Select
          label="Unit Type"
          value={unit}
          onChange={(v) => v && setUnit(v)}
          disabled={loading}
          data={[
            { value: "Ki", label: "Ki" },
            { value: "IC50", label: "IC50" },
            { value: "XC50", label: "XC50" },
            { value: "EC50", label: "EC50" },
            { value: "AC50", label: "AC50" },
            { value: "Kd", label: "Kd" },
            { value: "Potency", label: "Potency" },
            { value: "ED50", label: "ED50" },
          ]}
          mb="lg"
        />

        {/* COUNT DISPLAY */}
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          {totalCount === null ? (
            <p>Loading count...</p>
          ) : (
            <h3>{totalCount.toLocaleString()} matching activities</h3>
          )}
        </div>

        <Button fullWidth onClick={fetchData} loading={loading} disabled={loading}>
          {loading ? "Fetching..." : "Fetch Full Dataset"}
        </Button>

        {loading && (
          <>
            <Progress value={progress} mt="md" />
            <div style={{ textAlign: "center", marginTop: 8 }}>
              {Math.min(progress, 100).toFixed(1)}%
            </div>
          </>
        )}

        {ligand.length > 0 && (
          <Link href="/tools/preprocess/" passHref>
            <Button fullWidth mt="md">
              Process Molecules
            </Button>
          </Link>
        )}

        {ligandSearch && ligand.length === 0 && (
          <p style={{ textAlign: "center", marginTop: 20 }}>
            No compounds found.
          </p>
        )}
      </Paper>
    </div>
  );
}
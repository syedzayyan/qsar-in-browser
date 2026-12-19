"use client";

import React, { useContext, useEffect, useRef, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import {
  Button,
  Radio,
  Group,
  Stack,
  Text,
  Select,
  NumberInput,
  Checkbox,
  Paper,
  Divider,
  Loader as MantineLoader,
  FileInput,
} from "@mantine/core";
import FAQComp from "../ui-comps/FAQComp";
import GlossaryTip from "../ui-comps/GlossaryTip";
import LigandContext from "../../context/LigandContext";
import RDKitContext from "../../context/RDKitContext";
import ChemGnnContext from "../../context/ChemGnnContext";
import TargetContext from "../../context/TargetContext";
import Loader from "../ui-comps/Loader";
import NotificationContext from "../../context/NotificationContext";
import { embedChemeleonPooled } from "../utils/gnnWorkerPool";

type FingerPrintSettings = {
  fingerprint: "maccs" | "morgan" | "rdkit_fp" | "chemeleon";
  radius?: number;
  nBits?: number;
  validateSmiles: boolean;
  stripSalts: boolean;
  resolveStereo: boolean;
  dedup: boolean;
  log10: boolean;
};

// Computes CheMeleon embeddings for every ligand row (lazily creating a
// fallback chem_gnn_rs worker on first use - it's an opt-in ~22MB
// WASM+weights download most users won't touch), attaching `.fingerprint`
// to each row so the existing RDKit-side pipeline can treat it exactly
// like any other fingerprint from there on. Split across a short-lived
// worker pool for larger datasets (see gnnWorkerPool.ts) - each row's
// embedding is independent of every other, so this is embarrassingly
// parallel, unlike GNN training itself.
async function attachChemeleonEmbeddings(
  chemGnn: any,
  setChemGnn: (w: any) => void,
  ligand: Record<string, any>[],
  onProgress?: (message: string) => void,
  weightsBytes?: Uint8Array,
  batchSize?: number,
): Promise<Record<string, any>[]> {
  let worker = chemGnn;
  if (!worker?.postMessage) {
    worker = new Worker("/workers/chem_gnn.mjs", { type: "module" });
    setChemGnn(worker);
  }

  const data = await embedChemeleonPooled(
    ligand.map((mol) => mol.canonical_smiles),
    weightsBytes,
    batchSize,
    worker,
    onProgress,
  );

  return ligand
    .map((mol, i) => (data.embeddings[i] ? { ...mol, fingerprint: data.embeddings[i] } : null))
    .filter(Boolean) as Record<string, any>[];
}

const DataPreProcessToolKit = () => {
  const [loaded] = useState(true);
  const [stage, setStage] = useState<"choose" | "advanced">("choose");
  const [selection, setSelection] = useState<"express" | "advanced">("express");

  const [embedding, setEmbedding] = useState(false);
  // Submitting twice used to post a second 'fingerprint' job to the RDKit
  // worker while the first was still running: both would finish, both would
  // setLigand, and the second (computed from the same input but reported
  // later) would clobber whatever the first navigated to. `processing` drives
  // the button state; the ref is what actually blocks the second click, since
  // setState hasn't rendered yet when a double-click's second event arrives.
  const [processing, setProcessing] = useState(false);
  const inFlight = useRef(false);
  const requestIdRef = useRef<string | null>(null);
  const [embedProgress, setEmbedProgress] = useState("");
  const [customWeightsFile, setCustomWeightsFile] = useState<File | null>(null);
  const [chemeleonBatchSize, setChemeleonBatchSize] = useState(32);

  const { ligand } = useContext(LigandContext);
  const { rdkit } = useContext(RDKitContext);
  const { chemGnn, setChemGnn } = useContext(ChemGnnContext);
  const { target } = useContext(TargetContext);
  const { pushNotification } = useContext(NotificationContext);

  const {
    control,
    register,
    handleSubmit,
    watch,
  } = useForm<FingerPrintSettings>({
    defaultValues: {
      fingerprint: "morgan",
      radius: 2,
      nBits: 2048,
      validateSmiles: true,
      stripSalts: true,
      resolveStereo: true,
      dedup: true,
      log10: true,
    },
  });

  const fpOption = watch("fingerprint");

  const release = () => {
    requestIdRef.current = null;
    inFlight.current = false;
    setProcessing(false);
  };

  // The worker reports progress under the same request id it finishes with, so
  // only the terminal 'fingerprint' reply (or an error) releases the button.
  // app/tools/layout.tsx navigates away on success, but a failed run has to
  // leave the form usable again.
  useEffect(() => {
    if (!rdkit?.addEventListener) return;
    const handler = (event: MessageEvent) => {
      const { id, error, function: fn } = (event.data || {}) as any;
      if (!requestIdRef.current || id !== requestIdRef.current) return;
      if (error || fn === "fingerprint") release();
    };
    const onError = () => release();
    rdkit.addEventListener("message", handler);
    rdkit.addEventListener("error", onError);
    return () => {
      rdkit.removeEventListener("message", handler);
      rdkit.removeEventListener("error", onError);
    };
  }, [rdkit]);

  const processData = async (formSettings: FingerPrintSettings | null = null) => {
    if (!rdkit) {
      alert("RDKit is not loaded yet. Please wait a moment and try again.");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setProcessing(true);

    const requestId = `fingerprint_${Date.now()}_${Math.random()
      .toString(36)
      .substr(2, 9)}`;

    try {
      let mol_data = ligand;

      if (formSettings?.fingerprint === "chemeleon") {
        setEmbedding(true);
        setEmbedProgress(customWeightsFile ? "Reading uploaded weights..." : "Starting...");
        try {
          const weightsBytes = customWeightsFile
            ? new Uint8Array(await customWeightsFile.arrayBuffer())
            : undefined;
          mol_data = await attachChemeleonEmbeddings(chemGnn, setChemGnn, ligand, setEmbedProgress, weightsBytes, chemeleonBatchSize);
        } catch (embedError: any) {
          setEmbedding(false);
          release();
          pushNotification({
            type: "warning",
            message: `Couldn't compute CheMeleon embeddings: ${embedError.message || embedError}`,
          });
          return;
        }
        setEmbedding(false);
        if (mol_data.length === 0) {
          release();
          pushNotification({ type: "warning", message: "CheMeleon couldn't embed any of these molecules." });
          return;
        }
      }

      requestIdRef.current = requestId;
      rdkit.postMessage({
        function: "fingerprint",
        id: requestId,
        mol_data,
        activity_columns: target.activity_columns,
        formStuff: formSettings,
      });

      rdkit.onerror = (error) => {
        console.error("Worker error:", error);
        rdkit.terminate();
      };
    } catch {
      release();
      alert(
        "An error occurred while processing the molecules. Please check the console for details."
      );
    }
  };

  const handleChooseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;
    if (selection === "express") {
      processData(null);
    } else if (selection === "advanced") {
      setStage("advanced");
    }
  };

  const handleBack = () => {
    setStage("choose");
  };

  if (!loaded) {
    return <Loader loadingText="Processing Molecules" />;
  }

  return (
    <div>

      {stage === "choose" && (
        <Paper p="md" withBorder>
          <form onSubmit={handleChooseSubmit}>
            <Stack gap="md">
              <Text fw={500} size="lg">
                Generate Molecular Fingerprints
              </Text>
              <p>Select how you would like to generate molecular fingerprints from the SMILES data:</p>
              <Radio.Group
                name="preprocess-mode"
                value={selection}
                onChange={(value: "express" | "advanced") => setSelection(value)}
              >
                <Stack gap="xs">
                  <Radio value="express" label="Express" />
                  <p>Uses default parameters, recommended for beginners.</p>
                  <Radio value="advanced" label="Advanced" />
                  <p>Allows you to specify parameters.</p>
                </Stack>
              </Radio.Group>
              <Button type="submit" loading={processing} disabled={!selection || processing}>
                Submit
              </Button>
            </Stack>
          </form>
        </Paper>
      )}

      {stage === "advanced" && (
        <Paper p="md" withBorder mt="md">
          <Group justify="space-between" mb="md">
            <Button variant="subtle" onClick={handleBack}>
              ← Back
            </Button>
            <Text fw={500}>Advanced Pre-Processing</Text>
          </Group>

          <form onSubmit={handleSubmit((values) => processData(values))}>
            <Stack gap="md">
              {/* fingerprint select via Controller */}
              <FAQComp>
                <p><strong>MACCS Fingerprints</strong> fingerprints are essentially standardised checklists of 166 established chemical features. Because of this simplicity MACCS fingerprints are relatively interpretable compared to other fingerprints. As MACCS only checks for 166 features it is a fixed length of only 166 bits. However, molecular information not covered in these 166 features will be lost.</p>

                <p><strong>Morgan Fingerprints,</strong> also known as 'Circular Fingerprints’ consider each atom and each atom’s neighbours within a certain radius (usually 2 or 3). This allows Morgan fingerprints to capture more information about the local environment of each atom, but is less interpretable than the MACCS fingerprint.</p>

                <p><strong>RDKit Fingerprints</strong> encode linear paths of atoms into binary bits - this approach is referred to as Topological or Path-based. RDKit fingerprints length can change but is usually 2048 bits in length. Because of this approach, RDKit is good at identifying molecules sharing a similar core scaffold/skeleton structure.</p>

                <p><strong>CheMeleon Embedding (Beta)</strong> is a 2048-dimensional representation from a real pretrained graph neural network (a chemprop D-MPNN trained on ~1M PubChem molecules), run locally via a Rust/WebAssembly module - not a fixed bit pattern like the other three, but a learned representation that often captures more about a molecule's properties. First use downloads its ~22MB WASM module + weights.</p>
              </FAQComp>
              <Controller
                name="fingerprint"
                control={control}
                rules={{ required: true }}
                render={({ field }) => (
                  <Select
                    label="Fingerprint Type"
                    data={[
                      { value: "maccs", label: "MACCS Fingerprint" },
                      { value: "morgan", label: "Morgan Fingerprint" },
                      { value: "rdkit_fp", label: "RDKit Fingerprint" },
                      { value: "chemeleon", label: "CheMeleon Embedding (Beta)" },
                    ]}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />

              {fpOption === "chemeleon" && (
                <FileInput
                  label="Encoder weights"
                  description="Optional - defaults to the bundled CheMeleon weights (pretrained on ~1M PubChem molecules). Load your own D-MPNN encoder checkpoint instead (safetensors format, tensors named W_i.weight/W_h.weight/W_o.weight/W_o.bias) - if it doesn't match that shape, you'll get an 'encoder not available' error rather than a silent wrong result."
                  placeholder="CheMeleon (bundled default)"
                  accept=".safetensors"
                  value={customWeightsFile}
                  onChange={setCustomWeightsFile}
                  clearable
                  disabled={embedding || processing}
                />
              )}

              {fpOption === "chemeleon" && (
                <NumberInput
                  label={
                    <Group gap={4} wrap="nowrap">
                      <span>Embedding batch size</span>
                      <GlossaryTip>
                        How many molecules are embedded per call into the Rust/WASM side. Bigger batches give
                        the multicore build more to spread across cores at once (faster overall); smaller
                        batches give more frequent progress updates. Doesn't change the resulting embeddings,
                        just the speed/progress-granularity tradeoff.
                      </GlossaryTip>
                    </Group>
                  }
                  value={chemeleonBatchSize}
                  min={1}
                  max={512}
                  onChange={(v) => setChemeleonBatchSize(Number(v))}
                  disabled={embedding || processing}
                />
              )}

              {fpOption === "chemeleon" && embedding && (
                <Group gap="xs">
                  <MantineLoader size="xs" />
                  <Text size="sm" c="dimmed">{embedProgress}</Text>
                </Group>
              )}

              {(fpOption === "morgan" || fpOption === "rdkit_fp") && (
                <Group grow>
                  {/* radius as NumberInput + Controller */}
                  <Controller
                    name="radius"
                    control={control}
                    render={({ field }) => (
                      <NumberInput
                        label="Radius Size"
                        min={1}
                        value={field.value ?? ""}
                        onChange={(val) =>
                          field.onChange(
                            val === "" || val === null ? undefined : Number(val)
                          )
                        }
                      />
                    )}
                  />

                  {/* nBits as NumberInput + Controller */}
                  <Controller
                    name="nBits"
                    control={control}
                    render={({ field }) => (
                      <NumberInput
                        label="Fingerprint Size"
                        min={16}
                        value={field.value ?? ""}
                        onChange={(val) =>
                          field.onChange(
                            val === "" || val === null ? undefined : Number(val)
                          )
                        }
                      />
                    )}
                  />
                </Group>
              )}

              <Divider label="Cleaning" labelPosition="left" />
              <FAQComp>
                <p><strong>Remove invalid SMILES</strong> drops any row whose SMILES string RDKit can't parse at all.</p>
                <p><strong>Strip salts</strong> handles multi-component SMILES (e.g. a salt or counter-ion, separated by a "."), keeping only the largest fragment by heavy-atom count.</p>
                <p><strong>Resolve stereochemistry conflicts</strong> groups molecules that only differ by stereochemistry. If they all report the same activity, they're merged into one row; if they disagree, one representative row is kept (closest to the group's median) instead of silently dropping the disagreement.</p>
              </FAQComp>
              <Checkbox
                label="Remove invalid SMILES"
                {...register("validateSmiles")}
              />
              <Checkbox
                label="Strip salts (keep largest fragment)"
                {...register("stripSalts")}
              />
              <Checkbox
                label="Resolve stereochemistry conflicts"
                {...register("resolveStereo")}
              />

              <Checkbox
                label="Data De-Duplication (By ID Column)"
                {...register("dedup")}
              />

              <Checkbox
                label="Convert to negative logarithm (base 10)"
                {...register("log10")}
              />

              <Button type="submit" loading={embedding || processing} disabled={embedding || processing}>
                Process Molecule
              </Button>
            </Stack>
          </form>
        </Paper>
      )}
    </div>
  );
};

export default DataPreProcessToolKit;

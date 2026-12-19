"use client";

import { useContext, useState, useRef } from "react";
import {
  Accordion,
  Badge,
  Button,
  FileInput,
  Group,
  Input,
  Loader,
  NumberInput,
  Paper,
  Select,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import { round } from "mathjs";
import LigandContext from "../../../../context/LigandContext";
import TargetContext from "../../../../context/TargetContext";
import ChemGnnContext from "../../../../context/ChemGnnContext";
import GnnModelContext from "../../../../context/GnnModelContext";
import GnnTrainingContext, { LossEntry } from "../../../../context/GnnTrainingContext";
import NotificationContext from "../../../../context/NotificationContext";
import JSME from "../../../../components/tools/toolViz/JSMEComp";
import Dropdown from "../../../../components/tools/toolViz/DropDown";
import GlossaryTip from "../../../../components/ui-comps/GlossaryTip";
import ActivityInterpretation from "../../../../components/ui-comps/ActivityInterpretation";
import LayerEditor from "../../../../components/tools/toolComp/LayerEditor";
import FeatureToggles, { ALL_FEATURES_ON, FeatureConfig } from "../../../../components/tools/toolComp/FeatureToggles";
import { rdkitRequestId } from "../../../../components/utils/rdkit_rpc";
import { embedFinetuneCachePooled } from "../../../../components/utils/gnnWorkerPool";
import { trainMultiWorker, MultiWorkerTrainInit } from "../../../../components/utils/gnnMultiWorkerTrain";

type EncoderKind = "gcn" | "mpnn" | "dmpnn";

const ENCODER_SHORT: Record<EncoderKind, string> = {
  gcn: "Fast, ignores bond types.",
  mpnn: "Also looks at bond types.",
  dmpnn: "What CheMeleon uses.",
};

const ENCODER_TIP: Record<EncoderKind, string> = {
  gcn: "GCN (Graph Convolutional Network): the simplest option. Each atom repeatedly averages information from its neighboring atoms. Quick to train, but ignores what kind of bond connects them (single, double, aromatic...).",
  mpnn: "MPNN (Message Passing Neural Network): like GCN, but also factors in bond type when atoms share information with their neighbors - usually a bit more accurate, a bit slower.",
  dmpnn: "D-MPNN (Directed MPNN): chemprop's design. Information flows along directed bonds and doesn't immediately bounce back the way it came, which tends to capture molecular structure better. This is the architecture CheMeleon's pretrained weights use, so it's required for the pretrained option below.",
};

// Kept fast and independent of the user's full-run epoch count - a search
// trial only needs to rank hyperparameter combos against each other, not
// fully converge.
const TRIAL_EPOCHS = 5;
const SEARCH_WORKER_COUNT = 2;

// CheMeleon's pretraining hyperparameters (fixed by the checkpoint itself,
// not a user choice) - see chem_gnn_rs's chemeleon.rs.
const CHEMELEON_HIDDEN_DIM = 2048;
const CHEMELEON_DEPTH = 6;

type TrialConfig = { hiddenDim: number; depth: number; readout: "mean" | "sum"; lr: number };

function sampleTrialConfig(): TrialConfig {
  const hiddenDims = [16, 32, 64, 128];
  const depths = [1, 2, 3, 4, 5];
  const readouts: ("mean" | "sum")[] = ["mean", "sum"];
  const lrs = [0.0005, 0.001, 0.005, 0.01, 0.05];
  return {
    hiddenDim: hiddenDims[Math.floor(Math.random() * hiddenDims.length)],
    depth: depths[Math.floor(Math.random() * depths.length)],
    readout: readouts[Math.floor(Math.random() * readouts.length)],
    lr: lrs[Math.floor(Math.random() * lrs.length)],
  };
}

// Fisher-Yates shuffle-then-slice - a plain random train/validation split
// (not stratified; kept simple, same tradeoff called out for the classical
// pipeline's fold count on small datasets).
function trainValSplit<T>(items: T[], valFraction = 0.2): { train: T[]; val: T[] } {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const splitAt = Math.max(1, Math.floor(shuffled.length * (1 - valFraction)));
  return { train: shuffled.slice(0, splitAt), val: shuffled.slice(splitAt) };
}

export default function GnnTrainingPage() {
  const { ligand } = useContext(LigandContext);
  const { target } = useContext(TargetContext);
  const { chemGnn, setChemGnn } = useContext(ChemGnnContext);
  const { gnnModel, setGnnModel } = useContext(GnnModelContext);
  // Lifted to context (rather than local useState) so a run started here
  // keeps showing its real progress even if you navigate to another page
  // and back - the worker itself trains in the background regardless of
  // which page is mounted; only the UI reflecting that needs to survive.
  const { gnnTraining, setGnnTraining } = useContext(GnnTrainingContext);
  const { training, searching, searchStatus, lossHistory, targetEpochs } = gnnTraining;
  const { pushNotification } = useContext(NotificationContext);

  const [weightsMode, setWeightsMode] = useState<"scratch" | "pretrained">("scratch");
  const [encoder, setEncoder] = useState<EncoderKind>("dmpnn");
  // One width per graph-conv layer (drag to reorder in the layer editor) -
  // [64, 64, 64] is the old "hidden dim 64, depth 3" default.
  const [hiddenDims, setHiddenDims] = useState<number[]>([64, 64, 64]);
  // One width per readout (FFN) hidden layer, before the model's final,
  // fixed width-1 output layer.
  const [readoutDims, setReadoutDims] = useState<number[]>([64]);
  const [featureConfig, setFeatureConfig] = useState<FeatureConfig>(ALL_FEATURES_ON);
  const [readout, setReadout] = useState<"mean" | "sum">("mean");
  const [lr, setLr] = useState(0.001);
  const [epochs, setEpochs] = useState(20);
  const [batchSize, setBatchSize] = useState(32);
  const [freezeEncoder, setFreezeEncoder] = useState(true);
  const [customWeightsFile, setCustomWeightsFile] = useState<File | null>(null);

  const [checkpointFile, setCheckpointFile] = useState<File | null>(null);
  const [loadingCheckpoint, setLoadingCheckpoint] = useState(false);
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);

  const [useRandomSearch, setUseRandomSearch] = useState(false);
  const [nIter, setNIter] = useState(8);

  // Multi-worker "local SGD" training (experimental) - see
  // gnnMultiWorkerTrain.ts for why this syncs only every few epochs
  // instead of every batch. Off by default: it's an approximation of
  // single-worker SGD, not a strict improvement, and needs benchmarking
  // per dataset/architecture before trusting it over the plain path.
  const [multiWorker, setMultiWorker] = useState(false);
  const [multiWorkerCount, setMultiWorkerCount] = useState(
    typeof navigator !== "undefined" ? Math.max(2, Math.min(navigator.hardwareConcurrency || 4, 6)) : 4,
  );
  const [syncEveryEpochs, setSyncEveryEpochs] = useState(2);

  const [oneOffSMILES, setOneOffSMILES] = useState("CCO");
  const [oneOffResult, setOneOffResult] = useState<number | null>(null);

  const workerRef = useRef<Worker | null>(null);

  // Thin wrappers so the rest of this component can keep calling
  // setTraining/setLossHistory/etc. exactly like plain useState setters,
  // while the actual value lives in GnnTrainingContext (see above).
  function setTraining(value: boolean) {
    setGnnTraining((prev) => ({ ...prev, training: value }));
  }
  function setSearching(value: boolean) {
    setGnnTraining((prev) => ({ ...prev, searching: value }));
  }
  function setSearchStatus(value: string) {
    setGnnTraining((prev) => ({ ...prev, searchStatus: value }));
  }
  function setLossHistory(value: LossEntry[] | ((prev: LossEntry[]) => LossEntry[])) {
    setGnnTraining((prev) => ({
      ...prev,
      lossHistory: typeof value === "function" ? (value as (p: LossEntry[]) => LossEntry[])(prev.lossHistory) : value,
    }));
  }

  const task = target.machine_learning_inference_type === "classification" ? "classification" : "regression";
  const hasResults = lossHistory.length > 0;
  // True once this worker has a usable trained model - either just
  // finished training (hasResults) or loaded from a checkpoint (which
  // skips training, so lossHistory stays empty).
  const modelReady = hasResults || gnnModel.ready;
  const lastLoss = lossHistory.at(-1)?.avgLoss;
  const maxLoss = Math.max(...lossHistory.map((e) => e.avgLoss), 0.0001);

  function getWorker(): Worker {
    if (chemGnn?.postMessage) {
      workerRef.current = chemGnn as Worker;
      return chemGnn as Worker;
    }
    const worker = new Worker("/workers/chem_gnn.mjs", { type: "module" });
    setChemGnn(worker);
    workerRef.current = worker;
    return worker;
  }

  // Runs one search trial (init + a short train_run with a validation
  // split) to completion on the given worker, resolving to its validation
  // score (or null if it produced none - e.g. an empty val split).
  function runTrial(
    worker: Worker,
    config: TrialConfig,
    trainSmiles: string[],
    trainLabels: number[],
    valSmiles: string[],
    valLabels: number[],
  ): Promise<number | null> {
    return new Promise((resolve, reject) => {
      const initId = rdkitRequestId("gnn_trial_init");
      const runId = rdkitRequestId("gnn_trial_run");

      const handler = (event: MessageEvent) => {
        const data = event.data;
        if (data.id !== initId && data.id !== runId) return;

        if (data.error) {
          worker.removeEventListener("message", handler);
          reject(new Error(data.error));
          return;
        }
        if (data.id === initId && data.function === "train_init") {
          worker.postMessage({
            function: "train_run",
            id: runId,
            smiles: trainSmiles,
            labels: trainLabels,
            epochs: TRIAL_EPOCHS,
            valSmiles,
            valLabels,
            task,
            batchSize,
          });
          return;
        }
        if (data.function === "train_done") {
          worker.removeEventListener("message", handler);
          resolve(data.validationScore ?? null);
        }
      };

      worker.addEventListener("message", handler);
      worker.postMessage({
        function: "train_init",
        id: initId,
        encoder,
        hiddenDims: Array(config.depth).fill(config.hiddenDim),
        readoutDims: [config.hiddenDim],
        readout: config.readout,
        task,
        lr: config.lr,
      });
    });
  }

  // Distributes `nIter` random trials across SEARCH_WORKER_COUNT dedicated
  // workers (a simple pull-from-queue pool - each worker grabs the next
  // trial as soon as it's free), keeping the best-scoring config.
  async function runSearch(
    trainSmiles: string[],
    trainLabels: number[],
    valSmiles: string[],
    valLabels: number[],
    searchNotifId: string,
  ): Promise<TrialConfig | null> {
    const trials = Array.from({ length: nIter }, () => sampleTrialConfig());
    const workers = Array.from(
      { length: SEARCH_WORKER_COUNT },
      () => new Worker("/workers/chem_gnn.mjs", { type: "module" }),
    );
    const better = (a: number, b: number) => (task === "classification" ? a > b : a < b);

    let best: { config: TrialConfig; score: number } | null = null;
    let completed = 0;

    async function drainQueue(worker: Worker) {
      while (trials.length > 0) {
        const config = trials.shift()!;
        try {
          const score = await runTrial(worker, config, trainSmiles, trainLabels, valSmiles, valLabels);
          completed++;
          const message = `Randomized search: ${completed}/${nIter} trials done`;
          setSearchStatus(message);
          pushNotification({ id: searchNotifId, message, done: false, autoClose: false });
          if (score !== null && (best === null || better(score, best.score))) {
            best = { config, score };
          }
        } catch {
          completed++;
          const message = `Randomized search: ${completed}/${nIter} trials done (1 failed, skipped)`;
          setSearchStatus(message);
          pushNotification({ id: searchNotifId, message, done: false, autoClose: false });
        }
      }
    }

    await Promise.all(workers.map(drainQueue));
    workers.forEach((w) => w.terminate());
    return best?.config ?? null;
  }

  async function onTrain() {
    if (ligand.length === 0 || training || searching) return;
    setTraining(true);
    setLossHistory([]);
    setOneOffResult(null);
    setGnnTraining((prev) => ({ ...prev, targetEpochs: epochs }));
    // Whatever model Screen/Generative Chemistry might have picked up from a
    // previous run on this worker is about to be replaced - mark not-ready
    // until the new one finishes, rather than let them keep scoring with a
    // model this page is actively overwriting.
    setGnnModel({ ready: false, task: null, label: null });

    // Persistent (id-keyed, in-place-updating) progress notifications - live
    // in NotificationContext at the app root, so they're visible from any
    // page, not just this one, while training runs in the background.
    const searchNotifId = rdkitRequestId("gnn_search_notif");

    const allSmiles = ligand.map((mol) => mol.canonical_smiles);
    const allLabels = ligand.map((mol) => Number(mol[target.activity_columns?.[0]]));

    let finalHiddenDims = hiddenDims;
    let finalReadoutDims = readoutDims;
    let finalReadout = readout;
    let finalLr = lr;

    if (useRandomSearch && weightsMode !== "pretrained") {
      const indices = Array.from({ length: allSmiles.length }, (_, i) => i);
      const { train: trainIdx, val: valIdx } = trainValSplit(indices);
      const valSmiles = valIdx.map((i) => allSmiles[i]);

      if (valSmiles.length === 0) {
        pushNotification({
          type: "warning",
          message: "Not enough molecules to hold out a validation split for search - training with your manual settings instead.",
        });
      } else {
        setSearching(true);
        setSearchStatus(`Randomized search: 0/${nIter} trials done`);
        pushNotification({ id: searchNotifId, message: `Randomized search: 0/${nIter} trials done`, done: false, autoClose: false });
        try {
          const best = await runSearch(
            trainIdx.map((i) => allSmiles[i]),
            trainIdx.map((i) => allLabels[i]),
            valSmiles,
            valIdx.map((i) => allLabels[i]),
            searchNotifId,
          );
          if (best) {
            finalHiddenDims = Array(best.depth).fill(best.hiddenDim);
            finalReadoutDims = [best.hiddenDim];
            finalReadout = best.readout;
            finalLr = best.lr;
            setHiddenDims(finalHiddenDims);
            setReadoutDims(finalReadoutDims);
            setReadout(finalReadout);
            setLr(finalLr);
            pushNotification({
              id: searchNotifId,
              type: "success",
              done: true,
              message: `Search done - best: hidden=${best.hiddenDim}, depth=${best.depth}, readout=${finalReadout}, lr=${finalLr}. Training final model on all data...`,
            });
          } else {
            pushNotification({ id: searchNotifId, type: "warning", done: true, message: "Search didn't find a usable trial - training with your manual settings instead." });
          }
        } catch (e: any) {
          pushNotification({ id: searchNotifId, type: "warning", done: true, message: `Search failed: ${e.message || e} - training with your manual settings instead.` });
        }
        setSearching(false);
      }
    }

    const worker = getWorker();
    const initId = rdkitRequestId("gnn_train_init");
    const runId = rdkitRequestId("gnn_train_run");

    const weightsBytes = weightsMode === "pretrained" && customWeightsFile
      ? new Uint8Array(await customWeightsFile.arrayBuffer())
      : undefined;

    // For a frozen CheMeleon fine-tune, the one-time embedding pass
    // (trainRun's dominant cost - see chem_gnn.mjs) is embarrassingly
    // parallel, unlike the optimizer loop that follows it on a single
    // worker - split it across a short-lived worker pool first and hand
    // the result to train_run via cachedEmbeddings, instead of letting the
    // training worker compute it alone. Not done for from-scratch/
    // non-frozen runs, where every epoch's forward pass depends on the
    // previous epoch's weight update and can't be precomputed like this.
    let cachedEmbeddings: (number[] | null)[] | undefined;
    if (weightsMode === "pretrained" && freezeEncoder) {
      pushNotification({ id: runId, message: "Embedding molecules with the frozen encoder...", done: false, autoClose: false });
      try {
        const result = await embedFinetuneCachePooled(
          allSmiles,
          weightsBytes,
          finalReadout,
          batchSize,
          worker,
          (message) => pushNotification({ id: runId, message, done: false, autoClose: false }),
        );
        cachedEmbeddings = result.embeddings;
      } catch (e: any) {
        // Not fatal - train_run falls back to computing its own cache
        // sequentially (the pre-pooling behavior) whenever cachedEmbeddings
        // is left undefined.
        pushNotification({
          id: runId,
          type: "warning",
          message: `Parallel embedding failed (${e.message || e}) - falling back to single-worker caching...`,
          done: false,
          autoClose: false,
        });
      }
    }

    // Experimental multi-worker path (see gnnMultiWorkerTrain.ts) - trains
    // across several independent workers with periodic weight averaging
    // instead of the single worker below. Needs at least 2 molecules per
    // worker or a shard would be empty.
    if (multiWorker && multiWorkerCount > 1 && allSmiles.length >= multiWorkerCount * 2) {
      pushNotification({ id: runId, message: `Starting multi-worker training (${multiWorkerCount} workers)...`, done: false, autoClose: false });
      const init: MultiWorkerTrainInit =
        weightsMode === "pretrained"
          ? {
              pretrained: true,
              freezeEncoder,
              weightsBytes,
              readoutDims: finalReadoutDims,
              readout: finalReadout,
              task,
              lr: finalLr,
            }
          : {
              pretrained: false,
              encoder,
              hiddenDims: finalHiddenDims,
              readoutDims: finalReadoutDims,
              featureConfig,
              readout: finalReadout,
              task,
              lr: finalLr,
            };
      try {
        const result = await trainMultiWorker(
          init,
          allSmiles,
          allLabels,
          cachedEmbeddings,
          epochs,
          batchSize,
          multiWorkerCount,
          syncEveryEpochs,
          (epoch, avgLoss) => setLossHistory((prev) => [...prev, { epoch, avgLoss }]),
          (message) => pushNotification({ id: runId, message, done: false, autoClose: false }),
        );
        // The multi-worker run always spins up fresh workers, so whatever
        // was previously the shared training worker (if any) is now
        // orphaned - free it instead of leaking it.
        if (chemGnn?.postMessage && chemGnn !== result.worker) {
          (chemGnn as Worker).terminate();
        }
        setChemGnn(result.worker);
        workerRef.current = result.worker;
        setTraining(false);
        pushNotification({ id: runId, type: "success", done: true, message: "GNN training done!" });
        const label =
          weightsMode === "pretrained"
            ? freezeEncoder
              ? "CheMeleon (frozen encoder, trained head)"
              : "CheMeleon (fine-tuned)"
            : `${encoder.toUpperCase()} (trained from scratch)`;
        setGnnModel({ ready: true, task, label });
      } catch (e: any) {
        setTraining(false);
        pushNotification({ id: runId, type: "warning", done: true, message: `Multi-worker training failed: ${e.message || e}` });
      }
      return;
    }

    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (data.id !== initId && data.id !== runId) return;

      if (data.error) {
        worker.removeEventListener("message", handler);
        setTraining(false);
        pushNotification({ id: runId, type: "warning", done: true, message: `GNN training failed: ${data.error}` });
        return;
      }

      if (data.id === initId && data.function === "train_init") {
        pushNotification({ id: runId, message: "Starting training...", done: false, autoClose: false });
        worker.postMessage({
          function: "train_run",
          id: runId,
          smiles: allSmiles,
          labels: allLabels,
          epochs,
          batchSize,
          cachedEmbeddings,
        });
        return;
      }

      // Plain { id, message } progress ping from the worker (one per epoch,
      // includes loss + ETA) - not a train_epoch/train_done event, just
      // surface it as the same in-place-updating notification.
      if (!data.function && data.message) {
        pushNotification({ id: runId, message: data.message, done: false, autoClose: false });
        return;
      }

      if (data.function === "train_epoch") {
        setLossHistory((prev) => [...prev, { epoch: data.epoch, avgLoss: data.avgLoss }]);
        return;
      }

      if (data.function === "train_done") {
        worker.removeEventListener("message", handler);
        setTraining(false);
        pushNotification({ id: runId, type: "success", done: true, message: "GNN training done!" });
        const label =
          weightsMode === "pretrained"
            ? freezeEncoder
              ? "CheMeleon (frozen encoder, trained head)"
              : "CheMeleon (fine-tuned)"
            : `${encoder.toUpperCase()} (trained from scratch)`;
        setGnnModel({ ready: true, task, label });
      }
    };

    worker.addEventListener("message", handler);

    if (weightsMode === "pretrained") {
      worker.postMessage({
        function: "train_init",
        id: initId,
        pretrained: true,
        freezeEncoder,
        weightsBytes,
        readoutDims: finalReadoutDims,
        readout: finalReadout,
        task,
        lr: finalLr,
      });
    } else {
      worker.postMessage({
        function: "train_init",
        id: initId,
        encoder,
        hiddenDims: finalHiddenDims,
        readoutDims: finalReadoutDims,
        featureConfig,
        readout: finalReadout,
        task,
        lr: finalLr,
      });
    }
  }

  function onPredict() {
    // Not workerRef.current directly - that ref resets to null on remount
    // (e.g. navigating away mid-training and back), even though the actual
    // worker (and whatever it trained) is still alive in ChemGnnContext.
    if (!chemGnn?.postMessage || !modelReady) return;
    const worker = getWorker();

    const id = rdkitRequestId("gnn_predict");
    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (data.id !== id) return;
      worker.removeEventListener("message", handler);
      if (data.error) {
        pushNotification({ type: "warning", message: `Prediction failed: ${data.error}` });
        return;
      }
      setOneOffResult(data.prediction);
    };
    worker.addEventListener("message", handler);
    worker.postMessage({ function: "predict", id, smiles: oneOffSMILES });
  }

  // Downloads the current worker's trained weights as a .safetensors file -
  // just the trainable tensors (see WasmTrainer.exportCheckpoint on the
  // Rust side), no architecture metadata, so reloading it later requires
  // picking the same Weights/Architecture settings again first.
  function onSaveCheckpoint() {
    if (!chemGnn?.postMessage || !modelReady || savingCheckpoint) return;
    const worker = getWorker();
    const id = rdkitRequestId("gnn_save_checkpoint");
    setSavingCheckpoint(true);
    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (data.id !== id) return;
      worker.removeEventListener("message", handler);
      setSavingCheckpoint(false);
      if (data.error) {
        pushNotification({ type: "warning", message: `Couldn't save checkpoint: ${data.error}` });
        return;
      }
      const blob = new Blob([data.bytes], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gnn-checkpoint-${weightsMode === "pretrained" ? "chemeleon" : encoder}.safetensors`;
      a.click();
      URL.revokeObjectURL(url);
    };
    worker.addEventListener("message", handler);
    worker.postMessage({ function: "save_checkpoint", id });
  }

  // Rebuilds a trainer with the currently-selected Weights/Architecture
  // settings (train_init, same as onTrain would) and immediately loads the
  // chosen checkpoint file into it instead of training - skips backprop
  // entirely. The settings above must match what the checkpoint was saved
  // with, or this fails with a clear shape/name-mismatch error.
  async function onLoadCheckpoint() {
    if (!checkpointFile || training || searching || loadingCheckpoint) return;
    setLoadingCheckpoint(true);
    const worker = getWorker();
    const bytes = new Uint8Array(await checkpointFile.arrayBuffer());
    const initId = rdkitRequestId("gnn_ckpt_init");
    const loadId = rdkitRequestId("gnn_ckpt_load");

    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (data.id !== initId && data.id !== loadId) return;

      if (data.error) {
        worker.removeEventListener("message", handler);
        setLoadingCheckpoint(false);
        pushNotification({ type: "warning", message: `Couldn't load checkpoint: ${data.error}` });
        return;
      }
      if (data.id === initId && data.function === "train_init") {
        worker.postMessage({ function: "load_checkpoint", id: loadId, bytes });
        return;
      }
      if (data.id === loadId && data.function === "load_checkpoint") {
        worker.removeEventListener("message", handler);
        setLoadingCheckpoint(false);
        setLossHistory([]);
        setOneOffResult(null);
        const label =
          weightsMode === "pretrained"
            ? freezeEncoder
              ? "CheMeleon (frozen encoder, loaded checkpoint)"
              : "CheMeleon (fine-tuned, loaded checkpoint)"
            : `${encoder.toUpperCase()} (loaded checkpoint)`;
        setGnnModel({ ready: true, task, label });
        pushNotification({ type: "success", message: "Checkpoint loaded - no training needed." });
      }
    };
    worker.addEventListener("message", handler);

    if (weightsMode === "pretrained") {
      const weightsBytes = customWeightsFile ? new Uint8Array(await customWeightsFile.arrayBuffer()) : undefined;
      worker.postMessage({
        function: "train_init",
        id: initId,
        pretrained: true,
        freezeEncoder,
        weightsBytes,
        readoutDims,
        readout,
        task,
        lr,
      });
    } else {
      worker.postMessage({
        function: "train_init",
        id: initId,
        encoder,
        hiddenDims,
        readoutDims,
        featureConfig,
        readout,
        task,
        lr,
      });
    }
  }

  return (
    <div className="tools-container">
      <Group>
        <h3>Graph Neural Network</h3>
        <Badge color="grape" variant="light">GCN / MPNN / D-MPNN</Badge>
        <Badge color="blue" variant="light">+ CheMeleon fine-tuning</Badge>
        <Badge color="yellow" variant="filled">Beta</Badge>
      </Group>
      <Text size="sm" c="dimmed" mb="xs">
        This looks at the actual structure of each molecule (which atoms, which bonds, how they connect) instead
        of a fixed fingerprint. You can start completely from scratch, or start from{" "}
        <a href="https://arxiv.org/abs/2506.15792" target="_blank" rel="noopener noreferrer">CheMeleon</a>, a
        model that's already seen ~1 million real molecules and learned general chemistry from them.
      </Text>
      <Text size="sm" c="dimmed" mb="xs">
        Heads up: this trains right here in your browser tab, and everything runs locally on your own machine
        with nothing sent over the internet, so there's no upload/download wait. The one-time CheMeleon
        embedding step (used whenever the encoder is frozen) automatically spreads across several CPU cores;
        the actual training loop itself still runs on one core by default, since true per-step multicore made
        it slower, not faster, at realistic dataset sizes here - an experimental "Multi-worker training" option
        further down trades a bit of training-dynamics accuracy for using several cores there too, if you want
        to try it. From-scratch models can take longer to train well either way, especially with bigger or
        deeper settings.
      </Text>
      <Accordion variant="contained" mb="md">
        <Accordion.Item value="how-it-works">
          <Accordion.Control>How does this actually work? (optional reading)</Accordion.Control>
          <Accordion.Panel>
            <Text size="sm" c="dimmed">
              Every molecule is a graph: atoms are dots, bonds are lines connecting them. This model looks at
              that graph directly - each atom repeatedly "asks its neighbors what they are" and updates what it
              knows, a few rounds at a time (that's what the "Graph layers" below control). At the end, all of
              that gets squashed into one summary for the whole molecule, which a small final part turns into
              your prediction.
            </Text>
            <Text size="sm" c="dimmed" mt="xs">
              "From scratch" means the model starts knowing nothing and learns only from your dataset. The
              CheMeleon option instead starts from{" "}
              <a href="https://github.com/chemprop/chemprop" target="_blank" rel="noopener noreferrer">chemprop</a>
              's D-MPNN design, pretrained by the CheMeleon authors on real chemistry data - you're building on
              that head start instead of starting from zero, which usually needs less of your own data to work
              well. CheMeleon's frozen knowledge is also available as a fixed fingerprint (feeding a classical
              Random Forest/XGBoost model instead) under Advanced Pre-Processing, if you'd rather skip this page
              entirely.
            </Text>
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>

      <Paper withBorder p="md" radius="md">
        <Text fw={600} mb="sm">Weights</Text>
        <Select
          label="Start from"
          data={[
            { value: "scratch", label: "Random initialization (train from scratch)" },
            { value: "pretrained", label: "CheMeleon (pretrained on ~1M molecules)" },
          ]}
          value={weightsMode}
          onChange={(v) => v && setWeightsMode(v as "scratch" | "pretrained")}
          disabled={training}
        />

        {weightsMode === "pretrained" && (
          <>
            <Text size="sm" c="dimmed" mt="sm">
              CheMeleon already learned a lot about chemistry from ~1 million real molecules - you're building
              on that instead of starting from zero.
            </Text>
            <Switch
              mt="sm"
              label={
                <Group gap={4} wrap="nowrap">
                  <span>Keep CheMeleon's knowledge locked (recommended)</span>
                  <GlossaryTip>
                    On: only a small new layer is trained on top of CheMeleon - fast, and hard to mess up even
                    with a small dataset. Off: CheMeleon's own ~8.7M weights adjust to your data too ("fine-tuning") -
                    can work better, but needs a lot more example molecules or it risks just memorizing them
                    instead of learning something general.
                  </GlossaryTip>
                </Group>
              }
              description={freezeEncoder ? "Only the new top layer learns from your data." : "The whole model adjusts to your data - needs more examples."}
              checked={freezeEncoder}
              onChange={(e) => setFreezeEncoder(e.currentTarget.checked)}
              disabled={training}
            />
            <FileInput
              mt="sm"
              label={
                <Group gap={4} wrap="nowrap">
                  <span>Encoder weights</span>
                  <GlossaryTip>
                    Optional. Leave empty to use the bundled CheMeleon weights. Advanced: load your own D-MPNN
                    checkpoint instead (safetensors format, tensors named
                    W_i.weight/W_h.weight/W_o.weight/W_o.bias) - if it doesn't match that shape, you'll get an
                    "encoder not available" error rather than a silent wrong result.
                  </GlossaryTip>
                </Group>
              }
              placeholder="CheMeleon (bundled default)"
              accept=".safetensors"
              value={customWeightsFile}
              onChange={setCustomWeightsFile}
              clearable
              disabled={training}
            />
          </>
        )}
      </Paper>

      <Paper withBorder p="md" radius="md" mt="md">
        <Text fw={600} mb="sm">Architecture</Text>
        <Group grow>
          <Select
            label={
              <Group gap={4} wrap="nowrap">
                <span>Encoder</span>
                <GlossaryTip>
                  The part of the model that "reads" a molecule's atoms and bonds and turns them into numbers
                  it can learn from. {ENCODER_TIP[weightsMode === "pretrained" ? "dmpnn" : encoder]}
                </GlossaryTip>
              </Group>
            }
            description={weightsMode === "pretrained" ? "Fixed - CheMeleon's own design" : ENCODER_SHORT[encoder]}
            data={[
              { value: "gcn", label: "GCN" },
              { value: "mpnn", label: "MPNN" },
              { value: "dmpnn", label: "D-MPNN" },
            ]}
            value={weightsMode === "pretrained" ? "dmpnn" : encoder}
            onChange={(v) => v && setEncoder(v as EncoderKind)}
            disabled={training || weightsMode === "pretrained"}
          />
          <Select
            label={
              <Group gap={4} wrap="nowrap">
                <span>Readout Pooling</span>
                <GlossaryTip>
                  Once every atom has its own description, this combines them into ONE description for the
                  whole molecule. Mean = average them (usually the safer default). Sum = add them up (can help
                  if the property scales with molecule size).
                </GlossaryTip>
              </Group>
            }
            data={[
              { value: "mean", label: "Mean" },
              { value: "sum", label: "Sum" },
            ]}
            value={readout}
            onChange={(v) => v && setReadout(v as "mean" | "sum")}
            disabled={training}
          />
        </Group>
        {weightsMode === "pretrained" ? (
          <Text size="sm" c="dimmed" mt="sm">
            CheMeleon's shape is fixed: {CHEMELEON_HIDDEN_DIM}-wide, {CHEMELEON_DEPTH} graph layers. You can't
            change that (it's baked into the pretrained weights), but you can still reshape the small readout
            layers below - those always start fresh, pretrained or not.
          </Text>
        ) : (
          <div style={{ marginTop: "0.75rem" }}>
            <LayerEditor
              label="Graph layers - one row per pass over the molecule"
              tooltip={
                <>
                  Each row is one round where every atom "compares notes" with its neighbors and updates what it
                  knows. More rows = atoms can sense farther across the molecule (a chain of 5 rows lets an atom
                  sense something 5 bonds away), but the model also gets bigger and slower. The number in each
                  row is that round's "working memory" size - bigger numbers can hold more detail but need more
                  example molecules to avoid just memorizing your training set. Drag rows to reorder, or use the
                  ↑↓ buttons.
                </>
              }
              layers={hiddenDims}
              onChange={setHiddenDims}
              disabled={training}
              min={4}
              max={512}
              minLayers={1}
              defaultWidth={64}
            />
          </div>
        )}

        <div style={{ marginTop: "1rem" }}>
          <LayerEditor
            label="Readout layers - turn the whole-molecule summary into a prediction"
            tooltip={
              <>
                After the graph layers finish and every atom's info is averaged into one "whole molecule"
                summary, these rows turn that summary into your final number (or yes/no). This part is always
                trained fresh, even when using CheMeleon's pretrained graph layers above. Most datasets do fine
                with just one row here.
              </>
            }
            layers={readoutDims}
            onChange={setReadoutDims}
            disabled={training}
            min={2}
            max={512}
            minLayers={0}
            defaultWidth={64}
            emptyHint="No extra layers - goes straight from the molecule summary to the final prediction."
          />
        </div>
      </Paper>

      {weightsMode !== "pretrained" && (
        <Paper withBorder p="md" radius="md" mt="md">
          <Text fw={600} mb="xs">What the model gets to see</Text>
          <FeatureToggles value={featureConfig} onChange={setFeatureConfig} disabled={training} />
        </Paper>
      )}

      <Paper withBorder p="md" radius="md" mt="md">
        <Text fw={600} mb="sm">Training</Text>
        <Group grow>
          <NumberInput
            label={
              <Group gap={4} wrap="nowrap">
                <span>Epochs</span>
                <GlossaryTip>
                  One epoch = the model has looked at every molecule in your dataset once. More epochs usually
                  means better learning, up to a point - too many and it can start memorizing instead of
                  generalizing.
                </GlossaryTip>
              </Group>
            }
            value={epochs}
            min={1}
            max={500}
            onChange={(v) => setEpochs(Number(v))}
            disabled={training}
          />
          <NumberInput
            label={
              <Group gap={4} wrap="nowrap">
                <span>Batch size</span>
                <GlossaryTip>
                  How many molecules the model looks at before each weight update. Bigger batches make each
                  update steadier (averaged over more molecules) but update less often; smaller batches update
                  more often, which can learn faster on tiny datasets but is noisier.
                </GlossaryTip>
              </Group>
            }
            value={batchSize}
            min={1}
            max={512}
            onChange={(v) => setBatchSize(Number(v))}
            disabled={training}
          />
          <NumberInput
            label={
              <Group gap={4} wrap="nowrap">
                <span>Learning rate</span>
                <GlossaryTip>
                  How big a step the model takes each time it corrects itself. Too high and it can overshoot
                  and never settle down; too low and training crawls. The default (0.001) is a reasonable
                  starting point.
                </GlossaryTip>
              </Group>
            }
            value={lr}
            decimalScale={5}
            step={0.0005}
            min={0.00001}
            max={0.1}
            onChange={(v) => setLr(Number(v))}
            disabled={training || useRandomSearch}
          />
        </Group>

        <Switch
          mt="md"
          label={
            <Group gap={4} wrap="nowrap">
              <span>Multi-worker training (experimental)</span>
              <GlossaryTip>
                Splits your dataset across several workers that each train independently, syncing (averaging)
                their weights every few epochs instead of every batch - true per-batch multicore was tried here
                and measured slower, not faster, at these dataset sizes (see the page intro above). This is an
                approximation of single-worker training, not a strict improvement - it changes training
                dynamics slightly, so compare against a normal run before trusting it for a given dataset.
              </GlossaryTip>
            </Group>
          }
          description="Uses several CPU cores instead of one, at the cost of slightly different training dynamics."
          checked={multiWorker}
          onChange={(e) => setMultiWorker(e.currentTarget.checked)}
          disabled={training}
        />
        {multiWorker && (
          <Group grow mt="sm">
            <NumberInput
              label="Workers"
              value={multiWorkerCount}
              min={2}
              max={8}
              onChange={(v) => setMultiWorkerCount(Number(v))}
              disabled={training}
            />
            <NumberInput
              label="Sync every N epochs"
              value={syncEveryEpochs}
              min={1}
              max={Math.max(1, epochs)}
              onChange={(v) => setSyncEveryEpochs(Number(v))}
              disabled={training}
            />
          </Group>
        )}

        <Switch
          mt="md"
          label={
            <Group gap={4} wrap="nowrap">
              <span>Auto-tune settings for me</span>
              <GlossaryTip>
                Tries {nIter} random combinations of hidden dim, depth, readout and learning rate ({TRIAL_EPOCHS}{" "}
                short epochs each, split across 2 workers running in parallel), picks whichever scores best on
                a held-out 20% of your data, then trains the final model on everything using those settings.
              </GlossaryTip>
            </Group>
          }
          description={
            weightsMode === "pretrained"
              ? "Not available when starting from CheMeleon - those settings are fixed by the pretrained checkpoint."
              : "Tries several settings automatically and keeps whichever works best, instead of you guessing."
          }
          checked={useRandomSearch && weightsMode !== "pretrained"}
          onChange={(e) => setUseRandomSearch(e.currentTarget.checked)}
          disabled={training || weightsMode === "pretrained"}
        />
        {useRandomSearch && weightsMode !== "pretrained" && (
          <NumberInput
            mt="sm"
            label="Search trials"
            value={nIter}
            min={2}
            max={40}
            onChange={(v) => setNIter(Number(v))}
            disabled={training}
          />
        )}
      </Paper>

      <Paper withBorder p="md" radius="md" mt="md">
        <Text fw={600} mb="sm">Checkpoint</Text>
        <Text size="sm" c="dimmed" mb="sm">
          Save this worker's trained weights to a file, or load a previously saved one back in to skip
          training entirely. The Weights/Architecture settings above must match what it was saved with -
          a mismatch fails with a clear error rather than a silently wrong model.
        </Text>
        <Group align="flex-end" wrap="wrap">
          <FileInput
            style={{ flex: 1, minWidth: 220 }}
            label="Checkpoint file"
            placeholder="Pick a .safetensors checkpoint"
            accept=".safetensors"
            value={checkpointFile}
            onChange={setCheckpointFile}
            clearable
            disabled={training || searching || loadingCheckpoint}
          />
          <Button
            variant="light"
            color="grape"
            loading={loadingCheckpoint}
            disabled={training || searching || !checkpointFile}
            onClick={onLoadCheckpoint}
          >
            Load checkpoint
          </Button>
          <Button
            variant="light"
            color="grape"
            loading={savingCheckpoint}
            disabled={training || searching || !modelReady}
            onClick={onSaveCheckpoint}
          >
            Save checkpoint
          </Button>
        </Group>
      </Paper>

      {searching && (
        <Group mt="md" gap="xs">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">{searchStatus}</Text>
        </Group>
      )}

      <Button
        mt="md"
        fullWidth
        size="md"
        color="grape"
        loading={training}
        disabled={training || searching || ligand.length === 0}
        onClick={onTrain}
      >
        {searching
          ? "Searching..."
          : training
            ? `Training... epoch ${lossHistory.length}/${targetEpochs || epochs}`
            : weightsMode === "pretrained"
              ? `${freezeEncoder ? "Train head on frozen" : "Fine-tune"} CheMeleon`
              : useRandomSearch
                ? `Search then Train ${encoder.toUpperCase()}`
                : `Train ${encoder.toUpperCase()}`}
      </Button>

      {modelReady && (
        <Stack mt="md" gap="md">
          {hasResults && (
            <Paper withBorder p="md" radius="md">
              <Group justify="space-between" mb="xs">
                <Text fw={600}>Training Loss</Text>
                <Text size="sm" c="dimmed">latest: {lastLoss?.toFixed(4)}</Text>
              </Group>
              <svg width="100%" height={140} viewBox={`0 0 ${Math.max(lossHistory.length - 1, 1)} ${maxLoss}`} preserveAspectRatio="none" style={{ display: "block" }}>
                <polyline
                  fill="none"
                  stroke="#8b5cf6"
                  strokeWidth={maxLoss * 0.02}
                  points={lossHistory.map((e, i) => `${i},${maxLoss - e.avgLoss}`).join(" ")}
                />
              </svg>
            </Paper>
          )}

          <Paper withBorder p="md" radius="md">
            <Text fw={600} mb="sm">Predict single molecule</Text>
            <Group>
              <Input style={{ width: "20%" }} value={oneOffSMILES} onChange={(e) => setOneOffSMILES(e.target.value)} placeholder="SMILES string" />
              <Dropdown buttonText="Draw molecule">
                <JSME width="300px" height="300px" onChange={(smiles) => setOneOffSMILES(smiles)} />
              </Dropdown>
              <Button onClick={onPredict} color="grape">Predict</Button>
            </Group>
            {oneOffResult !== null && (
              <>
                <Text fw={600} mt="sm">
                  {task === "regression"
                    ? `Predicted ${target.activity_columns?.[0]}: ${round(oneOffResult, 4)}`
                    : `Active probability: ${round(oneOffResult, 4)}`}
                </Text>
                <ActivityInterpretation columnName={target.activity_columns?.[0] || ""} value={oneOffResult} task={task} />
              </>
            )}
          </Paper>
        </Stack>
      )}
    </div>
  );
}

// Worker for chem_gnn_rs (Candle-based Rust GNN encoders, compiled to WASM):
// CheMeleon's frozen pretrained embedding, training GCN/MPNN/D-MPNN from
// scratch, and training on top of CheMeleon's pretrained D-MPNN encoder
// (head-only or full fine-tune). A separate module-type worker from
// rdkit.mjs (a classic worker, so it can't use `import`) - loads its own
// RDKit instance the same eval-based way rdkit.mjs uses importScripts,
// since a module worker has no importScripts of its own.
//
// Two wasm builds exist side by side: the plain single-threaded one
// (always used - see below) and a rayon-threaded one under
// /chem_gnn_rs/threaded/ that parallelizes trainBatch/embedBatch's
// per-molecule work across a Web Worker-backed thread pool. The threaded
// build genuinely works (verified end-to-end: initThreadPool spins up real
// workers, training completes correctly) - but it's NOT used by default,
// because benchmarking it against the plain build (both a small
// from-scratch GCN run and a full CheMeleon fine-tune) showed it ~20-25%
// SLOWER, not faster, at the batch sizes tested (8-16 molecules/batch, up
// to ~60 molecules total). The atomics-enabled build appears to carry
// inherent overhead (codegen and/or the Worker-based thread pool itself)
// that these problem sizes don't amortize. It may still pay off at larger
// scale (bigger datasets/batches) - not verified either way - so the
// build stays available for whoever wants to test that, but
// ensureChemGnn() intentionally always loads the plain build until someone
// has data showing threading actually wins for a real workload here.
let chemGnn = null; // the loaded module: { default, WasmChemeleon, WasmTrainer }

let RDKitInstance = null;
let chemGnnReadyPromise = null;
let chemeleonInstance = null;
let chemeleonWeightsBytes = null;
let trainerInstance = null;
// Whether trainerInstance's encoder is frozen (fromPretrained's
// freezeEncoder) - a frozen encoder's embeddings never change across
// epochs, so trainRun caches them once instead of rerunning the graph
// convolution every epoch (see trainRun below).
let trainerFrozen = false;

function notify(message) {
  self.postMessage(message);
}

async function loadRDKit() {
  if (RDKitInstance) return RDKitInstance;
  const code = await (await fetch("/rdkit/RDKit_minimal.js")).text();
  (0, eval)(code); // defines global initRDKitModule, same trick used to test this worker's logic under Node
  RDKitInstance = await initRDKitModule({
    locateFile: () => new URL("/rdkit/RDKit_minimal.wasm", self.location.origin).href,
  });
  return RDKitInstance;
}

async function ensureChemGnn() {
  if (!chemGnnReadyPromise) {
    chemGnnReadyPromise = (async () => {
      chemGnn = await import("/chem_gnn_rs/chem_gnn_rs.js");
      await chemGnn.default();
    })();
  }
  await chemGnnReadyPromise;
}

// Wraps candle's own load error with a clearer explanation of what's
// expected, without hiding the original message. Shared by every path that
// constructs something from a safetensors checkpoint (frozen embedding,
// pretrained-init training).
function wrapEncoderError(fn) {
  try {
    return fn();
  } catch (e) {
    const original = e.message || String(e);
    throw new Error(
      `Not a compatible D-MPNN encoder checkpoint (needs safetensors-format W_i.weight, W_h.weight, ` +
      `W_o.weight, W_o.bias tensors). Encoder not available: ${original}`,
    );
  }
}

// Fetches (and caches) the bundled CheMeleon weights, unless the caller
// supplied its own checkpoint bytes. Shared by the frozen-embedding path
// and pretrained-init training, so both benefit from the same one-time
// 17MB download.
async function loadChemeleonBytes(requestId, customBytes) {
  if (customBytes) return customBytes;
  if (chemeleonWeightsBytes) return chemeleonWeightsBytes;
  notify({ id: requestId, message: "Loading CheMeleon weights (17MB, cached after first load)..." });
  const resp = await fetch("/chem_gnn_rs/chemeleon_encoder.safetensors");
  if (!resp.ok) {
    throw new Error(`Failed to fetch CheMeleon weights: HTTP ${resp.status}`);
  }
  chemeleonWeightsBytes = new Uint8Array(await resp.arrayBuffer());
  return chemeleonWeightsBytes;
}

async function ensureChemeleon(requestId, customWeightsBytes) {
  if (customWeightsBytes) {
    // User-supplied weights: already in memory (came in via postMessage),
    // so just construct fresh each time rather than caching - cheap, and
    // keeps a bad upload from clobbering the working default instance.
    return wrapEncoderError(() => new chemGnn.WasmChemeleon(customWeightsBytes));
  }
  if (chemeleonInstance) return chemeleonInstance;
  const bytes = await loadChemeleonBytes(requestId);
  chemeleonInstance = wrapEncoderError(() => new chemGnn.WasmChemeleon(bytes));
  return chemeleonInstance;
}

// Resolves each SMILES to its RDKit atoms/bonds JSON once, so callers doing
// many passes over the same molecules (e.g. one train_step per epoch) don't
// reparse. Invalid SMILES map to null and are skipped by callers.
async function moleculeInfoFor(smilesList) {
  const RDKit = await loadRDKit();
  return smilesList.map((smi) => {
    const mol = RDKit.get_mol(smi);
    if (!mol) return null;
    const info = { atoms: mol.get_atoms_info(), bonds: mol.get_bonds_info() };
    mol.delete();
    return info;
  });
}

self.onmessage = async (event) => {
  const { function: fn, id, ...params } = event.data;
  try {
    switch (fn) {
      case "embed_chemeleon":
        await embedChemeleon(params, id);
        break;
      case "embed_finetune_cache":
        await embedFinetuneCache(params, id);
        break;
      case "train_init":
        await trainInit(params, id);
        break;
      case "train_run":
        await trainRun(params, id);
        break;
      case "predict":
        await predictOne(params, id);
        break;
      case "predict_batch":
        await predictBatch(params, id);
        break;
      case "save_checkpoint":
        await saveCheckpoint(params, id);
        break;
      case "load_checkpoint":
        await loadCheckpointHandler(params, id);
        break;
      case "average_checkpoints":
        await averageCheckpointsHandler(params, id);
        break;
      default:
        throw new Error(`Unknown function: ${fn}`);
    }
  } catch (error) {
    notify({ id, error: error.message || String(error) });
  }
};

// Molecules per call into the Rust side. Purely a throughput/progress-
// reporting knob (unlike train_run's batch size, it doesn't change any
// math) - bigger batches give the `wasm-threads` build's rayon pool more
// to spread across cores per call, at the cost of coarser progress
// updates and holding more molecules' JSON in memory at once. Exposed to
// callers as `params.batchSize` so it's tunable from the UI rather than
// fixed.
const DEFAULT_BATCH_SIZE = 32;

function resolveBatchSize(params) {
  return Number.isFinite(params.batchSize) && params.batchSize > 0
    ? Math.floor(params.batchSize)
    : DEFAULT_BATCH_SIZE;
}

// ── CheMeleon: frozen pretrained embedding ──────────────────────────────────
async function embedChemeleon(params, requestId) {
  await ensureChemGnn();
  const chemeleon = await ensureChemeleon(requestId, params.weightsBytes);
  const smilesList = params.smiles || [];
  const infos = await moleculeInfoFor(smilesList);
  const batchSize = resolveBatchSize(params);
  const hiddenDim = chemeleon.hiddenDim();

  // Only valid SMILES go to embedBatch (Rust has no concept of a "null"
  // molecule); invalid ones are re-inserted as null at their original
  // index afterwards, same convention callers already expect.
  const validIdx = [];
  const validAtoms = [];
  const validBonds = [];
  infos.forEach((info, i) => {
    if (info) {
      validIdx.push(i);
      validAtoms.push(info.atoms);
      validBonds.push(info.bonds);
    }
  });

  const embeddings = new Array(infos.length).fill(null);
  for (let i = 0; i < validIdx.length; i += batchSize) {
    const end = Math.min(i + batchSize, validIdx.length);
    const flat = chemeleon.embedBatch(validAtoms.slice(i, end), validBonds.slice(i, end));
    for (let k = i; k < end; k++) {
      const offset = (k - i) * hiddenDim;
      embeddings[validIdx[k]] = Array.from(flat.slice(offset, offset + hiddenDim));
    }
    notify({ id: requestId, message: `CheMeleon embedding: ${end}/${validIdx.length}` });
  }

  notify({ id: requestId, function: "embed_chemeleon", embeddings, hiddenDim });
}

// ── CheMeleon fine-tune: pooled frozen-encoder embedding cache ─────────────
// Same math as trainRun's own cache loop below (embed_batch_for_cache on a
// from-pretrained, frozen WasmTrainer) but exposed standalone so
// gnnWorkerPool.ts's embedFinetuneCachePooled can split a dataset's
// molecules across several of these workers before a single dedicated
// worker does the actual (inherently sequential - each step depends on the
// last weight update) training loop. `readout` only affects the pooling
// step here (mean/sum over atoms, matching whatever the real trainer will
// use) - readoutDims/task/lr are irrelevant since this never touches the
// FFN head, so fixed dummy values are fine.
async function embedFinetuneCache(params, requestId) {
  await ensureChemGnn();
  const bytes = await loadChemeleonBytes(requestId, params.weightsBytes);
  const trainer = wrapEncoderError(() =>
    chemGnn.WasmTrainer.fromPretrained(bytes, [1], params.readout || "mean", "regression", 0.001, true),
  );
  const smilesList = params.smiles || [];
  const infos = await moleculeInfoFor(smilesList);
  const batchSize = resolveBatchSize(params);
  const hiddenDim = trainer.hiddenDim();

  const validIdx = [];
  const validAtoms = [];
  const validBonds = [];
  infos.forEach((info, i) => {
    if (info) {
      validIdx.push(i);
      validAtoms.push(info.atoms);
      validBonds.push(info.bonds);
    }
  });

  const embeddings = new Array(infos.length).fill(null);
  for (let i = 0; i < validIdx.length; i += batchSize) {
    const end = Math.min(i + batchSize, validIdx.length);
    const flat = trainer.embedBatchForCache(validAtoms.slice(i, end), validBonds.slice(i, end));
    const hidden = flat.length / (end - i);
    for (let k = i; k < end; k++) {
      const offset = (k - i) * hidden;
      embeddings[validIdx[k]] = Array.from(flat.slice(offset, offset + hidden));
    }
    notify({ id: requestId, message: `CheMeleon embedding: ${end}/${validIdx.length}` });
  }

  notify({ id: requestId, function: "embed_finetune_cache", embeddings, hiddenDim });
}

// ── Train GCN/MPNN/D-MPNN from scratch, or fine-tune CheMeleon ──────────────
async function trainInit(params, requestId) {
  await ensureChemGnn();
  // readoutDims: FFN widths before the final (fixed) width-1 output layer.
  // Historical default [hiddenDim] reproduces the old fixed 2-layer head.
  const readoutDims = params.readoutDims ?? [params.hiddenDim ?? 128];
  if (params.pretrained) {
    const bytes = await loadChemeleonBytes(requestId, params.weightsBytes);
    trainerInstance = wrapEncoderError(() =>
      chemGnn.WasmTrainer.fromPretrained(bytes, readoutDims, params.readout, params.task, params.lr, params.freezeEncoder),
    );
    trainerFrozen = !!params.freezeEncoder;
  } else {
    // hiddenDims: one width per graph-conv layer (the layer editor) - a
    // uniform [hiddenDim, ...] (repeated `depth` times) reproduces the old
    // single-hidden-dim/depth behavior for callers that haven't been
    // updated to send hiddenDims directly.
    const hiddenDims = params.hiddenDims ?? Array(params.depth ?? 3).fill(params.hiddenDim ?? 64);
    trainerInstance = new chemGnn.WasmTrainer(
      params.encoder,
      hiddenDims,
      readoutDims,
      params.readout,
      params.task,
      params.lr,
      params.featureConfig ?? null,
    );
    trainerFrozen = false;
  }
  notify({ id: requestId, function: "train_init", numParams: trainerInstance.numParams() });
}

async function trainRun(params, requestId) {
  await ensureChemGnn();
  if (!trainerInstance) throw new Error("Call train_init before train_run");

  const { smiles, labels, epochs, valSmiles, valLabels, task, cachedEmbeddings: precomputedEmbeddings } = params;
  // Molecules per optimizer step. AdamW's per-parameter update touches
  // every weight (including a fine-tuned CheMeleon encoder's ~2000-dim
  // tensors), so batching amortizes that fixed cost over many molecules
  // instead of paying it once per molecule - see `Trainer::train_batch`
  // in the Rust crate. Also the chunk size for the frozen-encoder
  // embedding cache below, where (with the `wasm-threads` build) it's
  // purely a parallelism/throughput knob instead.
  const trainBatchSize = resolveBatchSize(params);
  const infos = await moleculeInfoFor(smiles);

  const validSmiles = [];
  const validAtoms = [];
  const validBonds = [];
  const validLabels = [];
  // Filtered in lockstep with validSmiles/etc below, only when the caller
  // precomputed the frozen-encoder cache itself across a worker pool (see
  // embedFinetuneCache above / gnnWorkerPool.ts's embedFinetuneCachePooled)
  // - same order/null convention as `infos`.
  const validPrecomputed = precomputedEmbeddings ? [] : null;
  for (let i = 0; i < smiles.length; i++) {
    if (!infos[i]) continue;
    validSmiles.push(smiles[i]);
    validAtoms.push(infos[i].atoms);
    validBonds.push(infos[i].bonds);
    validLabels.push(labels[i]);
    if (validPrecomputed) validPrecomputed.push(precomputedEmbeddings[i]);
  }
  if (validSmiles.length === 0) throw new Error("No valid SMILES to train on");

  // A frozen encoder's embeddings are the same every epoch (only the
  // readout head has trainable weights), so compute them once here instead
  // of rerunning CheMeleon's depth-6, hidden_dim=2048 graph convolution on
  // every molecule on every epoch - by far the dominant cost when
  // freezeEncoder is on (the default; see the GNN page's "frozen"
  // toggle). If the caller already computed this in parallel across a
  // worker pool, use that instead - but only if it agrees on which
  // molecules are valid (should always be true, both passes run the same
  // RDKit parse; falling back is just a safety net against a pool worker
  // disagreeing with this one for some reason) - otherwise fall through to
  // computing it here, same as before pooling existed.
  let cachedEmbeddings = validPrecomputed && validPrecomputed.every((e) => e != null) ? validPrecomputed : null;
  if (!cachedEmbeddings && trainerFrozen) {
    notify({
      id: requestId,
      message: `Embedding ${validSmiles.length} molecules with the frozen encoder (one-time cost)...`,
    });
    cachedEmbeddings = new Array(validSmiles.length);
    for (let i = 0; i < validSmiles.length; i += trainBatchSize) {
      const end = Math.min(i + trainBatchSize, validSmiles.length);
      const flat = trainerInstance.embedBatchForCache(validAtoms.slice(i, end), validBonds.slice(i, end));
      const hidden = flat.length / (end - i);
      for (let k = i; k < end; k++) {
        const offset = (k - i) * hidden;
        cachedEmbeddings[k] = flat.slice(offset, offset + hidden);
      }
    }
  }

  const runBatch = (i, end) => {
    const batchLabels = validLabels.slice(i, end);
    if (cachedEmbeddings) {
      const flat = [];
      for (let k = i; k < end; k++) flat.push(...cachedEmbeddings[k]);
      return trainerInstance.trainBatchFromEmbeddings(flat, batchLabels);
    }
    return trainerInstance.trainBatch(
      validSmiles.slice(i, end),
      validAtoms.slice(i, end),
      validBonds.slice(i, end),
      batchLabels,
    );
  };

  const start = Date.now();
  for (let epoch = 0; epoch < epochs; epoch++) {
    let totalLoss = 0;
    let n = 0;
    for (let i = 0; i < validSmiles.length; i += trainBatchSize) {
      const end = Math.min(i + trainBatchSize, validSmiles.length);
      const batchSize = end - i;
      totalLoss += runBatch(i, end) * batchSize;
      n += batchSize;
    }
    const avgLoss = n > 0 ? totalLoss / n : NaN;
    const elapsed = (Date.now() - start) / 1000;
    const avgPerEpoch = elapsed / (epoch + 1);
    const remaining = avgPerEpoch * (epochs - epoch - 1);
    const eta = remaining > 1 ? ` (~${Math.round(remaining)}s left)` : "";
    notify({
      id: requestId,
      message: `Training: epoch ${epoch + 1}/${epochs}, loss ${avgLoss.toFixed(4)}${eta}`,
    });
    notify({ id: requestId, function: "train_epoch", epoch: epoch + 1, epochs, avgLoss });
  }

  // Optional held-out scoring (used by the randomized-search trial pool to
  // compare hyperparameter combos on data they weren't trained on, rather
  // than just comparing training loss - which trivially favors more
  // capacity/more epochs, not generalization).
  let validationScore = null;
  if (valSmiles && valSmiles.length > 0) {
    const valInfos = await moleculeInfoFor(valSmiles);
    const preds = [];
    for (let i = 0; i < valInfos.length; i++) {
      const info = valInfos[i];
      if (!info) continue;
      const pred = trainerFrozen
        ? trainerInstance.predictFromEmbedding(trainerInstance.embedForCache(info.atoms, info.bonds))
        : trainerInstance.predict(info.atoms, info.bonds);
      preds.push({ pred, label: valLabels[i] });
    }
    if (preds.length > 0) {
      if (task === "classification") {
        const correct = preds.filter((p) => (p.pred >= 0.5 ? 1 : 0) === p.label).length;
        validationScore = correct / preds.length; // accuracy - higher is better
      } else {
        const mae = preds.reduce((sum, p) => sum + Math.abs(p.pred - p.label), 0) / preds.length;
        validationScore = mae; // lower is better
      }
    }
  }

  notify({ id: requestId, function: "train_done", numParams: trainerInstance.numParams(), validationScore });
}

async function predictOne(params, requestId) {
  if (!trainerInstance) throw new Error("No trained model - train one first");
  const RDKit = await loadRDKit();
  const mol = RDKit.get_mol(params.smiles);
  if (!mol) throw new Error(`RDKit could not parse SMILES: ${params.smiles}`);
  const prediction = trainerInstance.predict(mol.get_atoms_info(), mol.get_bonds_info());
  mol.delete();
  notify({ id: requestId, function: "predict", prediction });
}

// Scores many molecules against whatever model train_init/train_run last
// built on THIS worker instance - used by Screen ("predict from dataset")
// and Generative Chemistry to score candidates with a trained GNN/CheMeleon
// model instead of (or alongside) the classical RF/XGBoost pipeline.
// Invalid SMILES map to null, same convention as embed_chemeleon.
async function predictBatch(params, requestId) {
  if (!trainerInstance) throw new Error("No trained GNN model on this worker - train one on the GNN page first");
  const smilesList = params.smiles || [];
  const infos = await moleculeInfoFor(smilesList);

  const predictions = [];
  for (let i = 0; i < infos.length; i++) {
    const info = infos[i];
    predictions.push(info ? trainerInstance.predict(info.atoms, info.bonds) : null);
    if ((i + 1) % 25 === 0 || i === infos.length - 1) {
      notify({ id: requestId, message: `GNN scoring: ${i + 1}/${infos.length}` });
    }
  }

  notify({ id: requestId, function: "predict_batch", predictions });
}

// ── Save/load a trained model's weights as a portable checkpoint file ───────
// Lets a trained GCN/MPNN/D-MPNN (from scratch or fine-tuned CheMeleon)
// survive a page reload, or be shared, without retraining from zero. Just
// the trainable weights (see WasmTrainer.exportCheckpoint on the Rust
// side) - the architecture (encoder/hiddenDim/depth/readout/task/frozen)
// isn't stored alongside them, so loading requires train_init to have
// already built a trainer with the matching settings; a mismatch fails
// with a clear shape/name error instead of silently loading garbage.
async function saveCheckpoint(params, requestId) {
  if (!trainerInstance) throw new Error("No trained model to save - train one first");
  const bytes = trainerInstance.exportCheckpoint();
  self.postMessage({ id: requestId, function: "save_checkpoint", bytes }, [bytes.buffer]);
}

async function loadCheckpointHandler(params, requestId) {
  if (!trainerInstance) {
    throw new Error("Call train_init (with the checkpoint's original architecture settings) before loading a checkpoint");
  }
  trainerInstance.loadCheckpoint(params.bytes);
  notify({ id: requestId, function: "load_checkpoint", numParams: trainerInstance.numParams() });
}

// ── Multi-worker "local SGD" training: average several workers' checkpoints ─
// A pure function of the checkpoint bytes themselves (chem_gnn_rs's
// averageCheckpoints - a free wasm function, not a WasmTrainer method, so
// it doesn't touch this worker's own trainerInstance at all) - called on
// one designated worker by gnnMultiWorkerTrain.ts after collecting every
// worker's checkpoint via save_checkpoint, so it works whichever worker in
// the pool happens to receive it.
async function averageCheckpointsHandler(params, requestId) {
  await ensureChemGnn();
  const merged = chemGnn.averageCheckpoints(params.buffers);
  self.postMessage({ id: requestId, function: "average_checkpoints", bytes: merged }, [merged.buffer]);
}

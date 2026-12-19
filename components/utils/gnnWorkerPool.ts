// Splits a CheMeleon frozen-encoder embedding job across several
// chem_gnn.mjs workers instead of one, since each molecule's embedding is
// independent of every other (see WasmChemeleon::embed_batch and
// WasmTrainer::embed_batch_for_cache in chem_gnn_rs/src/wasm.rs - both
// pure forward passes, no shared mutable state between molecules). This is
// the one piece of the Rust GNN that keeps close to linear speedup from
// more workers - unlike the actual training loop, where SharedArrayBuffer/
// rayon threading of that loop was tried and shelved (see chem_gnn.mjs's
// top-of-file comment and chem_gnn_rs/README.md's "WASM, multithreaded"
// section) because per-step weight synchronization overhead outweighed the
// win at realistic dataset sizes. There's no equivalent sync problem here:
// each worker gets one contiguous shard, runs it to completion, and
// reports back once - message-passing overhead is paid per shard, not per
// batch.
import { rdkitRpc, rdkitRequestId } from "./rdkit_rpc";

const MAX_POOL_WORKERS = 6;
// Below this many molecules per worker, splitting isn't worth it - every
// extra worker pays its own CheMeleon weights fetch (browser-cached after
// the first, so cheap) and WASM encoder construction (not free), and for
// small datasets a single worker finishes before a pool would even finish
// spinning up.
const MIN_PER_WORKER = 16;

function poolSize(n: number): number {
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  const byCores = Math.max(1, Math.min(cores - 1, MAX_POOL_WORKERS));
  const byWork = Math.max(1, Math.floor(n / MIN_PER_WORKER));
  return Math.max(1, Math.min(byCores, byWork));
}

// Contiguous chunks (not round-robin) - reassembly is then a plain
// flat concat in shard order, no per-item bookkeeping needed.
function chunk<T>(items: T[], parts: number): T[][] {
  const size = Math.ceil(items.length / parts);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out.filter((shard) => shard.length > 0);
}

export type PooledEmbedResult = { embeddings: (number[] | null)[]; hiddenDim: number };

type EmbedFn = "embed_chemeleon" | "embed_finetune_cache";

async function runShard(worker: Worker, fn: EmbedFn, message: Record<string, any>): Promise<PooledEmbedResult> {
  const id = rdkitRequestId(fn);
  const data = await rdkitRpc(worker, { function: fn, id, ...message }, fn);
  return { embeddings: data.embeddings, hiddenDim: data.hiddenDim };
}

// Shared driver: resolves pool size from dataset size/core count, falls
// back to `fallbackWorker` (the caller's existing persistent worker, left
// running afterwards) for small datasets instead of paying pool spin-up
// cost, otherwise spins up a short-lived pool, dispatches one contiguous
// shard per worker, merges results back in original order, and always
// tears the pool down (`finally`) even if a shard rejects.
async function runPooled(
  smiles: string[],
  fn: EmbedFn,
  extraParams: Record<string, any>,
  fallbackWorker: Worker,
  onProgress?: (message: string) => void,
): Promise<PooledEmbedResult> {
  const workerCount = poolSize(smiles.length);
  if (workerCount <= 1) {
    return runShard(fallbackWorker, fn, { smiles, ...extraParams });
  }

  const shards = chunk(smiles, workerCount);
  const workers = shards.map(() => new Worker("/workers/chem_gnn.mjs", { type: "module" }));
  let done = 0;
  try {
    const results = await Promise.all(
      shards.map((shard, i) =>
        runShard(workers[i], fn, { smiles: shard, ...extraParams }).then((r) => {
          done++;
          onProgress?.(`CheMeleon embedding: ${done}/${shards.length} worker shards done`);
          return r;
        }),
      ),
    );
    return {
      embeddings: results.flatMap((r) => r.embeddings),
      hiddenDim: results.find((r) => r.hiddenDim > 0)?.hiddenDim ?? 0,
    };
  } finally {
    workers.forEach((w) => w.terminate());
  }
}

// Standalone frozen-embedding path (DataPreProcessToolKit's "chemeleon"
// fingerprint option, feeding the classical RF/XGBoost pipeline) - each
// pool worker independently loads a WasmChemeleon from `weightsBytes` (or
// the bundled default) and embeds its own shard.
export function embedChemeleonPooled(
  smiles: string[],
  weightsBytes: Uint8Array | undefined,
  batchSize: number | undefined,
  fallbackWorker: Worker,
  onProgress?: (message: string) => void,
): Promise<PooledEmbedResult> {
  return runPooled(smiles, "embed_chemeleon", { weightsBytes, batchSize }, fallbackWorker, onProgress);
}

// CheMeleon fine-tune's frozen-encoder cache: the one-time embedding pass
// trainRun otherwise computes itself before the actual optimizer loop (see
// chem_gnn.mjs's trainRun) - that loop is inherently sequential (each step
// depends on the last weight update) and can't be pooled this way, but the
// cache computation ahead of it can be. `readout` (mean/sum pooling) must
// match what the real trainer will use, since pooling happens inside this
// embedding, before the readout head, and is otherwise irrelevant here
// (readoutDims/task/lr aren't - see embedFinetuneCache in chem_gnn.mjs).
// Returned in the same order as `smiles`, with `null` for anything RDKit
// couldn't parse - pass straight through to train_run's `cachedEmbeddings`
// param, which re-filters it in lockstep with its own RDKit parse (and
// falls back to computing its own cache if the two disagree on validity).
export function embedFinetuneCachePooled(
  smiles: string[],
  weightsBytes: Uint8Array | undefined,
  readout: "mean" | "sum",
  batchSize: number | undefined,
  fallbackWorker: Worker,
  onProgress?: (message: string) => void,
): Promise<PooledEmbedResult> {
  return runPooled(smiles, "embed_finetune_cache", { weightsBytes, readout, batchSize }, fallbackWorker, onProgress);
}

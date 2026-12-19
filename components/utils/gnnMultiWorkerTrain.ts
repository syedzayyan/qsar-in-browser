// Multi-worker training for the GNN page's actual optimizer loop - unlike
// gnnWorkerPool.ts's embedding pool (embarrassingly parallel, no
// synchronization needed between molecules), a training loop's steps are
// sequential: each batch's update depends on the previous one's weights.
// Naive per-batch parallelism across workers would need a weight-sync
// round trip every batch - exactly what real SharedArrayBuffer/rayon
// threading (`wasm-threads`) does, and that was measured ~20-25% SLOWER
// than single-threaded at realistic dataset sizes here (see
// chem_gnn_rs/README.md's "WASM, multithreaded" section), because
// per-step sync overhead dominates at these problem sizes.
//
// This instead syncs only every `syncEveryEpochs` local epochs ("local
// SGD" / federated averaging): `workerCount` workers each hold an
// independent Trainer, all started from identical initial weights, and
// each trains on its own contiguous shard of the dataset for a few local
// epochs completely independently. Then every worker's checkpoint gets
// averaged (chem_gnn_rs's averageCheckpoints) and the averaged weights are
// broadcast back to every worker before the next round - communication
// happens a handful of times per run instead of every batch.
//
// This is NOT mathematically identical to single-worker SGD over the same
// data (each worker's local steps use shard-local, between-round-stale
// weights, and splitting the dataset shrinks each worker's own batch
// statistics) - it's an approximation traded for wall-clock speed, and
// worth benchmarking against the plain single-worker path per
// dataset/architecture rather than assumed to always win.
import { rdkitRpc, rdkitRequestId } from "./rdkit_rpc";

export type MultiWorkerTrainInit =
  | {
      pretrained: true;
      freezeEncoder: boolean;
      weightsBytes?: Uint8Array;
      readoutDims: number[];
      readout: "mean" | "sum";
      task: "regression" | "classification";
      lr: number;
    }
  | {
      pretrained: false;
      encoder: "gcn" | "mpnn" | "dmpnn";
      hiddenDims: number[];
      readoutDims: number[];
      featureConfig?: any;
      readout: "mean" | "sum";
      task: "regression" | "classification";
      lr: number;
    };

export type MultiWorkerTrainResult = { worker: Worker; numParams: number };

function chunkIndices(n: number, parts: number): number[][] {
  const size = Math.ceil(n / parts);
  const out: number[][] = [];
  for (let i = 0; i < n; i += size) {
    const end = Math.min(i + size, n);
    out.push(Array.from({ length: end - i }, (_, k) => i + k));
  }
  return out.filter((shard) => shard.length > 0);
}

async function call(worker: Worker, message: Record<string, any>, expectFunction: string): Promise<any> {
  const id = rdkitRequestId(expectFunction);
  return rdkitRpc(worker, { ...message, function: expectFunction, id }, expectFunction);
}

// Same as `call`, but transfers (rather than structured-clone-copies) the
// given buffers - worth it here specifically because save_checkpoint's
// output can be tens of MB (a full CheMeleon fine-tune's ~12.9M params) and
// this is a genuine 1:1 send (one designated worker), not a fan-out, so
// there's no cloning cost to avoid on the receiving end either way - just
// the sender's copy.
function callTransfer(
  worker: Worker,
  message: Record<string, any>,
  expectFunction: string,
  transfer: Transferable[],
): Promise<any> {
  return new Promise((resolve, reject) => {
    const id = rdkitRequestId(expectFunction);
    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (data.id !== id) return;
      worker.removeEventListener("message", handler);
      if (data.error) {
        reject(new Error(data.error));
        return;
      }
      resolve(data);
    };
    worker.addEventListener("message", handler);
    worker.postMessage({ ...message, function: expectFunction, id }, transfer);
  });
}

// Runs one worker's local epochs for the current round on its own shard,
// resolving to that shard's per-local-epoch losses (in order) once
// train_done fires. Deliberately not routed through rdkitRpc: train_run
// emits both `train_epoch` function events (collected here, and forwarded
// live via `onLocalEpoch` so the caller can drive a combined-across-workers
// progress/ETA display) and plain `{id, message}` progress pings (still
// ignored - each worker's own message already carries an ETA scoped to
// just that worker's local `roundEpochs`, which isn't meaningful for the
// overall run; the caller computes its own ETA from onLocalEpoch instead).
function runShardRound(
  worker: Worker,
  smiles: string[],
  labels: number[],
  cachedEmbeddings: (number[] | null)[] | undefined,
  roundEpochs: number,
  batchSize: number,
  onLocalEpoch: (localEpoch: number, avgLoss: number) => void,
): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const id = rdkitRequestId("mw_train_run");
    const losses: number[] = [];
    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (data.id !== id) return;
      if (data.error) {
        worker.removeEventListener("message", handler);
        reject(new Error(data.error));
        return;
      }
      if (data.function === "train_epoch") {
        losses.push(data.avgLoss);
        onLocalEpoch(data.epoch, data.avgLoss);
        return;
      }
      if (data.function === "train_done") {
        worker.removeEventListener("message", handler);
        resolve(losses);
      }
    };
    worker.addEventListener("message", handler);
    worker.postMessage({
      function: "train_run",
      id,
      smiles,
      labels,
      epochs: roundEpochs,
      batchSize,
      cachedEmbeddings,
    });
  });
}

// Drives the whole multi-worker run end to end: spins up `workerCount`
// workers, forces identical initial weights, alternates local-epoch rounds
// with checkpoint averaging, and returns the single surviving worker
// (already holding the final averaged weights) for the caller to adopt as
// its persistent training worker - every other worker is terminated before
// this returns.
export async function trainMultiWorker(
  init: MultiWorkerTrainInit,
  allSmiles: string[],
  allLabels: number[],
  cachedEmbeddings: (number[] | null)[] | undefined,
  epochs: number,
  batchSize: number,
  workerCount: number,
  syncEveryEpochs: number,
  onEpoch: (epoch: number, avgLoss: number) => void,
  onRoundProgress: (message: string) => void,
): Promise<MultiWorkerTrainResult> {
  const shards = chunkIndices(allSmiles.length, workerCount);
  const workers = shards.map(() => new Worker("/workers/chem_gnn.mjs", { type: "module" }));

  try {
    // 1. train_init on every worker independently - each worker's own
    // random init (for a from-scratch encoder, or a freshly-initialized
    // readout head even in the pretrained case) differs, so only worker
    // 0's is kept, next.
    const initResults = await Promise.all(workers.map((w) => call(w, init, "train_init")));

    // 2. Force every worker to start from *identical* weights - averaging
    // independently-random-initialized models partway through training
    // would otherwise be meaningless.
    const initCkpt = await call(workers[0], {}, "save_checkpoint");
    await Promise.all(workers.slice(1).map((w) => call(w, { bytes: initCkpt.bytes }, "load_checkpoint")));

    // Overall wall-clock timer for the whole run (all rounds combined) -
    // drives the same "(~Ns left)" ETA style the single-worker path shows,
    // computed from whichever worker's train_epoch ping arrives, rather
    // than any one worker's own (round-scoped, not run-scoped) timer.
    const overallStart = Date.now();

    let epochsDone = 0;
    while (epochsDone < epochs) {
      const roundEpochs = Math.min(syncEveryEpochs, epochs - epochsDone);
      const roundStartEpochsDone = epochsDone;
      onRoundProgress(`Training round: ${epochsDone}/${epochs} epochs done (${workerCount} workers)`);

      const shardLosses = await Promise.all(
        shards.map((idx, w) =>
          runShardRound(
            workers[w],
            idx.map((i) => allSmiles[i]),
            idx.map((i) => allLabels[i]),
            cachedEmbeddings ? idx.map((i) => cachedEmbeddings[i]) : undefined,
            roundEpochs,
            batchSize,
            (localEpoch, avgLoss) => {
              const completed = Math.min(epochs, roundStartEpochsDone + localEpoch);
              const elapsed = (Date.now() - overallStart) / 1000;
              const avgPerEpoch = completed > 0 ? elapsed / completed : 0;
              const remaining = avgPerEpoch * (epochs - completed);
              const eta = remaining > 1 ? ` (~${Math.round(remaining)}s left)` : "";
              onRoundProgress(
                `Training: epoch ${completed}/${epochs}, loss ${avgLoss.toFixed(4)}${eta} (${workerCount} workers)`,
              );
            },
          ),
        ),
      );

      // One combined loss curve: each local epoch's loss averaged across
      // workers, weighted by shard size, rather than picking one worker's
      // curve arbitrarily.
      for (let e = 0; e < roundEpochs; e++) {
        let weightedSum = 0;
        let totalN = 0;
        shards.forEach((idx, w) => {
          const loss = shardLosses[w][e];
          if (loss != null) {
            weightedSum += loss * idx.length;
            totalN += idx.length;
          }
        });
        if (totalN > 0) onEpoch(epochsDone + e + 1, weightedSum / totalN);
      }
      epochsDone += roundEpochs;

      onRoundProgress(`Averaging weights across ${workerCount} workers (${epochsDone}/${epochs} epochs done)...`);
      const checkpoints = await Promise.all(workers.map((w) => call(w, {}, "save_checkpoint")));
      const merged = await callTransfer(
        workers[0],
        { buffers: checkpoints.map((c) => c.bytes) },
        "average_checkpoints",
        checkpoints.map((c) => c.bytes.buffer),
      );
      await Promise.all(workers.map((w) => call(w, { bytes: merged.bytes }, "load_checkpoint")));
    }

    workers.slice(1).forEach((w) => w.terminate());
    return { worker: workers[0], numParams: initResults[0].numParams };
  } catch (e) {
    workers.forEach((w) => w.terminate());
    throw e;
  }
}

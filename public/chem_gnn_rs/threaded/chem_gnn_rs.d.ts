/* tslint:disable */
/* eslint-disable */

/**
 * A frozen, pretrained CheMeleon D-MPNN encoder (see [`crate::chemeleon`]):
 * no training, just `embed()` -- a molecule's fixed-size (2048-dim)
 * pretrained representation.
 *
 * ```js
 * const bytes = new Uint8Array(await (await fetch(weightsUrl)).arrayBuffer());
 * const chemeleon = new WasmChemeleon(bytes);
 * const mol = RDKitModule.get_mol(smiles);
 * const embedding = chemeleon.embed(mol.get_atoms_info(), mol.get_bonds_info()); // Float64Array, length 2048
 * ```
 */
export class WasmChemeleon {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Same as [`Self::embed`], but for a whole batch of molecules at
     * once. Each molecule's embedding is independent (a frozen encoder,
     * no shared mutable state between calls), so with the `parallel`
     * feature this runs across a rayon thread pool instead of one
     * molecule at a time - the fast path for embedding a whole dataset,
     * which is what made this the slow step before (called once per
     * molecule from JS with no batching or parallelism at all). Returns a
     * flat, row-major array: `atoms_json.len()` rows of `hiddenDim()`
     * floats each.
     */
    embedBatch(atoms_json: string[], bonds_json: string[]): Float64Array;
    /**
     * The molecule's pretrained embedding (mean-pooled over atoms), as a
     * plain array of `hiddenDim()` floats.
     */
    embed(atoms_json: string, bonds_json: string): Float64Array;
    hiddenDim(): number;
    /**
     * `weights` is the safetensors-converted checkpoint (see
     * `examples/inspect_pt.rs --to-safetensors` and the `chemeleon-demo`
     * HTML page for where it comes from), as raw bytes.
     */
    constructor(weights: Uint8Array);
}

/**
 * A graph encoder (GCN, MPNN, or D-MPNN -- pick with `encoder`) plus a
 * readout head (pooling + small FFN -- pick pooling with `readout`),
 * trained one molecule at a time.
 */
export class WasmTrainer {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Same as [`Self::embed_for_cache`], but for a whole batch at once -
     * with the `parallel` feature, runs across a rayon thread pool the
     * same way [`Self::train_batch`](crate::Trainer::train_batch) does.
     * This is the fast path for the frozen-encoder embedding cache
     * computed once before training (see `trainRun` in this repo's
     * `chem_gnn.mjs`) -- called one molecule at a time, that cache
     * computation was the dominant, unparallelized cost whenever
     * `freezeEncoder` is on. Returns a flat, row-major array:
     * `atoms_json.len()` rows of `hiddenDim()` floats each.
     */
    embedBatchForCache(atoms_json: string[], bonds_json: string[]): Float64Array;
    /**
     * The trainer's own pooled embedding for one molecule -- the same
     * computation `trainStep`/`trainBatch`/`predict` do internally before
     * their readout head, exposed so callers can cache it once for a
     * *frozen* encoder (see [`Self::from_pretrained`]'s `freezeEncoder`)
     * and retrain only the head against the cache via
     * [`Self::trainBatchFromEmbeddings`](Self::train_batch_from_embeddings)
     * instead of rerunning the graph convolution every epoch. Meaningless
     * to cache if the encoder isn't frozen, since its weights -- and so
     * its embeddings -- change every step.
     */
    embedForCache(atoms_json: string, bonds_json: string): Float64Array;
    /**
     * Serializes this trainer's currently-trainable weights (the readout
     * head; also the encoder itself when it wasn't frozen) to a
     * safetensors byte buffer -- offer this to the browser as a
     * downloadable checkpoint file, then restore it later with
     * [`Self::loadCheckpoint`](Self::load_checkpoint) on a
     * freshly-constructed trainer built with the *same* architecture
     * (encoder kind, `hiddenDim`, `depth`, pooling, task, and the same
     * pretrained/`freezeEncoder` choice).
     */
    exportCheckpoint(): Uint8Array;
    /**
     * Loads CheMeleon's real pretrained D-MPNN encoder from safetensors
     * bytes (or a compatible checkpoint of your own -- same
     * `W_i.weight`/`W_h.weight`/`W_o.weight`/`W_o.bias` tensor names) and
     * returns a `WasmTrainer` around it, ready for `trainStep`/`predict`
     * exactly like [`new`](Self::new). `freezeEncoder`: `true` trains only
     * a fresh readout head on top of the frozen encoder; `false`
     * fine-tunes the encoder's weights too.
     */
    static fromPretrained(weights: Uint8Array, readout: string, task: string, lr: number, freeze_encoder: boolean): WasmTrainer;
    hiddenDim(): number;
    /**
     * Loads a checkpoint produced by
     * [`Self::exportCheckpoint`](Self::export_checkpoint). The trainer
     * must already be constructed with the same architecture it was saved
     * from; a shape or name mismatch fails with a clear error rather than
     * silently loading garbage.
     */
    loadCheckpoint(bytes: Uint8Array): void;
    /**
     * `encoder`: `"gcn"` | `"mpnn"` | `"dmpnn"`.
     * `readout`: the last layer's pooling -- `"mean"` | `"sum"` -- applied
     * before a small FFN head.
     * `task`: `"regression"` | `"classification"`.
     */
    constructor(encoder: string, hidden_dim: number, depth: number, readout: string, task: string, lr: number);
    numParams(): number;
    /**
     * Number of molecules seen so far via [`train_step`](Self::train_step).
     */
    numSeen(): number;
    /**
     * Same as [`Self::predict`], but from a cached
     * [`Self::embed_for_cache`] embedding instead of a raw molecule.
     */
    predictFromEmbedding(flat_embedding: Float64Array): number;
    /**
     * Predicts on one molecule: a probability in `[0, 1]` for
     * classification, a raw value for regression.
     */
    predict(atoms_json: string, bonds_json: string): number;
    /**
     * Same as [`Self::train_batch`], but starting from embeddings
     * previously returned by [`Self::embed_for_cache`] (flattened
     * row-major: `labels.len()` rows of `hiddenDim()` floats each) instead
     * of raw molecules -- skips the graph convolution entirely.
     */
    trainBatchFromEmbeddings(flat_embeddings: Float64Array, labels: Float64Array): number;
    /**
     * Runs one forward + backward pass over a batch of labeled molecules,
     * with a single optimizer step over their combined mean loss -- see
     * [`Trainer::train_batch`](crate::Trainer::train_batch). `smiles`,
     * `atoms_json`, `bonds_json`, and `labels` must all have the same
     * length; `atoms_json[i]`/`bonds_json[i]` are `mol.get_atoms_info()` /
     * `mol.get_bonds_info()` for `smiles[i]`. Returns the batch's mean
     * loss.
     */
    trainBatch(smiles: string[], atoms_json: string[], bonds_json: string[], labels: Float64Array): number;
    /**
     * Runs one forward + backward pass on a single labeled molecule.
     * `atoms_json`/`bonds_json` are `mol.get_atoms_info()` /
     * `mol.get_bonds_info()` from the sibling RDKit_minimal.wasm build.
     * `label` is `0.0`/`1.0` for classification, or the target value for
     * regression. Returns the loss for this molecule.
     */
    trainStep(smiles: string, atoms_json: string, bonds_json: string, label: number): number;
}

export function initThreadPool(num_threads: number): Promise<any>;

export class wbg_rayon_PoolBuilder {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    build(): void;
    numThreads(): number;
    receiver(): number;
}

export function wbg_rayon_start_worker(receiver: number): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly __wbg_wasmchemeleon_free: (a: number, b: number) => void;
    readonly __wbg_wasmtrainer_free: (a: number, b: number) => void;
    readonly __wbg_wbg_rayon_poolbuilder_free: (a: number, b: number) => void;
    readonly initThreadPool: (a: number) => any;
    readonly wasmchemeleon_embed: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasmchemeleon_embedBatch: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasmchemeleon_hiddenDim: (a: number) => number;
    readonly wasmchemeleon_new: (a: number, b: number) => [number, number, number];
    readonly wasmtrainer_embedBatchForCache: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasmtrainer_embedForCache: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasmtrainer_exportCheckpoint: (a: number) => [number, number, number, number];
    readonly wasmtrainer_fromPretrained: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number];
    readonly wasmtrainer_hiddenDim: (a: number) => number;
    readonly wasmtrainer_loadCheckpoint: (a: number, b: number, c: number) => [number, number];
    readonly wasmtrainer_new: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number];
    readonly wasmtrainer_numParams: (a: number) => number;
    readonly wasmtrainer_numSeen: (a: number) => number;
    readonly wasmtrainer_predict: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly wasmtrainer_predictFromEmbedding: (a: number, b: number, c: number) => [number, number, number];
    readonly wasmtrainer_trainBatch: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number];
    readonly wasmtrainer_trainBatchFromEmbeddings: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly wasmtrainer_trainStep: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number];
    readonly wbg_rayon_poolbuilder_build: (a: number) => void;
    readonly wbg_rayon_poolbuilder_numThreads: (a: number) => number;
    readonly wbg_rayon_poolbuilder_receiver: (a: number) => number;
    readonly wbg_rayon_start_worker: (a: number) => void;
    readonly memory: WebAssembly.Memory;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_thread_destroy: (a?: number, b?: number, c?: number) => void;
    readonly __wbindgen_start: (a: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput, memory?: WebAssembly.Memory, thread_stack_size?: number }} module - Passing `SyncInitInput` directly is deprecated.
 * @param {WebAssembly.Memory} memory - Deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput, memory?: WebAssembly.Memory, thread_stack_size?: number } | SyncInitInput, memory?: WebAssembly.Memory): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput>, memory?: WebAssembly.Memory, thread_stack_size?: number }} module_or_path - Passing `InitInput` directly is deprecated.
 * @param {WebAssembly.Memory} memory - Deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput>, memory?: WebAssembly.Memory, thread_stack_size?: number } | InitInput | Promise<InitInput>, memory?: WebAssembly.Memory): Promise<InitOutput>;

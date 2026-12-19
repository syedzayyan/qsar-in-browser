/* @ts-self-types="./chem_gnn_rs.d.ts" */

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
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        WasmChemeleonFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_wasmchemeleon_free(ptr, 0);
    }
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
     * @param {string[]} atoms_json
     * @param {string[]} bonds_json
     * @returns {Float64Array}
     */
    embedBatch(atoms_json, bonds_json) {
        const ptr0 = passArrayJsValueToWasm0(atoms_json, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayJsValueToWasm0(bonds_json, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.wasmchemeleon_embedBatch(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v3 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v3;
    }
    /**
     * The molecule's pretrained embedding (mean-pooled over atoms), as a
     * plain array of `hiddenDim()` floats.
     * @param {string} atoms_json
     * @param {string} bonds_json
     * @returns {Float64Array}
     */
    embed(atoms_json, bonds_json) {
        const ptr0 = passStringToWasm0(atoms_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(bonds_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.wasmchemeleon_embed(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v3 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v3;
    }
    /**
     * @returns {number}
     */
    hiddenDim() {
        const ret = wasm.wasmchemeleon_hiddenDim(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * `weights` is the safetensors-converted checkpoint (see
     * `examples/inspect_pt.rs --to-safetensors` and the `chemeleon-demo`
     * HTML page for where it comes from), as raw bytes.
     * @param {Uint8Array} weights
     */
    constructor(weights) {
        const ptr0 = passArray8ToWasm0(weights, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmchemeleon_new(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        WasmChemeleonFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
}
if (Symbol.dispose) WasmChemeleon.prototype[Symbol.dispose] = WasmChemeleon.prototype.free;

/**
 * A graph encoder (GCN, MPNN, or D-MPNN -- pick with `encoder`) plus a
 * readout head (pooling + small FFN -- pick pooling with `readout`),
 * trained one molecule at a time.
 */
export class WasmTrainer {
    static __wrap(ptr) {
        const obj = Object.create(WasmTrainer.prototype);
        obj.__wbg_ptr = ptr;
        WasmTrainerFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        WasmTrainerFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_wasmtrainer_free(ptr, 0);
    }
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
     * @param {string[]} atoms_json
     * @param {string[]} bonds_json
     * @returns {Float64Array}
     */
    embedBatchForCache(atoms_json, bonds_json) {
        const ptr0 = passArrayJsValueToWasm0(atoms_json, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayJsValueToWasm0(bonds_json, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_embedBatchForCache(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v3 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v3;
    }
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
     * @param {string} atoms_json
     * @param {string} bonds_json
     * @returns {Float64Array}
     */
    embedForCache(atoms_json, bonds_json) {
        const ptr0 = passStringToWasm0(atoms_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(bonds_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_embedForCache(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v3 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v3;
    }
    /**
     * Serializes this trainer's currently-trainable weights (the readout
     * head; also the encoder itself when it wasn't frozen) to a
     * safetensors byte buffer -- offer this to the browser as a
     * downloadable checkpoint file, then restore it later with
     * [`Self::loadCheckpoint`](Self::load_checkpoint) on a
     * freshly-constructed trainer built with the *same* architecture
     * (encoder kind, `hiddenDim`, `depth`, pooling, task, and the same
     * pretrained/`freezeEncoder` choice).
     * @returns {Uint8Array}
     */
    exportCheckpoint() {
        const ret = wasm.wasmtrainer_exportCheckpoint(this.__wbg_ptr);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Loads CheMeleon's real pretrained D-MPNN encoder from safetensors
     * bytes (or a compatible checkpoint of your own -- same
     * `W_i.weight`/`W_h.weight`/`W_o.weight`/`W_o.bias` tensor names) and
     * returns a `WasmTrainer` around it, ready for `trainStep`/`predict`
     * exactly like [`new`](Self::new). `freezeEncoder`: `true` trains only
     * a fresh readout head on top of the frozen encoder; `false`
     * fine-tunes the encoder's weights too.
     * @param {Uint8Array} weights
     * @param {Uint32Array} readout_dims
     * @param {string} readout
     * @param {string} task
     * @param {number} lr
     * @param {boolean} freeze_encoder
     * @returns {WasmTrainer}
     */
    static fromPretrained(weights, readout_dims, readout, task, lr, freeze_encoder) {
        const ptr0 = passArray8ToWasm0(weights, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArray32ToWasm0(readout_dims, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(readout, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ptr3 = passStringToWasm0(task, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len3 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_fromPretrained(ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, lr, freeze_encoder);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return WasmTrainer.__wrap(ret[0]);
    }
    /**
     * @returns {number}
     */
    hiddenDim() {
        const ret = wasm.wasmtrainer_hiddenDim(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Loads a checkpoint produced by
     * [`Self::exportCheckpoint`](Self::export_checkpoint). The trainer
     * must already be constructed with the same architecture it was saved
     * from; a shape or name mismatch fails with a clear error rather than
     * silently loading garbage.
     * @param {Uint8Array} bytes
     */
    loadCheckpoint(bytes) {
        const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_loadCheckpoint(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * `encoder`: `"gcn"` | `"mpnn"` | `"dmpnn"`.
     * `hiddenDims`: one width per graph-conv layer (the GNN page's layer
     * editor) - `[64, 64, 64]` is the old "hidden_dim=64, depth=3".
     * `readoutDims`: one width per FFN hidden layer before the final
     * (always-present, not configurable) width-1 output layer - `[64]`
     * reproduces the historical fixed 2-layer head.
     * `readout`: pooling -- `"mean"` | `"sum"`.
     * `task`: `"regression"` | `"classification"`.
     * `featureConfig`: which atom/bond feature groups to compute (see
     * [`FeatureConfig`]) - `undefined`/omitted means every group on.
     * @param {string} encoder
     * @param {Uint32Array} hidden_dims
     * @param {Uint32Array} readout_dims
     * @param {string} readout
     * @param {string} task
     * @param {number} lr
     * @param {any} feature_config
     */
    constructor(encoder, hidden_dims, readout_dims, readout, task, lr, feature_config) {
        const ptr0 = passStringToWasm0(encoder, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArray32ToWasm0(hidden_dims, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passArray32ToWasm0(readout_dims, wasm.__wbindgen_malloc);
        const len2 = WASM_VECTOR_LEN;
        const ptr3 = passStringToWasm0(readout, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len3 = WASM_VECTOR_LEN;
        const ptr4 = passStringToWasm0(task, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len4 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_new(ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4, lr, feature_config);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        WasmTrainerFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @returns {number}
     */
    numParams() {
        const ret = wasm.wasmtrainer_numParams(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Number of molecules seen so far via [`train_step`](Self::train_step).
     * @returns {number}
     */
    numSeen() {
        const ret = wasm.wasmtrainer_numSeen(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Same as [`Self::predict`], but from a cached
     * [`Self::embed_for_cache`] embedding instead of a raw molecule.
     * @param {Float64Array} flat_embedding
     * @returns {number}
     */
    predictFromEmbedding(flat_embedding) {
        const ptr0 = passArrayF64ToWasm0(flat_embedding, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_predictFromEmbedding(this.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0];
    }
    /**
     * Predicts on one molecule: a probability in `[0, 1]` for
     * classification, a raw value for regression.
     * @param {string} atoms_json
     * @param {string} bonds_json
     * @returns {number}
     */
    predict(atoms_json, bonds_json) {
        const ptr0 = passStringToWasm0(atoms_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(bonds_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_predict(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0];
    }
    /**
     * Same as [`Self::train_batch`], but starting from embeddings
     * previously returned by [`Self::embed_for_cache`] (flattened
     * row-major: `labels.len()` rows of `hiddenDim()` floats each) instead
     * of raw molecules -- skips the graph convolution entirely.
     * @param {Float64Array} flat_embeddings
     * @param {Float64Array} labels
     * @returns {number}
     */
    trainBatchFromEmbeddings(flat_embeddings, labels) {
        const ptr0 = passArrayF64ToWasm0(flat_embeddings, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayF64ToWasm0(labels, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_trainBatchFromEmbeddings(this.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0];
    }
    /**
     * Runs one forward + backward pass over a batch of labeled molecules,
     * with a single optimizer step over their combined mean loss -- see
     * [`Trainer::train_batch`](crate::Trainer::train_batch). `smiles`,
     * `atoms_json`, `bonds_json`, and `labels` must all have the same
     * length; `atoms_json[i]`/`bonds_json[i]` are `mol.get_atoms_info()` /
     * `mol.get_bonds_info()` for `smiles[i]`. Returns the batch's mean
     * loss.
     * @param {string[]} smiles
     * @param {string[]} atoms_json
     * @param {string[]} bonds_json
     * @param {Float64Array} labels
     * @returns {number}
     */
    trainBatch(smiles, atoms_json, bonds_json, labels) {
        const ptr0 = passArrayJsValueToWasm0(smiles, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayJsValueToWasm0(atoms_json, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passArrayJsValueToWasm0(bonds_json, wasm.__wbindgen_malloc);
        const len2 = WASM_VECTOR_LEN;
        const ptr3 = passArrayF64ToWasm0(labels, wasm.__wbindgen_malloc);
        const len3 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_trainBatch(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0];
    }
    /**
     * Runs one forward + backward pass on a single labeled molecule.
     * `atoms_json`/`bonds_json` are `mol.get_atoms_info()` /
     * `mol.get_bonds_info()` from the sibling RDKit_minimal.wasm build.
     * `label` is `0.0`/`1.0` for classification, or the target value for
     * regression. Returns the loss for this molecule.
     * @param {string} smiles
     * @param {string} atoms_json
     * @param {string} bonds_json
     * @param {number} label
     * @returns {number}
     */
    trainStep(smiles, atoms_json, bonds_json, label) {
        const ptr0 = passStringToWasm0(smiles, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(atoms_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(bonds_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.wasmtrainer_trainStep(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2, label);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0];
    }
}
if (Symbol.dispose) WasmTrainer.prototype[Symbol.dispose] = WasmTrainer.prototype.free;

/**
 * Elementwise-averages several checkpoints (each a `Uint8Array` produced
 * by [`WasmTrainer::exportCheckpoint`]) into one - see
 * [`crate::average_checkpoints`] for why (the synchronization step of a
 * multi-worker "local SGD" training scheme; `gnnMultiWorkerTrain.ts` on
 * the JS side drives it). Takes a plain JS array of `Uint8Array` rather
 * than `Vec<Vec<u8>>` so each buffer is a zero-copy typed-array view
 * instead of round-tripping through a JS number array.
 * @param {Array<any>} buffers
 * @returns {Uint8Array}
 */
export function averageCheckpoints(buffers) {
    const ret = wasm.averageCheckpoints(buffers);
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg_Error_67e7344beaa85059: function(arg0, arg1) {
            const ret = Error(getStringFromWasm0(arg0, arg1));
            return ret;
        },
        __wbg_String_8564e559799eccda: function(arg0, arg1) {
            const ret = String(arg1);
            const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
        },
        __wbg___wbindgen_boolean_get_7a12af2b3f899c5a: function(arg0) {
            const v = arg0;
            const ret = typeof(v) === 'boolean' ? v : undefined;
            return isLikeNone(ret) ? 0xFFFFFF : ret ? 1 : 0;
        },
        __wbg___wbindgen_debug_string_0e68cf47c9cbd9b0: function(arg0, arg1) {
            const ret = debugString(arg1);
            const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
        },
        __wbg___wbindgen_in_50072d4d6e45c193: function(arg0, arg1) {
            const ret = arg0 in arg1;
            return ret;
        },
        __wbg___wbindgen_is_null_5160b3e381865372: function(arg0) {
            const ret = arg0 === null;
            return ret;
        },
        __wbg___wbindgen_is_object_edb6b15aa3afe12e: function(arg0) {
            const val = arg0;
            const ret = typeof(val) === 'object' && val !== null;
            return ret;
        },
        __wbg___wbindgen_is_undefined_8c687d0b90d5b524: function(arg0) {
            const ret = arg0 === undefined;
            return ret;
        },
        __wbg___wbindgen_jsval_loose_eq_3c30021c243b64cd: function(arg0, arg1) {
            const ret = arg0 == arg1;
            return ret;
        },
        __wbg___wbindgen_number_get_1dc732b810cb937c: function(arg0, arg1) {
            const obj = arg1;
            const ret = typeof(obj) === 'number' ? obj : undefined;
            getDataViewMemory0().setFloat64(arg0 + 8 * 1, isLikeNone(ret) ? 0 : ret, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, !isLikeNone(ret), true);
        },
        __wbg___wbindgen_string_get_92ab86bb19cbc12f: function(arg0, arg1) {
            const obj = arg1;
            const ret = typeof(obj) === 'string' ? obj : undefined;
            var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            var len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
        },
        __wbg___wbindgen_throw_5d9e815e6fdf150f: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbg_error_757e9472f8410341: function(arg0, arg1) {
            let deferred0_0;
            let deferred0_1;
            try {
                deferred0_0 = arg0;
                deferred0_1 = arg1;
                console.error(getStringFromWasm0(arg0, arg1));
            } finally {
                wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
            }
        },
        __wbg_getRandomValues_a608c4436c19407a: function() { return handleError(function (arg0, arg1) {
            globalThis.crypto.getRandomValues(getArrayU8FromWasm0(arg0, arg1));
        }, arguments); },
        __wbg_get_unchecked_363572bdd397d473: function(arg0, arg1) {
            const ret = arg0[arg1 >>> 0];
            return ret;
        },
        __wbg_get_with_ref_key_6412cf3094599694: function(arg0, arg1) {
            const ret = arg0[arg1];
            return ret;
        },
        __wbg_instanceof_ArrayBuffer_d4ff01f8247925ae: function(arg0) {
            let result;
            try {
                result = arg0 instanceof ArrayBuffer;
            } catch (_) {
                result = false;
            }
            const ret = result;
            return ret;
        },
        __wbg_instanceof_Uint8Array_598adc0fef426aa8: function(arg0) {
            let result;
            try {
                result = arg0 instanceof Uint8Array;
            } catch (_) {
                result = false;
            }
            const ret = result;
            return ret;
        },
        __wbg_length_31bdaf014f5fbde2: function(arg0) {
            const ret = arg0.length;
            return ret;
        },
        __wbg_length_4e1adc0d42e23620: function(arg0) {
            const ret = arg0.length;
            return ret;
        },
        __wbg_new_1da3429bc3c4541c: function(arg0) {
            const ret = new Uint8Array(arg0);
            return ret;
        },
        __wbg_new_227d7c05414eb861: function() {
            const ret = new Error();
            return ret;
        },
        __wbg_prototypesetcall_ae9f5e7459250748: function(arg0, arg1, arg2) {
            Uint8Array.prototype.set.call(getArrayU8FromWasm0(arg0, arg1), arg2);
        },
        __wbg_stack_3b0d974bbf31e44f: function(arg0, arg1) {
            const ret = arg1.stack;
            const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
        },
        __wbindgen_generic_0000000000000001: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset + 0, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
        },
    };
    return {
        __proto__: null,
        "./chem_gnn_rs_bg.js": import0,
    };
}

const WasmChemeleonFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_wasmchemeleon_free(ptr, 1));
const WasmTrainerFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_wasmtrainer_free(ptr, 1));

function addToExternrefTable0(obj) {
    const idx = wasm.__externref_table_alloc();
    wasm.__wbindgen_externrefs.set(idx, obj);
    return idx;
}

function debugString(val) {
    // primitive types
    const type = typeof val;
    if (type == 'number' || type == 'boolean' || val == null) {
        return  `${val}`;
    }
    if (type == 'string') {
        return `"${val}"`;
    }
    if (type == 'symbol') {
        const description = val.description;
        if (description == null) {
            return 'Symbol';
        } else {
            return `Symbol(${description})`;
        }
    }
    if (type == 'function') {
        const name = val.name;
        if (typeof name == 'string' && name.length > 0) {
            return `Function(${name})`;
        } else {
            return 'Function';
        }
    }
    // objects
    if (Array.isArray(val)) {
        const length = val.length;
        let debug = '[';
        if (length > 0) {
            debug += debugString(val[0]);
        }
        for(let i = 1; i < length; i++) {
            debug += ', ' + debugString(val[i]);
        }
        debug += ']';
        return debug;
    }
    // Test for built-in
    const builtInMatches = /\[object ([^\]]+)\]/.exec(toString.call(val));
    let className;
    if (builtInMatches && builtInMatches.length > 1) {
        className = builtInMatches[1];
    } else {
        // Failed to match the standard '[object ClassName]'
        return toString.call(val);
    }
    if (className == 'Object') {
        // we're a user defined class or Object
        // JSON.stringify avoids problems with cycles, and is generally much
        // easier than looping through ownProperties of `val`.
        try {
            return 'Object(' + JSON.stringify(val) + ')';
        } catch (_) {
            return 'Object';
        }
    }
    // errors
    if (val instanceof Error) {
        return `${val.name}: ${val.message}\n${val.stack}`;
    }
    // TODO we could test for more things here, like `Set`s and `Map`s.
    return className;
}

function getArrayF64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    return decodeText(ptr >>> 0, len);
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function handleError(f, args) {
    try {
        return f.apply(this, args);
    } catch (e) {
        const idx = addToExternrefTable0(e);
        wasm.__wbindgen_exn_store(idx);
    }
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

function passArray32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getUint32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayF64ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 8, 8) >>> 0;
    getFloat64ArrayMemory0().set(arg, ptr / 8);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayJsValueToWasm0(array, malloc) {
    const ptr = malloc(array.length * 4, 4) >>> 0;
    for (let i = 0; i < array.length; i++) {
        const add = addToExternrefTable0(array[i]);
        getDataViewMemory0().setUint32(ptr + 4 * i, add, true);
    }
    WASM_VECTOR_LEN = array.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
    numBytesDecoded += len;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
        cachedTextDecoder.decode();
        numBytesDecoded = len;
    }
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat64ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('chem_gnn_rs_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };

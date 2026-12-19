// Entry point for the RDKit worker: loads the handler modules and routes each
// incoming message to one of them.
//
// This used to be a single ~1000-line file. The handlers are split into
// rdkit/*.js by concern instead, loaded here with importScripts - this stays a
// *classic* worker (see `new Worker("/workers/rdkit.mjs")` in
// app/tools/layout.tsx) because loadRDKit itself needs importScripts to pull
// in RDKit's own emscripten glue, which a module worker can't do. importScripts
// shares one global scope, so each module's top-level declarations are visible
// to the others exactly as they were when this was one file - core.js first,
// since everything else calls notify/loadRDKit/safeDelete from it.
console.log('Data Processing Worker Activated');

self.importScripts(
  '/workers/rdkit/core.js',
  '/workers/rdkit/stats.js',
  '/workers/rdkit/cleaning.js',
  '/workers/rdkit/fingerprints.js',
  '/workers/rdkit/render.js',
  '/workers/rdkit/search.js',
  '/workers/rdkit/mma.js',
  '/workers/rdkit/tanimoto.js',
  '/workers/rdkit/scaffold-network.js',
  '/workers/rdkit/mutate.js',
  '/workers/rdkit/descriptors.js',
);

self.onmessage = async (event) => {
  const { function: funcName, id, ...params } = event.data;

  try {
    switch (funcName) {
      case 'fingerprint':
        await processFingerprintData(params, id);
        break;
      case 'only_fingerprint':
        await makeFingerprints(params, id);
        break;
      case 'mma':
        scaffoldArrayGetter(params.mol_data, params.activity_columns, id);
        break;
      case 'tanimoto':
        await tanimoto_gen(params, id);
        break;
      case 'substructure_search':
        await substructure_search(params, id);
        break;
      case 'scaffold_network':
        await scaffold_network(params, id);
        break;
      case 'physchem_descriptors':
        await calcPhysChemDescriptors(params, id);
        break;
      case 'mutate_batch':
        await mutateBatchHandler(params, id);
        break;
      case 'render_svgs':
        await renderSvgsHandler(params, id);
        break;
      default:
        throw new Error(`Unknown function: ${funcName}`);
    }
  } catch (error) {
    notify({ id, error: error.message });
  }
};

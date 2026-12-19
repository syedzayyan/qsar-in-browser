// Shared worker plumbing: the RDKit WASM loader, the postMessage
// helper every handler reports through, and the small value helpers used
// across more than one handler module. Loaded first by rdkit.mjs, so
// everything declared here is in scope for the other rdkit/*.js files.

const rdkitWasmUrl = new URL('/rdkit/RDKit_minimal.wasm', self.location.origin).href;

function bitStringToBitVector(bitString) {
  return bitString.split('').map(bit => parseFloat(bit));
}

function isEmpty(value) {
  if (value == null) return true;
  if (typeof value === 'string' || Array.isArray(value)) {
    return value.length === 0;
  }
  if (value instanceof Map || value instanceof Set) {
    return value.size === 0;
  }
  if (typeof value === 'object') {
    return Object.keys(value).length === 0;
  }
  return false;
}

function safeDelete(...objs) {
  for (const obj of objs) {
    try {
      obj?.delete();
    } catch (_) {
      // swallow - object may already be freed
    }
  }
}

function notify(message) {
  self.postMessage(message);
}

async function loadRDKit() {
  self.importScripts('/rdkit/RDKit_minimal.js');
  const RDKitInstance = await initRDKitModule({
    locateFile: (filename) => rdkitWasmUrl
  });
  notify({ message: RDKitInstance.version() + ' Loaded' });
  return RDKitInstance;
}

// Shared by the scaffold-network chunking and the GA mutation handler.
function molListFromSmiArray(smiArray, rdkit) {
  const molList = new rdkit.MolList();
  smiArray.forEach((smiName) => {
    const [smi, name] = smiName.split(" ");
    let mol;
    try {
      mol = rdkit.get_mol(smi);
      molList.append(mol);
    } finally {
      mol?.delete();
    }
  });
  return molList;
}

// ============================
// Tanimoto similarity against an anchor molecule
// ============================

async function tanimoto_gen(params, requestId) {
  self.importScripts('https://unpkg.com/mathjs@15.1.0/lib/browser/math.js');
  const RDKitInstance = await loadRDKit();

  let mol;
  try {
    mol = RDKitInstance.get_mol(params.anchorMol);
  } catch (e) {
    notify({ id: requestId, function: 'tanimoto', error: e.message });
    return;
  }

  let molFP;
  const fp_dets = params.fp_dets;
  if (fp_dets.type === "maccs") {
    molFP = mol.get_maccs_fp();
  } else if (fp_dets.type === "morgan") {
    molFP = mol.get_morgan_fp(JSON.stringify({ radius: fp_dets.path, nBits: fp_dets.nBits }));
  } else if (fp_dets.type === "rdkit_fp") {
    molFP = mol.get_rdkit_fp(JSON.stringify({ minPath: fp_dets.path, nBits: fp_dets.nBits }));
  } else {
    notify({ id: requestId, function: 'tanimoto', error: 'Invalid fingerprint type' });
    return;
  }

  mol.delete();
  const mol_fp_bit = bitStringToBitVector(molFP);
  const mol_data = params.mol_data;

  for (let i = 0; i < mol_data.length; i++) {
    const tanimoto_sim = TanimotoSimilarity(mol_fp_bit, mol_data[i].fingerprint);
    mol_data[i][`${params.anchorMol}_tanimoto`] = tanimoto_sim;
    notify({ message: `Progress: ${Math.round((i / mol_data.length) * 100)}%`, id: requestId });
  }

  notify({ id: requestId, function: 'tanimoto', data: mol_data });
}

function TanimotoSimilarity(v1, v2) {
  const numer = math.dot(v1, v2);
  if (numer === 0.0) return 0.0;

  const denom = math.number(math.square(math.norm(v1, 2))) +
    math.number(math.square(math.norm(v2, 2))) - numer;
  return denom === 0.0 ? 0.0 : numer / denom;
}

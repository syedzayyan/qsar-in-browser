// ============================
// Physicochemical descriptors (MW, cLogP, TPSA, Ro5 violations, ...)
// ============================

async function calcPhysChemDescriptors(params, requestId) {
  const RDKitInstance = await loadRDKit();
  const ligand = params.ligand;
  const results = [];

  for (let i = 0; i < ligand.length; i++) {
    const lig = ligand[i];
    try {
      const mol = RDKitInstance.get_mol(lig.canonical_smiles);
      const raw = JSON.parse(mol.get_descriptors());
      mol.delete();
      const mw = raw.amw ?? null;
      const logP = raw.CrippenClogP ?? null;
      const hba = raw.lipinskiHBA ?? null;
      const hbd = raw.lipinskiHBD ?? null;
      // Lipinski's "Rule of Five" - a rough, decades-old heuristic for
      // oral drug-likeness, not a hard cutoff: each of these crossed counts
      // as one violation. 0-1 is typically considered fine; more than a
      // couple is worth a second look, not an automatic rejection.
      const ro5Violations = [mw != null && mw > 500, logP != null && logP > 5, hbd != null && hbd > 5, hba != null && hba > 10].filter(Boolean).length;
      results.push({
        id: lig.id,
        MW: mw != null ? parseFloat(mw.toFixed(2)) : null,
        LogP: logP != null ? parseFloat(logP.toFixed(2)) : null,
        HBA: hba,
        HBD: hbd,
        TPSA: raw.tpsa != null ? parseFloat(raw.tpsa.toFixed(1)) : null,
        RotBonds: raw.NumRotatableBonds ?? null,
        Rings: raw.NumRings ?? null,
        AromaticRings: raw.NumAromaticRings ?? null,
        HeavyAtoms: raw.NumHeavyAtoms ?? null,
        Fsp3: raw.FractionCSP3 != null ? parseFloat(raw.FractionCSP3.toFixed(3)) : null,
        Ro5Violations: ro5Violations,
      });
    } catch (e) {
      results.push({ id: lig.id });
    }
  }

  notify({ id: requestId, function: 'physchem_descriptors', results });
}

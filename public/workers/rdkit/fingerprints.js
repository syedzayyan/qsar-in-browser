function generateFingerprints(ligandData, settings, RDKitInstance, requestId) {
  const fpTypeMap = {
    'maccs': 'MACCS',
    'morgan': 'Morgan',
    'rdkit_fp': 'RDK'
  };

  // 'chemeleon' isn't computed here - it's a pretrained embedding from the
  // chem_gnn_rs WASM module (see components/dataloader/DataPreProcessToolKit.tsx),
  // already attached to each row's `.fingerprint` by the caller before this
  // runs. Rows where that embedding failed (invalid SMILES) have no
  // `.fingerprint` and are dropped, same as any other row this function
  // can't produce a fingerprint for.
  if (settings.fingerprint === 'chemeleon') {
    const withEmbedding = ligandData.filter((x) => Array.isArray(x.fingerprint));
    notify({ id: requestId, message: `Progress: 100%` });
    return withEmbedding;
  }

  const fpType = fpTypeMap[settings.fingerprint];
  const path = settings.radius;
  const nBits = settings.nBits;
  const ligand_data_len = ligandData.length;
  const new_clean_ligand_data = [];

  ligandData.forEach((x, idx) => {
    let mol;
    try {
      mol = RDKitInstance.get_mol(x.canonical_smiles);

      if (fpType === 'MACCS') {
        x['fingerprint'] = bitStringToBitVector(mol.get_maccs_fp());
      } else if (fpType === 'Morgan') {
        x['fingerprint'] = bitStringToBitVector(
          mol.get_morgan_fp(JSON.stringify({ radius: path, nBits: nBits }))
        );
      } else if (fpType === 'RDK') {
        x['fingerprint'] = bitStringToBitVector(
          mol.get_rdkit_fp(JSON.stringify({ minPath: path, nBits: nBits }))
        );
      } else {
        throw new Error('Invalid fingerprint type');
      }

      mol.delete();
      new_clean_ligand_data.push(x);
      notify({ id: requestId, message: `Progress: ${Math.round((idx / ligand_data_len) * 100)}%` });
    } catch (e) {
      console.error(e);
    }
  });

  return new_clean_ligand_data;
}

async function makeFingerprints(params, requestId) {
  const RDKitInstance = await loadRDKit();
  const settings = params.formStuff ?? {
    fingerprint: "maccs",
    radius: 2,
    nBits: 1024,
  };

  const processes_data = generateFingerprints(params.mol_data, settings, RDKitInstance, requestId);
  notify({ id: requestId, function: 'only_fingerprint', results: processes_data });
  notify({ id: requestId, message: 'Processing Done' });
}

async function processFingerprintData(params, requestId) {
  const RDKitInstance = await loadRDKit();
  const settings = params.formStuff ?? {
    fingerprint: "maccs",
    radius: 2,
    nBits: 1024,
    validateSmiles: true,
    stripSalts: true,
    resolveStereo: true,
    dedup: true,
    log10: true
  };

  let mol_data = params.mol_data;
  let activity_columns = params.activity_columns;
  let temp_ligand_process = mol_data;
  const startCount = temp_ligand_process.length;

  // Remove SMILES RDKit can't parse at all
  let invalidSmilesRemoved = 0;
  if (settings.validateSmiles ?? true) {
    const beforeValidate = temp_ligand_process.length;
    temp_ligand_process = filterValidSmiles(temp_ligand_process, RDKitInstance);
    invalidSmilesRemoved = beforeValidate - temp_ligand_process.length;
  }

  // Strip salts / counter-ions, keeping the largest fragment
  if (settings.stripSalts ?? true) {
    temp_ligand_process = stripSalts(temp_ligand_process, RDKitInstance);
  }

  // Collapse stereoisomer duplicates / resolve conflicting activity labels
  let stereoConflictGroups = 0;
  let stereoConflictRowsDropped = 0;
  if (settings.resolveStereo ?? true) {
    const stereo = resolveStereochemistry(temp_ligand_process, activity_columns, RDKitInstance);
    temp_ligand_process = stereo.result;
    stereoConflictGroups = stereo.conflictGroups;
    stereoConflictRowsDropped = stereo.conflictRowsDropped;
  }

  // Deduplication
  let duplicatesRemoved = 0;
  if (settings.dedup) {
    const beforeDedup = temp_ligand_process.length;
    temp_ligand_process = temp_ligand_process.filter((ligand, index, self) =>
      index === self.findIndex((t) => (
        t.id === ligand.id &&
        t.canonical_smiles === ligand.canonical_smiles
      ))
    );
    duplicatesRemoved = beforeDedup - temp_ligand_process.length;
  }

  // Log10 conversion
  let log10FilteredOut = 0;
  if (settings.log10) {
    const beforeLog10 = temp_ligand_process.length;
    const truthyOrFalsy = activity_columns.map(col => col.includes("p"));
    const new_activity_columns = activity_columns.map((col, index) =>
      !truthyOrFalsy[index] ? "p" + col : col
    );

    temp_ligand_process = temp_ligand_process.filter(lig =>
      activity_columns.every(col => {
        const val = lig[col];
        return val != null && isFinite(val) && val > 0;
      })
    );
    log10FilteredOut = beforeLog10 - temp_ligand_process.length;

    temp_ligand_process = temp_ligand_process.map((lig) => {
      const processedLig = { ...lig };
      new_activity_columns.forEach((col, j) => {
        if (!truthyOrFalsy[j]) {
          // nM -> M before -log10: 10e-9 (=1e-8) was off by one order of
          // magnitude from the correct nM->M factor.
          processedLig[col] = -1 * Math.log10(lig[activity_columns[j]] * 1e-9);
        } else {
          processedLig[col] = lig[activity_columns[j]];
        }
      });
      return processedLig;
    });

    activity_columns = new_activity_columns;
  }

  const new_clean_ligand_data = generateFingerprints(temp_ligand_process, settings, RDKitInstance, requestId);

  const report = {
    startCount,
    invalidSmilesRemoved,
    stereoConflictGroups,
    stereoConflictRowsDropped,
    duplicatesRemoved,
    log10FilteredOut,
    finalCount: new_clean_ligand_data.length,
  };

  notify({
    id: requestId,
    function: 'fingerprint',
    data: new_clean_ligand_data,
    activity_columns: activity_columns,
    settings: settings,
    report: report
  });
  notify({ id: requestId, message: 'Processing Done' });
}

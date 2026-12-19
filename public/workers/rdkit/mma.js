// ============================
// Matched molecular analysis (MMA)
// ============================

function scaffoldArrayGetter(row_list_s, activity_columns, requestId) {
  const massive_array = [];

  loadRDKit().then((RDKit) => {
    row_list_s.forEach((x, i) => {
      const mol = RDKit.get_mol(x.canonical_smiles);
      let sidechains_smiles_list = [];
      let cores_smiles_list = [];

      try {
        const mol_frags = mol.get_mmpa_frags(1, 1, 20);
        // get_mmpa_frags returns null cores/sidechains for molecules that
        // can't be fragmented under these constraints (e.g. too small) -
        // that's an expected "no fragments" outcome, not an error.
        if (mol_frags && mol_frags.sidechains && mol_frags.cores) {
          while (!mol_frags.sidechains.at_end()) {
            const m = mol_frags.sidechains.next();
            const { molList } = m.get_frags();
            try {
              let fragments = [];
              while (!molList.at_end()) {
                const m_frag = molList.next();
                fragments.push(m_frag.get_smiles());
                m_frag.delete();
              }
              cores_smiles_list.push(fragments[0]);
              sidechains_smiles_list.push(fragments[1]);
              massive_array.push([
                x.canonical_smiles,
                fragments[0],
                fragments[1],
                x.id,
                x[activity_columns[0]],
              ]);
              molList.delete();
              m.delete();
            } catch (e) {
              console.error(e);
            }
          }
          mol_frags.cores.delete();
          mol_frags.sidechains.delete();
        }
      } catch (e) {
        console.error(e);
      }

      row_list_s[i]["Cores"] = cores_smiles_list;
      row_list_s[i]["R_Groups"] = sidechains_smiles_list;
      mol.delete();
    });

    processScaffoldResults(massive_array, requestId);
  });
}

function processScaffoldResults(massive_array, requestId) {
  // Group each core's molecules by dataset id, not by fragmentation row -
  // a molecule that fragments into the same core from more than one cut
  // point would otherwise contribute one *duplicate* sample per cut, which
  // inflates the apparent sample size (and so the test's apparent
  // significance - see ksTest) without adding any real information.
  const activityByCore = new Map(); // core smiles -> Map(id -> activity)
  const activityById = new Map(); // id -> activity, across every molecule that produced at least one core

  for (const row of massive_array) {
    if (row.length < 5) continue;
    const core = row[1];
    const id = row[3];
    const activity = row[4];
    if (!activityByCore.has(core)) activityByCore.set(core, new Map());
    activityByCore.get(core).set(id, activity);
    activityById.set(id, activity);
  }

  const allIds = Array.from(activityById.keys());
  const filteredArrayOfScaffolds = [];

  for (const [core, idMap] of activityByCore) {
    if (idMap.size < 2 || core.length <= 9) continue;

    const coreActivities = Array.from(idMap.values());
    // The true complement - every OTHER molecule's activity - not the
    // whole dataset (which would include this core's own molecules and is
    // exactly why the old comparison got more "significant" the bigger a
    // series was: the KS test assumes two independent samples, and a
    // sample compared against a superset containing itself isn't that).
    const complementActivities = [];
    for (const id of allIds) {
      if (!idMap.has(id)) complementActivities.push(activityById.get(id));
    }
    if (complementActivities.length < 2) continue;

    const { d, p } = ksTest(coreActivities, complementActivities);
    filteredArrayOfScaffolds.push([core, [idMap.size, p, d]]);
  }

  filteredArrayOfScaffolds.sort((a, b) => a[1][1] - b[1][1]);
  notify({
    id: requestId,
    function: 'mma',
    data: [filteredArrayOfScaffolds, massive_array],
  });
}

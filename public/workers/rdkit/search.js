// Substructure search: filters a ligand list down to the rows matching a
// query SMILES.

async function substructure_search(params, requestId) {
  const { ligand, searchSmi } = params;
  const RDKitInstance = await loadRDKit();

  try {
    const searchResults = [];
    const query = RDKitInstance.get_mol(searchSmi);

    for (const lig of ligand) {
      const mol = RDKitInstance.get_mol(lig.canonical_smiles);
      const substructRes = JSON.parse(mol.get_substruct_match(query));
      if (!isEmpty(substructRes)) {
        searchResults.push(lig);
      }
      mol.delete();
    }
    query.delete();

    notify({ id: requestId, function: 'substructure_search', results: searchResults });
  } catch (e) {
    notify({ id: requestId, function: 'substructure_search', error: e.message });
  }
}

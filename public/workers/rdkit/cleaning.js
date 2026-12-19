// ============================
// Cleaning steps (run before fingerprinting)
// ============================

// Step: drop rows whose SMILES don't parse with RDKit at all.
function filterValidSmiles(mol_data, RDKit) {
  return mol_data.filter((lig) => {
    if (!lig.canonical_smiles || typeof lig.canonical_smiles !== "string") return false;
    const mol = RDKit.get_mol(lig.canonical_smiles);
    if (!mol) return false;
    mol.delete();
    return true;
  });
}

// Step: for multi-fragment SMILES (salts, counter-ions), keep only the
// heaviest fragment by heavy-atom count.
function stripSalts(mol_data, RDKit) {
  return mol_data.map((lig) => {
    if (!lig.canonical_smiles.includes(".")) return lig;
    const fragments = lig.canonical_smiles.split(".");
    let heaviestSmi = fragments[0];
    let heaviestCount = 0;
    for (const smi of fragments) {
      const m = RDKit.get_mol(smi);
      if (!m) continue;
      const desc = JSON.parse(m.get_descriptors());
      m.delete();
      const count = desc.NumHeavyAtoms ?? 0;
      if (count > heaviestCount) {
        heaviestCount = count;
        heaviestSmi = smi;
      }
    }
    const frag = RDKit.get_mol(heaviestSmi);
    if (!frag) return lig;
    const cleaned = frag.get_smiles();
    frag.delete();
    return { ...lig, canonical_smiles: cleaned };
  });
}

// Treat activity values as matching if they're numerically close rather than
// requiring byte-identical equality - real assay data is rarely bit-exact
// across repeat/duplicate measurements of the same compound.
const ACTIVITY_MATCH_RELATIVE_TOLERANCE = 1e-3;
function activityValuesMatch(a, b) {
  if (a === b) return true;
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
  const scale = Math.max(Math.abs(na), Math.abs(nb), 1e-9);
  return Math.abs(na - nb) / scale <= ACTIVITY_MATCH_RELATIVE_TOLERANCE;
}

// Step: molecules that only differ by stereochemistry are grouped together.
// If every row in a group reports the same activity, they're collapsed into
// one row (using the stereo-stripped SMILES). If activity values conflict,
// one representative row (closest to the group's median) is kept and the
// collapse is reported, rather than silently dropping data either way.
function resolveStereochemistry(mol_data, activity_columns, RDKit) {
  const noStereoDetails = JSON.stringify({ doIsomericSmiles: false });

  const withStripped = mol_data.map((lig) => {
    const mol = RDKit.get_mol(lig.canonical_smiles);
    if (!mol) return { ...lig, _stripped: lig.canonical_smiles };
    const stripped = mol.get_smiles(noStereoDetails);
    mol.delete();
    return { ...lig, _stripped: stripped };
  });

  const groups = new Map();
  for (const lig of withStripped) {
    if (!groups.has(lig._stripped)) groups.set(lig._stripped, []);
    groups.get(lig._stripped).push(lig);
  }

  const primaryCol = activity_columns?.[0];
  let conflictGroups = 0;
  let conflictRowsDropped = 0;

  const result = [];
  for (const [stripped, group] of groups) {
    const { _stripped, ...first } = group[0];
    if (group.length === 1) {
      result.push(first);
      continue;
    }
    const allMatch = group.every((lig) =>
      activity_columns.every((col) => activityValuesMatch(lig[col], group[0][col]))
    );
    if (allMatch) {
      result.push({ ...first, canonical_smiles: stripped });
      continue;
    }

    conflictGroups += 1;
    conflictRowsDropped += group.length - 1;

    let representative = group[0];
    if (primaryCol) {
      const values = group.map((lig) => Number(lig[primaryCol])).filter((v) => !isNaN(v));
      if (values.length > 0) {
        const sorted = [...values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        representative = group.reduce((best, lig) => {
          const v = Number(lig[primaryCol]);
          if (isNaN(v)) return best;
          const bestV = Number(best[primaryCol]);
          return Math.abs(v - median) < Math.abs(bestV - median) ? lig : best;
        }, group[0]);
      }
    }

    const { _stripped: _omit, ...rest } = representative;
    result.push({ ...rest, canonical_smiles: stripped });
  }
  return { result, conflictGroups, conflictRowsDropped };
}

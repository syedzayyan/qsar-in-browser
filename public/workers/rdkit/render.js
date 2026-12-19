// ============================
// Batch SVG rendering (moves per-molecule RDKit drawing off the main thread)
// ============================
// Mirrors MoleculeStructure.tsx's own SVG generation (getMolDetails +
// get_svg_with_highlights) so callers get pixel-identical output to what the
// component used to draw itself, but computed here instead of blocking the
// main thread once per molecule.
function renderMoleculeSvgs(items, RDKit, { width = 250, height = 200 } = {}) {
  const results = [];
  for (const item of items) {
    let mol, qmol;
    try {
      mol = RDKit.get_mol(item.structure || "invalid");
      if (!mol) {
        results.push({ id: item.id, svg: null });
        continue;
      }

      let details = { width, height, bondLineWidth: 1, addStereoAnnotation: true };

      if (item.subStructure) {
        qmol = RDKit.get_qmol(item.subStructure);
        if (qmol) {
          const matches = JSON.parse(mol.get_substruct_matches(qmol));
          const merged =
            Array.isArray(matches) && matches.length > 0
              ? matches.reduce(
                  (acc, { atoms, bonds }) => ({
                    atoms: [...acc.atoms, ...atoms],
                    bonds: [...acc.bonds, ...bonds],
                  }),
                  { atoms: [], bonds: [] },
                )
              : matches;
          details = { ...details, ...merged };
        }
      }

      results.push({ id: item.id, svg: mol.get_svg_with_highlights(JSON.stringify(details)) });
    } catch (e) {
      console.error(e);
      results.push({ id: item.id, svg: null });
    } finally {
      safeDelete(qmol, mol);
    }
  }
  return results;
}

async function renderSvgsHandler(params, requestId) {
  const RDKitInstance = await loadRDKit();
  const results = renderMoleculeSvgs(params.items || [], RDKitInstance, {
    width: params.width,
    height: params.height,
  });
  notify({ id: requestId, function: 'render_svgs', results });
}

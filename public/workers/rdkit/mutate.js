// ============================
// Generative chemistry (GA) - molecule mutation
// ============================
// Pure-RDKit reaction-based mutation of a SMILES string, used to produce
// offspring for the genetic algorithm in /tools/generative_mol. Scoring and
// generation-loop orchestration live in the page component, which calls the
// 'mutate_batch' message below plus the existing 'only_fingerprint' /
// pyodide 'ml-screen' calls to score candidates against the trained model.

function weightedChoiceIndex(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < weights.length; i++) {
    if (r < weights[i]) return i;
    r -= weights[i];
  }
  return weights.length - 1;
}

function weightedChoice(items, weights) {
  return items[weightedChoiceIndex(weights)];
}

const MUTATION_TYPE_WEIGHTS = [0.15, 0.14, 0.14, 0.14, 0.14, 0.14, 0.15];

function deleteAtomTemplate() {
  const choices = [
    "[*:1]~[D1:2]>>[*:1]",
    "[*:1]~[D2:2]~[*:3]>>[*:1]-[*:3]",
    "[*:1]~[D3:2](~[*;!H0:3])~[*:4]>>[*:1]-[*:3]-[*:4]",
    "[*:1]~[D4:2](~[*;!H0:3])(~[*;!H0:4])~[*:5]>>[*:1]-[*:3]-[*:4]-[*:5]",
    "[*:1]~[D4:2](~[*;!H0;!H1:3])(~[*:4])~[*:5]>>[*:1]-[*:3](-[*:4])-[*:5]",
  ];
  return weightedChoice(choices, [0.25, 0.25, 0.25, 0.1875, 0.0625]);
}

function appendAtomTemplate() {
  const choices = [
    { bo: "single", atoms: ["C", "N", "O", "F", "S", "Cl", "Br"], weights: Array(7).fill(1 / 7) },
    { bo: "double", atoms: ["C", "N", "O"], weights: Array(3).fill(1 / 3) },
    { bo: "triple", atoms: ["C", "N"], weights: [0.5, 0.5] },
  ];
  const choice = choices[weightedChoiceIndex([0.6, 0.35, 0.05])];
  const newAtom = weightedChoice(choice.atoms, choice.weights);
  if (choice.bo === "single") return `[*;!H0:1]>>[*:1]-${newAtom}`;
  if (choice.bo === "double") return `[*;!H0;!H1:1]>>[*:1]=${newAtom}`;
  return `[*;H3:1]>>[*:1]#${newAtom}`;
}

function insertAtomTemplate() {
  const choices = [
    { bo: "single", atoms: ["C", "N", "O", "S"], weights: Array(4).fill(1 / 4) },
    { bo: "double", atoms: ["C", "N"], weights: [0.5, 0.5] },
    { bo: "triple", atoms: ["C"], weights: [1.0] },
  ];
  const choice = choices[weightedChoiceIndex([0.6, 0.35, 0.05])];
  const newAtom = weightedChoice(choice.atoms, choice.weights);
  if (choice.bo === "single") return `[*:1]~[*:2]>>[*:1]${newAtom}[*:2]`;
  if (choice.bo === "double") return `[*;!H0:1]~[*:2]>>[*:1]=${newAtom}-[*:2]`;
  return `[*;!R;!H1;!H0:1]~[*:2]>>[*:1]#${newAtom}-[*:2]`;
}

function changeBondOrderTemplate() {
  const choices = [
    "[*:1]!-[*:2]>>[*:1]-[*:2]",
    "[*;!H0:1]-[*;!H0:2]>>[*:1]=[*:2]",
    "[*:1]#[*:2]>>[*:1]=[*:2]",
    "[*;!R;!H1;!H0:1]~[*:2]>>[*:1]#[*:2]",
  ];
  return weightedChoice(choices, [0.45, 0.45, 0.05, 0.05]);
}

function deleteCyclicBondTemplate() {
  return "[*:1]@[*:2]>>([*:1].[*:2])";
}

function addRingTemplate() {
  const choices = [
    "[*;!r;!H0:1]~[*;!r:2]~[*;!r;!H0:3]>>[*:1]1~[*:2]~[*:3]1",
    "[*;!r;!H0:1]~[*!r:2]~[*!r:3]~[*;!r;!H0:4]>>[*:1]1~[*:2]~[*:3]~[*:4]1",
    "[*;!r;!H0:1]~[*!r:2]~[*:3]~[*:4]~[*;!r;!H0:5]>>[*:1]1~[*:2]~[*:3]~[*:4]~[*:5]1",
    "[*;!r;!H0:1]~[*!r:2]~[*:3]~[*:4]~[*!r:5]~[*;!r;!H0:6]>>[*:1]1~[*:2]~[*:3]~[*:4]~[*:5]~[*:6]1",
  ];
  return weightedChoice(choices, [0.05, 0.05, 0.45, 0.45]);
}

function changeAtomTemplate(smiles, RDKitInstance) {
  const choices = ["#6", "#7", "#8", "#9", "#16", "#17", "#35"];
  const p = [0.15, 0.15, 0.14, 0.14, 0.14, 0.14, 0.14];
  const mol = RDKitInstance.get_mol(smiles);
  try {
    let X = weightedChoice(choices, p);
    for (let loopCount = 0; loopCount < 100; loopCount++) {
      const qmol = RDKitInstance.get_qmol(`[${X}]`);
      let matches;
      try {
        matches = mol.get_substruct_match(qmol);
      } finally {
        safeDelete(qmol);
      }
      if (matches && JSON.parse(matches).length > 0) break;
      X = weightedChoice(choices, p);
    }
    let Y = weightedChoice(choices, p);
    while (Y === X) Y = weightedChoice(choices, p);
    return `[${X}:1]>>[${Y}:1]`;
  } finally {
    safeDelete(mol);
  }
}

function generateMutationSmarts(smiles, RDKitInstance) {
  switch (weightedChoiceIndex(MUTATION_TYPE_WEIGHTS)) {
    case 0: return insertAtomTemplate();
    case 1: return changeBondOrderTemplate();
    case 2: return deleteCyclicBondTemplate();
    case 3: return addRingTemplate();
    case 4: return deleteAtomTemplate();
    case 5: return changeAtomTemplate(smiles, RDKitInstance);
    case 6: return appendAtomTemplate();
    default: return deleteAtomTemplate();
  }
}

// molListFromSmiArray is defined below (used by scaffold_network too)

async function mutateBatch(smilesArray) {
  const RDKitInstance = await loadRDKit();
  const offspring = [];

  for (const smi of smilesArray) {
    let mol;
    try {
      mol = RDKitInstance.get_mol(smi);
      if (!mol?.is_valid()) throw new Error("Invalid molecule");

      let mutated = smi;
      let success = false;

      for (let attempt = 0; attempt < 10 && !success; attempt++) {
        let rxn, molList, products;
        try {
          const rxnSmarts = generateMutationSmarts(smi, RDKitInstance);
          rxn = RDKitInstance.get_rxn(rxnSmarts);
          molList = molListFromSmiArray([smi], RDKitInstance);
          products = rxn.run_reactants(molList, 10);

          const productCount = products.size();
          for (let i = 0; i < productCount; i++) {
            const prodList = products.get(i);
            let prodMol, newMol;
            try {
              prodMol = prodList.next();
              if (!success && prodMol?.is_valid()) {
                const newSmi = prodMol.get_smiles();
                newMol = RDKitInstance.get_mol(newSmi);
                if (newMol?.is_valid() && newMol.get_num_atoms() <= 80 && !newSmi.includes(".")) {
                  mutated = newSmi;
                  success = true;
                }
              }
            } catch (e) {
              console.warn(`Product processing failed: ${e?.message || e}`);
            } finally {
              safeDelete(newMol, prodMol, prodList);
            }
          }
        } catch (e) {
          console.warn(`Mutation attempt ${attempt + 1} failed for "${smi}": ${e?.message || e}`);
        } finally {
          safeDelete(products, molList, rxn);
        }
      }

      offspring.push(mutated);
    } catch (e) {
      console.warn(`mutateBatch: keeping original for "${smi}": ${e?.message || e}`);
      offspring.push(smi);
    } finally {
      safeDelete(mol);
    }
  }

  return offspring;
}

async function mutateBatchHandler(params, requestId) {
  const results = await mutateBatch(params.smiles || []);
  notify({ id: requestId, function: 'mutate_batch', results });
}

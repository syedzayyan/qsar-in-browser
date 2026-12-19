// Turns a raw prediction number into a plain-language, domain-grounded
// sentence - "pKi 8.2, so what?" -> "very potent, ~6 nM". The activity
// column itself is free text (this app accepts any CSV column as the
// target), so this is best-effort pattern matching on common ChEMBL/QSAR
// naming conventions, not a fixed schema - falls back to generic relative
// guidance for anything it doesn't recognize.

export type MetricKind =
  | "pPotency" // pKi / pIC50 / pEC50 / pAffinity - -log10(molar), higher = more potent
  | "concPotency" // Ki / IC50 / EC50 / affinity - a concentration, lower = more potent
  | "logP"
  | "logS"
  | "unknown";

export function detectMetricKind(columnName: string): MetricKind {
  const c = (columnName || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // Order matters: check the "p"-prefixed (-log10) variants before their
  // plain counterparts, since e.g. "pic50" contains "ic50" as a substring.
  if (c.includes("pki") || c.includes("pic50") || c.includes("pec50") || c.includes("paffinity") || c.includes("pchembl")) {
    return "pPotency";
  }
  if (c.includes("logp") || c.includes("logd") || c.includes("clogp")) return "logP";
  if (c.includes("logs") || c.includes("solubility")) return "logS";
  if (c.includes("ki") || c.includes("ic50") || c.includes("ec50") || c.includes("affinity")) return "concPotency";
  return "unknown";
}

// pX = -log10([X] in molar) => [X] = 10^-pX M. Formats to whichever
// nM/µM/pM unit reads most naturally, since that's the tangible number
// a chemist actually thinks in (not the log value itself).
function molarFromP(pValue: number): string {
  const molar = Math.pow(10, -pValue);
  if (molar < 1e-9) return `${(molar * 1e12).toFixed(1)} pM`;
  if (molar < 1e-6) return `${(molar * 1e9).toFixed(1)} nM`;
  if (molar < 1e-3) return `${(molar * 1e6).toFixed(1)} µM`;
  return `${(molar * 1e3).toFixed(2)} mM`;
}

export function interpretActivityValue(
  columnName: string,
  value: number,
  task: "regression" | "classification",
): string {
  if (!Number.isFinite(value)) return "";

  if (task === "classification") {
    const pct = Math.round(value * 100);
    const lean = value >= 0.5 ? "active" : "inactive";
    return (
      `${pct}% confidence this molecule is "active" (the 50% mark is just the usual cutoff - the model leans ` +
      `${lean} here). This score isn't independently calibrated, so read it as a ranking signal - higher means more ` +
      `confident, not a precise real-world probability.`
    );
  }

  const kind = detectMetricKind(columnName);
  switch (kind) {
    case "pPotency": {
      const band = value >= 8 ? "very potent" : value >= 6 ? "moderately potent" : value >= 4 ? "weakly potent" : "very weak (likely inactive at reasonable doses)";
      return (
        `This is a -log10 potency value, so HIGHER = more potent (binds/inhibits at a lower concentration). ` +
        `${value.toFixed(2)} corresponds to roughly ${molarFromP(value)} - that's ${band}. Rule of thumb: >8 is ` +
        `nanomolar-and-below ("very potent"), 6-8 is moderate, below 5 is usually too weak to be useful. Compare ` +
        `against other molecules in your dataset rather than this scale alone.`
      );
    }
    case "concPotency":
      return (
        `This is a concentration-based potency value (check whether your data is in nM, µM, or another unit) - ` +
        `LOWER usually means more potent (less compound needed for the same effect). The same number means very ` +
        `different things depending on the unit: 10 in nM is excellent, 10 in µM is mediocre.`
      );
    case "logP":
      return (
        `A measure of lipophilicity ("how fat-soluble vs. water-soluble"). Roughly 1-3 is a common sweet spot for ` +
        `oral drugs; Lipinski's "rule of five" flags anything above 5 as a potential problem - too lipophilic often ` +
        `means poor solubility and more off-target binding.`
      );
    case "logS":
      return `A measure of aqueous solubility - HIGHER (less negative) generally means more soluble in water, which usually helps oral bioavailability.`;
    default:
      return (
        `This is whatever "${columnName}" measures in your dataset. Whether higher or lower is "better" depends on ` +
        `what you're optimizing for - compare this value against other molecules you've scored rather than reading ` +
        `it as good/bad in isolation.`
      );
  }
}

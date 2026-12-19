/* Live WeightedMatrix comparison fallback with differentiated, editable non-dominated starter profiles. */

const J = JSON.stringify;

const STARTER_PROFILES: readonly (readonly [number, number, number])[] = [
  [70, 65, 40],
  [40, 45, 75],
  [55, 70, 50],
  [65, 40, 65],
];

function defaultCompareCriteria(prompt: string, fr: boolean): readonly [string, string, string] {
  if (/\b(?:rent|buy|louer|acheter|house|home|appart|maison|lease)/i.test(prompt)) {
    return fr ? ["Coût mensuel", "Flexibilité", "Valeur long terme"] : ["Monthly cost", "Flexibility", "Long-term value"];
  }
  if (/\b(?:paris|lyon|tokyo|lisbon|berlin|london|nyc|city|ville|trip|move|relocate)/i.test(prompt)) {
    return fr ? ["Coût de vie", "Cadre de vie", "Accès"] : ["Cost of living", "Lifestyle", "Access"];
  }
  return fr ? ["Coût", "Usage quotidien", "Durabilité"] : ["Cost", "Daily fit", "Longevity"];
}

const COMPARE_OPENER_RE = /^(?:compare(?:r|-moi)?|choisi[rs]?|j['’]h[ée]site\s+entre|which\s+is\s+better|between|entre)\b/i;
const VS_SPLIT_RE = /\s+(?:vs\.?|versus|contre)\s+/i;
const CONJ_SPLIT_RE = /\s+(?:et|ou|and|or)\s+/i;
const TIME_RANGE_RE = /\b\d{1,2}\s*(?:h(?:\d{2})?|:\d{2}|am|pm)\b/i;
const BILL_SPLIT_RE = /\b(?:split|bill|dinner|lunch|check|receipt|addition|partage[rz]?|divise[rz]?|pourboire|tip)\b/i;
const UNIT_PRICE_RE = /\b(?:prix|price|kilo|litre)\b/i;
const MEASUREMENT_RE = /\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|cl|l)\b/i;

function splitParts(text: string, re: RegExp): string[] {
  return text.split(re).map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 48);
}

/** Builds a live WeightedMatrix fallback for `A vs B` desktop comparisons so dragging weights reorders immediately. */
export function buildDesktopCompareFallback(prompt: string, lang: "fr" | "en"): string | null {
  const trimmed = prompt.trim();
  if (TIME_RANGE_RE.test(trimmed) || BILL_SPLIT_RE.test(trimmed)) return null;
  const cleaned = trimmed
    .replace(/^(?:compare(?:r|-moi)?|choisi[rs]?|j['’]h[ée]site\s+entre|which\s+is\s+better|between|entre)\s+/i, "")
    .replace(/\s+(?:pour|for)\s+[^?!.]+$/i, "")
    .replace(/[?!.]+$/, "");
  let parts = splitParts(cleaned, VS_SPLIT_RE);
  if (parts.length < 2 && COMPARE_OPENER_RE.test(trimmed)) {
    parts = splitParts(cleaned, CONJ_SPLIT_RE);
    if (UNIT_PRICE_RE.test(trimmed) && parts.some((p) => MEASUREMENT_RE.test(p))) return null;
  }
  if (parts.length < 2) return null;
  const opts = parts.slice(0, 4);
  const fr = lang === "fr";
  const title = opts.join(" vs ");
  const criteria = defaultCompareCriteria(prompt, fr);
  const cLines = criteria.map((label, i) => `c${i} = MatrixCriterion("c${i}", ${J(label)}, $w${i})`);
  const rows = opts.map((name, i) => {
    const id = `opt${i}`;
    const scores = STARTER_PROFILES[i] ?? [55, 55, 55];
    return `o${i} = MatrixCandidate(${J(id)}, ${J(name)}, "", [${scores.join(", ")}], "", "", "", @Set($pick, ${J(id)}))`;
  });
  return [
    "root = Surface([head, board])",
    '$pick = "opt0"',
    "$w0 = 50", "$w1 = 50", "$w2 = 50",
    `head = SurfaceHeader(${J(title)}, ${J(`${opts.length} options`)})`,
    `board = WeightedMatrix(${J(fr ? "Comparatif" : "Comparison")}, $pick, [c0, c1, c2], [${opts.map((_, i) => `o${i}`).join(", ")}])`,
    ...cLines,
    ...rows,
  ].join("\n");
}

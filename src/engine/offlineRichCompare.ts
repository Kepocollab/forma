/* Domain-general offline WeightedMatrix comparison builder (EN-02, EN-43) & follow-up patcher (EN-03). */
import { parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";

const J = JSON.stringify;
const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
const detectSym = (raw: string, fr: boolean): string =>
  raw.includes("£") ? "£" : raw.includes("$") ? "$" : raw.includes("€") ? "€" : (fr ? "€" : "$");

interface ParsedOption {
  readonly id: string;
  readonly name: string;
  readonly price?: number;
  readonly minutes?: number;
  readonly durText?: string;
  readonly mode?: string;
  readonly sym: string;
}

const PRICE_RE = /(?:([$€£])\s*(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*([$€£]))/;
const DUR_H_RE = /\b(\d+(?:[.,]\d+)?)\s*(?:hours?|hrs?|heures?|h)\b/i;
const DUR_M_RE = /\b(\d{1,3})\s*(?:minutes?|mins?|mn|m)\b/i;
const MODE_RE = /\b(walk|walking|bike|biking|cycling|bus|train|metro|subway|tram|car|drive|driving|pied|velo)\b/i;
const UNIT_PRICE_GUARD_RE = /\b(?:unit\s+price|prix\s+au\s+(?:kilo|litre)|au\s+kilo|au\s+litre)\b|\b\d+(?:[.,]\d+)?\s*(?:ml|cl|kg|oz|lbs?)\b/i;
const TABLE_GUARD_RE = /\b(?:sortable\s+table|in\s+a\s+table|as\s+a\s+table|data\s*table|tableau\s+triable)\b/i;

function parseNumber(raw: string): number {
  const clean = raw.replace(/,/g, "");
  return Number.parseFloat(clean);
}

function parseOption(raw: string, idx: number, fallbackSym: string): ParsedOption | null {
  const trimmed = raw.replace(/[.?!]+$/, "").trim();
  if (trimmed.length < 2) return null;
  const pm = PRICE_RE.exec(trimmed);
  const sym = pm?.[1] ?? pm?.[4] ?? fallbackSym;
  const price = pm ? parseNumber(pm[2] ?? pm[3] ?? "") : undefined;
  const hm = DUR_H_RE.exec(trimmed);
  const mm = hm ? null : DUR_M_RE.exec(trimmed);
  const minutes = hm
    ? Math.round(Number.parseFloat(hm[1]!.replace(",", ".")) * 60)
    : mm
      ? Number.parseInt(mm[1]!, 10)
      : undefined;
  const durText = hm ? `${hm[1]!.replace(",", ".")}h` : mm ? `${mm[1]}m` : undefined;
  let rest = trimmed;
  if (pm) rest = rest.replace(pm[0], " ");
  if (hm) rest = rest.replace(hm[0], " ");
  if (mm) rest = rest.replace(mm[0], " ");
  const afterDur = mm ? trimmed.slice(mm.index + mm[0].length) : hm ? trimmed.slice(hm.index + hm[0].length) : "";
  const modeMatch = MODE_RE.exec(afterDur);
  const mode = modeMatch?.[1]?.toLowerCase();
  if (mode && modeMatch && trimmed.indexOf(modeMatch[0]) > 2) {
    rest = rest.replace(new RegExp(`\\b${mode}\\b`, "i"), " ");
  }
  const name = rest
    .replace(/\b(?:taking|takes|costing|costs|at|for|with|avec|qui\s+prend|en|de|a|an|the|un|une)\b/gi, " ")
    .replace(/[:\-–,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!name) return null;
  return {
    id: `opt${idx}`,
    name: /^[A-Z0-9]/.test(name) ? name : cap(name),
    ...(price !== undefined && Number.isFinite(price) && price > 0 ? { price } : {}),
    ...(minutes !== undefined && Number.isFinite(minutes) && minutes > 0 ? { minutes } : {}),
    ...(durText ? { durText } : {}),
    ...(mode && !name.toLowerCase().includes(mode) ? { mode } : {}),
    sym,
  };
}

function invertScore(val: number, min: number, max: number): number {
  if (!Number.isFinite(val) || max <= min) return 80;
  const ratio = (max - val) / (max - min);
  return Math.round(42 + ratio * 50);
}

function formatPrice(sym: string, val: number): string {
  const num = Number.isInteger(val) ? String(val) : val.toFixed(2);
  return sym === "€" ? `${num} €` : `${sym}${num}`;
}

function buildOptionMeta(opt: ParsedOption): string {
  const parts: string[] = [];
  if (opt.price !== undefined) parts.push(formatPrice(opt.sym, opt.price));
  if (opt.durText) parts.push(opt.mode ? `${opt.durText} ${opt.mode}` : opt.durText);
  return parts.join(" · ");
}

function extractCandidatesFromPrompt(prompt: string, sym: string): ParsedOption[] {
  const trimmed = prompt.trim().replace(/[?!.]+$/, "");
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx > 0 && /\b(?:compar(?:e|er|aison|ison)|options?|choices?)\b/i.test(trimmed.slice(0, colonIdx))) {
    const tail = trimmed.slice(colonIdx + 1);
    const items = tail.split(/[,;\n]+/).map((s, i) => parseOption(s, i, sym)).filter((x): x is ParsedOption => x !== null);
    if (items.length >= 2) return items.slice(0, 5);
  }
  const body = trimmed
    .replace(/^(?:please\s+)?(?:compare(?:r|-moi)?|choose\s+between|decide\s+between|which\s+is\s+better[:,]?\s*|entre)\s+/i, "")
    .replace(/^(?:a|an|the|un|une)\s+/i, "");
  const parts = body.split(/\s+(?:with|vs\.?|versus|against|contre|or|ou|and|et)\s+(?:a\s+|an\s+|the\s+|un\s+|une\s+)?/i);
  if (parts.length < 2) return [];
  const items = parts.map((s, i) => parseOption(s, i, sym)).filter((x): x is ParsedOption => x !== null);
  return items.length >= 2 ? items.slice(0, 5) : [];
}

/** Builds a data-grounded WeightedMatrix for multi-option trade-off comparisons (EN-02, EN-43). */
export function buildOfflineCompareProgram(prompt: string, lang: "fr" | "en"): string | null {
  const trimmed = prompt.trim();
  if (UNIT_PRICE_GUARD_RE.test(trimmed) || TABLE_GUARD_RE.test(trimmed)) return null;
  if (!/\b(?:compar(?:e|er|aison|ison)|vs\.?|versus|contre)\b/i.test(trimmed)) return null;
  const fr = lang === "fr";
  const sym = detectSym(trimmed, fr);
  const options = extractCandidatesFromPrompt(trimmed, sym);
  if (options.length < 2) return null;

  const prices = options.map((o) => o.price).filter((n): n is number => n !== undefined);
  const mins = options.map((o) => o.minutes).filter((n): n is number => n !== undefined);
  const hasPrice = prices.length === options.length;
  const hasDur = mins.length === options.length;
  if (!hasPrice && !hasDur) return null;

  const minP = hasPrice ? Math.min(...prices) : 0;
  const maxP = hasPrice ? Math.max(...prices) : 0;
  const minM = hasDur ? Math.min(...mins) : 0;
  const maxM = hasDur ? Math.max(...mins) : 0;
  const isRent = /\b(?:apartments?|appts?|studio|loft|1br|2br|rent|loyer|logement)\b/i.test(trimmed);

  const criteria: Array<{ id: string; label: string; weight: number }> = [];
  if (hasPrice) criteria.push({ id: "price", label: isRent ? (fr ? "Loyer mensuel" : "Monthly rent") : (fr ? "Prix" : "Price"), weight: 50 });
  if (hasDur) criteria.push({ id: "duration", label: isRent ? (fr ? "Trajet" : "Commute time") : (fr ? "Temps de trajet" : "Travel time"), weight: 50 });
  if (criteria.length === 1) criteria.push({ id: "fit", label: fr ? "Confort" : "Overall fit", weight: 50 });

  const title = isRent
    ? (fr ? "Comparatif logements" : "Apartment Comparison")
    : options.map((o) => o.name).join(" vs ");
  const weightDecls = criteria.map((c, i) => `$w${i} = ${c.weight}`);
  const critLines = criteria.map((c, i) => `c${i} = MatrixCriterion(${J(c.id)}, ${J(c.label)}, $w${i})`);
  const candLines = options.map((o, i) => {
    const scores: number[] = [];
    if (hasPrice) scores.push(invertScore(o.price!, minP, maxP));
    if (hasDur) scores.push(invertScore(o.minutes!, minM, maxM));
    if (scores.length === 1) scores.push(i === 0 ? 74 : 62);
    const meta = buildOptionMeta(o);
    const hi = hasPrice && o.price === minP
      ? (fr ? `Option la plus économique (${formatPrice(o.sym, o.price!)})` : `Lowest price (${formatPrice(o.sym, o.price!)})`)
      : hasDur && o.minutes === minM
        ? (fr ? `Trajet le plus rapide (${o.durText})` : `Fastest travel (${o.durText})`)
        : meta;
    const lo = hasPrice && o.price === maxP
      ? (fr ? `Coût plus élevé (${formatPrice(o.sym, o.price!)})` : `Higher cost (${formatPrice(o.sym, o.price!)})`)
      : hasDur && o.minutes === maxM
        ? (fr ? `Trajet plus long (${o.durText})` : `Longer duration (${o.durText})`)
        : (fr ? "Compromis équilibré" : "Balanced trade-off");
    return `o${i} = MatrixCandidate(${J(o.id)}, ${J(o.name)}, ${J(meta)}, [${scores.join(", ")}], ${J(hi)}, ${J(lo)}, "", @Set($pick, ${J(o.id)}))`;
  });

  return [
    "root = Surface([head, board])",
    '$pick = ""',
    ...weightDecls,
    `head = SurfaceHeader(${J(title)}, ${J(`${options.length} options`)})`,
    `board = WeightedMatrix(${J(fr ? "Comparatif pondéré" : "Weighted Comparison")}, $pick, [${criteria.map((_, i) => `c${i}`).join(", ")}], [${options.map((_, i) => `o${i}`).join(", ")}])`,
    ...critLines,
    ...candLines,
  ].join("\n");
}

const strLit = (n?: ASTNode): string => (n?.k === "Str" ? n.v : "");
const numArrLit = (n?: ASTNode): number[] => (n?.k === "Arr" ? n.els.flatMap((e) => (e.k === "Num" ? [e.v] : [])) : []);

interface CandAst {
  readonly stmtId: string;
  readonly id: string;
  readonly name: string;
  readonly meta: string;
  readonly scores: number[];
  readonly highlight: string;
  readonly tradeoff: string;
  readonly tag: string;
  readonly price?: number;
  readonly sym: string;
}

/** In-place follow-up price/value patch on an open WeightedMatrix (EN-03) preserving all other options & weights. */
export function patchOfflineCompareFollowUp(baseCode: string, prompt: string, lang: "fr" | "en"): string | null {
  if (!baseCode.includes("WeightedMatrix(")) return null;
  const pm = PRICE_RE.exec(prompt);
  if (!pm) return null;
  const newPrice = parseNumber(pm[2] ?? pm[3] ?? "");
  if (!Number.isFinite(newPrice) || newPrice <= 0) return null;
  const fr = lang === "fr";
  const newSym = pm[1] ?? pm[4] ?? detectSym(baseCode, fr);
  const lowPrompt = prompt.toLowerCase();

  const cands: CandAst[] = [];
  let pickVar = "$pick";
  const lines = baseCode.split("\n");
  try {
    for (const stmt of split(tokenize(baseCode))) {
      const expr = parseExpression(stmt.tokens);
      if (expr?.k === "Comp" && expr.name === "WeightedMatrix" && expr.args[1]?.k === "StateRef") {
        pickVar = expr.args[1].n;
      }
      if (expr?.k === "Comp" && expr.name === "MatrixCandidate") {
        const meta = strLit(expr.args[2]);
        const mp = PRICE_RE.exec(meta);
        const sym = mp?.[1] ?? mp?.[4] ?? newSym;
        const price = mp ? parseNumber(mp[2] ?? mp[3] ?? "") : undefined;
        cands.push({
          stmtId: stmt.id,
          id: strLit(expr.args[0]),
          name: strLit(expr.args[1]),
          meta,
          scores: numArrLit(expr.args[3]),
          highlight: strLit(expr.args[4]),
          tradeoff: strLit(expr.args[5]),
          tag: strLit(expr.args[6]),
          ...(price !== undefined && Number.isFinite(price) ? { price } : {}),
          sym,
        });
      }
    }
  } catch {
    return null;
  }

  const targetIdx = cands.findIndex((c) => c.name.length >= 2 && new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lowPrompt));
  if (targetIdx < 0) return null;

  const updatedPrices = cands.map((c, i) => (i === targetIdx ? newPrice : c.price));
  const validPrices = updatedPrices.filter((n): n is number => n !== undefined && Number.isFinite(n));
  const minP = validPrices.length >= 2 ? Math.min(...validPrices) : newPrice;
  const maxP = validPrices.length >= 2 ? Math.max(...validPrices) : newPrice;

  const replacements = new Map<string, string>();
  cands.forEach((c, i) => {
    const p = updatedPrices[i];
    const formattedPrice = formatPrice(newSym, newPrice);
    const nextMeta = i === targetIdx
      ? (PRICE_RE.test(c.meta) ? c.meta.replace(PRICE_RE, () => formattedPrice) : `${formattedPrice}${c.meta ? ` · ${c.meta}` : ""}`)
      : c.meta;
    const nextScores = [...c.scores];
    if (p !== undefined && validPrices.length >= 2 && nextScores.length > 0) {
      nextScores[0] = invertScore(p, minP, maxP);
    }
    const nextHi = i === targetIdx && PRICE_RE.test(c.highlight) ? c.highlight.replace(PRICE_RE, () => formattedPrice) : c.highlight;
    const nextLo = i === targetIdx && PRICE_RE.test(c.tradeoff) ? c.tradeoff.replace(PRICE_RE, () => formattedPrice) : c.tradeoff;
    replacements.set(
      c.stmtId,
      `${c.stmtId} = MatrixCandidate(${J(c.id)}, ${J(c.name)}, ${J(nextMeta)}, [${nextScores.join(", ")}], ${J(nextHi)}, ${J(nextLo)}, ${J(c.tag)}, @Set(${pickVar}, ${J(c.id)}))`,
    );
  });

  return lines
    .map((line) => {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
      return m?.[1] && replacements.has(m[1]) ? replacements.get(m[1])! : line;
    })
    .join("\n");
}

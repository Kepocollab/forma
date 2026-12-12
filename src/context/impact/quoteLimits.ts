import { foldKey } from "@/plan/planTokens";
import { parseCentsStrict, type ParsedQuoteOffer } from "./quotesMath";

const words = [
  ["zero", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"],
  ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen"],
];
export const DAY_AMOUNT = `(\\d{1,4}|${words.flat().join("|")}|une)\\s*[- ]?\\s*(?:jours?|j|days?|d)\\b`;
export const readCount = (s: string) => s === "une" ? 1 : /^\d+$/.test(s) ? Number(s) : Math.max(...words.map((lang) => lang.indexOf(s)));
export const dayWord = (n: number, fr: boolean) => (fr && n === 0 ? "zéro" : words[fr ? 0 : 1]?.[n]) ?? String(n);
export const unitFor = (n: number, fr: boolean) => fr ? n > 1 ? "jours" : "jour" : n === 1 ? "day" : "days";

export interface QuoteLimits {
  maxDays: number;
  filterDelay: boolean;
  strictDays: boolean;
  budgetCents: number;
}

const strict = /(?:\b(?:en\s+)?moins de|\b(?:under|less than|fewer than|before|avant)|<)\s*$/;
const inclusive = /(?:\b(?:sous|dans|within|max(?:imum)?|au plus|en|up to|at most|in|no later than|no more than|limite(?: de)?|delai de)|[≤]|<=)\s*[:=]?\s*$/;
const suffix = /^\s*(?:au plus|max(?:imum)?|ou moins|or (?:less|fewer|sooner)|at most|tout au plus|grand maximum)\b/;
const currency = "(?:€|eur|euros?|[$]|usd|£|gbp)";
const price = `(?:${currency}\\s*)?([\\d][\\d\\s.,]*\\d|\\d)(?:\\s*${currency})?`;

export function detectDayLimit(prompt: string): Pick<QuoteLimits, "maxDays" | "strictDays"> | null {
  const clean = foldKey(prompt).replace(/\s+/g, " ");
  for (const match of clean.matchAll(new RegExp(DAY_AMOUNT, "g"))) {
    const prefix = clean.slice(Math.max(0, match.index - 35), match.index);
    const after = clean.slice(match.index + match[0].length);
    const isStrict = strict.test(prefix) && !/(?:pas|no) (?:moins de|less than)\s*$/.test(prefix);
    if (isStrict || inclusive.test(prefix) || suffix.test(after) || clean.trim() === match[0]) {
      return { maxDays: readCount(match[1]!), strictDays: isStrict };
    }
  }
  return null;
}

export function detectBudget(prompt: string, symbol: string): number {
  const clean = foldKey(prompt).replace(/\s+/g, " ");
  const match = new RegExp(`\\b(?:budget|plafond|spend|cap)(?:\\s+(?:de|of|is|est|maximum|max|a|the|limite))*\\s*[:=]?\\s*${price}`).exec(clean)
    ?? new RegExp(`(?:moins de|under|less than|au plus|at most|max(?:imum)?|<=|[≤<])\\s*(?=${currency}|\\d[\\d\\s.,]*${currency})${price}`).exec(clean)
    ?? new RegExp(`(?:${currency}\\s*)?(\\d[\\d\\s.,]*)\\s*${currency}\\s*(?:max(?:imum)?|ou moins|or less)\\b`).exec(clean);
  if (!match || !match[1]) return -1;
  if (symbol !== "€" && /€|eur/.test(match[0]) || symbol !== "$" && /\$|usd/.test(match[0]) || symbol !== "£" && /£|gbp/.test(match[0])) return -1;
  const cents = parseCentsStrict(match[1]);
  return cents === null ? -1 : Math.max(0, cents - (/^(?:moins de|under|less than|<(?![=]))/.test(match[0]) ? 1 : 0));
}

export function quoteSubject(prompt: string): string {
  const match = /(?:^|[\s:])(\d{1,7}(?:[ \u00a0]\d{3})*\s+[\p{L}][\p{L}'’-]{1,28})\b/gu;
  return Array.from(prompt.matchAll(match), (m) => m[1]!)
    .find((s) => !/\b(?:j|jours?|days?|eur|euros?|usd|gbp|semaines?|weeks?|heures?|hours?|mois|months?|offres?|devis|quotes?|offers?|prestataires?|propositions?|vendors?|options?|suppliers?)$/i.test(s)) ?? "";
}

export function initialLimits(offers: ParsedQuoteOffer[], prompt: string, symbol: string): QuoteLimits {
  const limit = detectDayLimit(prompt);
  return {
    maxDays: limit?.maxDays ?? Math.max(1, ...offers.map((offer) => offer.deliveryDays ?? 0)),
    filterDelay: limit !== null, strictDays: limit?.strictDays ?? false, budgetCents: detectBudget(prompt, symbol),
  };
}

export const effectiveDays = (limits: QuoteLimits) => limits.maxDays - Number(limits.strictDays);
export function limitState(limits: QuoteLimits) {
  return { $maxDays: limits.maxDays, $filterDelay: limits.filterDelay, $strictDays: limits.strictDays, $budgetCents: limits.budgetCents };
}

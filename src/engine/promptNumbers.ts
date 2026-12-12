/** Currency and quantity signals extracted from one free-form prompt. */
export type PromptCurrency = "€" | "$" | "£";

export interface PromptNumbers {
  /** Best single money candidate: first symbol-marked amount, else largest bare one. */
  amount: number | null;
  /** Every money-looking amount in prompt order (thousands separators normalised). */
  amounts: number[];
  percent: number | null;
  percentValues: number[];
  days: number | null;
  months: number | null;
  years: number | null;
  hours: number | null;
  people: number | null;
  currency: PromptCurrency | null;
  destination: string | null;
}

const NUMBER_TOKEN =
  /(?<!\w)([€$£])?\s?(\d{1,3}(?:[ \u00a0\u202f,]\d{3})+(?!\d)|\d+(?:[.,]\d{1,2})?)\s?([kK](?![a-zA-Z]))?\s?([€$£])?/g;
const PERCENT = /(\d+(?:[.,]\d+)?)\s*%/g;
const DAYS = /(\d+)[\s-]*(?:days?|jours?|nuits?|nights?)\b/i;
const MONTHS = /(\d+(?:[.,]\d+)?)[\s-]*(?:months?|mois)\b/i;
const YEARS = /(\d+(?:[.,]\d+)?)[\s-]*(?:years?|yrs?|ans?|ann[ée]es?)\b/i;
const HOURS = /(\d+(?:[.,]\d+)?)[\s-]*(?:hours?|heures?|hrs?|h)\b/i;
const PEOPLE =
  /(\d+)[\s-]*(?:people|persons?|travelers?|travellers?|voyageurs?|personnes?|guests?|adults?|pax)\b/i;
const PEOPLE_FOR = /\b(?:for|pour)\s+(\d{1,2})\b(?![\s-]*(?:days?|jours?|months?|mois|years?|yrs?|ans?|ann[ée]es?|hours?|heures?|h)\b)/i;
const UNIT_AFTER =
  /^[\s-]*(?:%|(?:days?|jours?|nuits?|nights?|months?|mois|years?|yrs?|ans?|ann[ée]es?|hours?|heures?|hrs?|h|people|persons?|travelers?|travellers?|voyageurs?|personnes?|guests?|adults?|pax)\b)/i;
const PREPOSITION_DESTINATION = /\b(?:to|in|au|en|à)\s+([\p{L}][\p{L}'’-]{1,}(?:\s+[\p{L}][\p{L}'’-]{1,})?)/iu;
const PLACE_TRIP = /\b([\p{L}][\p{L}'’-]{2,})\s+(?:trip|voyage)\b/iu;

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "for", "with", "without", "plus", "minus",
  "my", "our", "your", "their", "this", "that", "these", "those", "next", "last",
  "total", "budget", "budgets", "plan", "plans", "detail", "details", "short", "order",
  "time", "times", "month", "months", "day", "days", "year", "years", "week", "weeks",
  "save", "saving", "savings", "spend", "spending", "cost", "costs", "price", "prices",
  "rent", "rents", "buy", "buying", "home", "house", "cash", "money", "income",
  "round", "return", "road", "business", "one", "long", "family", "weekend", "solo",
  "group", "cheap", "le", "la", "les", "un", "une", "des", "du", "mon", "ma", "mes",
  "ton", "ta", "tes", "son", "sa", "ses", "ce", "cette", "ces", "mois", "jours", "ans",
  "euros", "dollars",
]);

/** Normalises `4 500`, `4,500`, `4.5` and `450k` into one finite number. */
export function parseLooseNumber(raw: string, kilo = false): number {
  const spaced = raw.replace(/[\s\u00a0]/g, "");
  const commas = spaced.match(/,/g)?.length ?? 0;
  let normalized = spaced;
  if (commas > 1) normalized = spaced.replace(/,/g, "");
  else if (commas === 1) {
    const [left = "", right = ""] = spaced.split(",");
    normalized = right.length === 3 && left.length <= 3 ? `${left}${right}` : `${left}.${right}`;
  }
  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value)) return 0;
  return kilo ? value * 1000 : value;
}

function firstMatch(rx: RegExp, text: string): number | null {
  const match = rx.exec(text);
  if (!match?.[1]) return null;
  const value = Number.parseFloat(match[1].replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

function titleCase(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

function usablePlace(raw: string | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(/\s+/)[0] ?? "";
  if (first.length < 3) return null;
  if (STOPWORDS.has(first.toLowerCase())) return null;
  return titleCase(raw.trim());
}

function readDestination(prompt: string): string | null {
  const preposition = PREPOSITION_DESTINATION.exec(prompt);
  const afterPreposition = usablePlace(preposition?.[1]);
  if (afterPreposition) return afterPreposition;
  const placeTrip = PLACE_TRIP.exec(prompt);
  return usablePlace(placeTrip?.[1]);
}

/**
 * Reads budget, rate, time and party-size signals from English or French
 * prompts. Every value is optional; malformed numbers never throw.
 */
export function parsePromptNumbers(prompt: string): PromptNumbers {
  const text = prompt.trim();
  const symbol = /[€$£]/.exec(text)?.[0];
  const percentValues = Array.from(text.matchAll(PERCENT), (match) =>
    Number.parseFloat((match[1] ?? "").replace(",", ".")),
  ).filter((value) => Number.isFinite(value));

  const amounts: number[] = [];
  let firstLabeled: number | null = null;
  for (const match of text.matchAll(NUMBER_TOKEN)) {
    const raw = match[2] ?? "";
    if (raw.length === 0) continue;
    const kilo = match[3] !== undefined;
    const labeled = match[1] !== undefined || match[4] !== undefined;
    const end = (match.index ?? 0) + match[0].length;
    const after = text.slice(end);
    if (!labeled && UNIT_AFTER.test(after)) continue;
    const value = parseLooseNumber(raw, kilo);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (!labeled && value < 100) continue;
    amounts.push(value);
    if (labeled && firstLabeled === null) firstLabeled = value;
  }

  const bare = amounts.filter((value) => value >= 100);
  const largestBare = bare.length > 0 ? Math.max(...bare) : null;
  const currency = symbol === "€" || symbol === "$" || symbol === "£" ? symbol : null;

  return {
    amount: firstLabeled ?? largestBare,
    amounts,
    percent: percentValues[0] ?? null,
    percentValues,
    days: firstMatch(DAYS, text),
    months: firstMatch(MONTHS, text),
    years: firstMatch(YEARS, text),
    hours: firstMatch(HOURS, text),
    people: firstMatch(PEOPLE, text) ?? firstMatch(PEOPLE_FOR, text),
    currency,
    destination: readDestination(text),
  };
}

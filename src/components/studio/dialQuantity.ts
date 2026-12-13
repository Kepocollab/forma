// Only explicit quantities or standalone bare numbers, never an address, date, or identifier.
// The token keeps its exact range: a dial turn must not replace a repeated number elsewhere.
export type DialQuantity = {
  phrase: string;
  from: number;
  to: number;
  label: string;
  number: string;
  units: number;
  scale: number;
  max: number;
  ink: "steel" | "amber" | "iris" | "teal";
};

const candidate = /(?:[€$£][ \u00a0\u202f]?)?(?:\d{1,3}(?:[ ,\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d{1,2})?/gu;
const length = "km/h|m/s|(?:mm|cm|km|m)[²³]?|mi|miles?|mph|inches|feet|px|pixels?";
const mass = "mg|g|kg|ml|cl|dl|l|lbs?|oz|grammes?|grams?|litres?|liters?";
const duration = "ms|s|sec(?:ond(?:e)?s?)?|min(?:utes?)?|h|heures?|hours?|hrs?|jours?|days?|semaines?|weeks?|mois|months?|ans?|years?";
const count = "places?|personnes?|people|guests?|invités?|images?|photos?|frames?|pages?|parts?|pieces?|pièces?|unités?|units?";
const suffix = new RegExp('^[ \\u00a0\\u202f]?(?:' + [duration, length, mass, count, "€|£|\\$|%|°[CF]|EUR|USD|GBP|euros?|dollars?"].join("|") + ')(?![\\p{L}\\p{N}_/])', "iu");
const time = new RegExp('^(?:' + duration + ')$', "iu");

function quantityAt(phrase: string, match: RegExpMatchArray): DialQuantity | undefined {
  const from = match.index ?? 0;
  const token = match[0];
  const before = phrase.slice(0, from);
  const after = phrase.slice(from + token.length);
  if (
    /(?:[\p{L}\d²³⁴_+−/–—#@-]|[\d.,][.,:]|\d[ \u00a0\u202f]+|[−+-]\s+|(?:n°|no\.?|réf\.?|ref\.?)\s*)$/iu.test(before) ||
    /^(?:[\d_\p{L}]*\d|[.,:/\-–—]\d|\s+\d)/u.test(after)
  ) {
    return;
  }
  const prefix = /^[€$£]\s?/u.exec(token)?.[0] ?? "";
  const unit = prefix ? "" : suffix.exec(after)?.[0];
  if (prefix && /^[\p{L}_]/u.test(after)) return;
  if (!prefix && !unit) {
    if (/^[\p{L}_]/u.test(after)) return;
    if (/^[ \u00a0\u202f]?(?:%|°|m[²³⁴]|[\p{L}_]+[²³⁴/])/iu.test(after)) return;
  }

  const number = token.slice(prefix.length);
  const label = token + (unit ?? "");
  const decimals = /[.,](\d{1,2})$/u.exec(number)?.[1] ?? "";
  if (/^0\d/.test(number) || (!prefix && /^\d{1,3},\d{3}$/.test(number))) return;
  const scale = 10 ** decimals.length;
  const units = Number(number.replace(/\D/g, ""));
  const max = (label.endsWith("%") ? 100 : 999999) * scale;
  if (!Number.isSafeInteger(units) || units > max) return;
  const ink = prefix || /€|£|\$|eur|dollar|usd|gbp/i.test(label)
    ? "steel"
    : time.test(unit?.trim() ?? "")
      ? "amber"
      : /\b(?:images?|frames?|px|photos?)$/i.test(label)
        ? "iris"
        : "teal";
  return { phrase, from, to: from + label.length, number, label, scale, units, max, ink };
}

export function dialQuantity(phrase: string, caret?: number): DialQuantity | undefined {
  let last: DialQuantity | undefined;
  for (const match of phrase.matchAll(candidate)) {
    const q = quantityAt(phrase, match);
    if (!q) continue;
    if (caret !== undefined && q.from <= caret && caret <= q.to) return q;
    if (!last || caret === undefined || q.from < caret) last = q;
  }
  return last;
}

export function turnQuantity(phrase: string, q: DialQuantity | undefined, ticks: number): string {
  if (!q || phrase !== q.phrase || !Number.isSafeInteger(ticks)) return phrase;
  const units = Math.max(0, Math.min(q.max, q.units + ticks));
  if (units === q.units) return phrase;
  const precision = q.scale === 100 ? 2 : q.scale === 10 ? 1 : 0;
  const point = precision ? q.number.at(-precision - 1) ?? "." : "";
  const separator = /[ ,\u00a0\u202f](?=\d{3}(?:[ .,]|$))/.exec(q.number)?.[0];
  const whole = String(Math.floor(units / q.scale)).replace(/\B(?=(\d{3})+(?!\d))/g, separator ?? "");
  const fraction = precision ? point + String(units % q.scale).padStart(precision, "0") : "";
  const text = phrase.slice(0, q.from) + q.label.replace(q.number, whole + fraction) + phrase.slice(q.to);
  return text.length <= 2000 ? text : phrase;
}

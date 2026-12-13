import { convertMeasure, measureMagnitude, monetary, recognizedMeasureUnit } from "./measurementUnits";

type MeasuredText = { value: number; unit: string };
type ConversionCheck = "equivalent" | "wrong" | "unverified" | "other";

const spaces = " \u00a0\u2009\u202f";
const integer = `(?:[1-9][0-9]{0,2}(?:[${spaces}][0-9]{3})+|0|[1-9][0-9]*)`;
const number = `[+−-]?${integer}(?:[.,][0-9]+)?`;
const suffix = new RegExp(`^(${number})[${spaces}]*(.+)$`, "u");
const prefix = new RegExp(`^([^0-9+−-]+?)[${spaces}]*(${number})$`, "u");
const signedPrefix = new RegExp(`^([+−-])([^0-9+−-]+?)[${spaces}]*(${integer}(?:[.,][0-9]+)?)$`, "u");
const ambiguousCurrency = /^(?:[$¥]|dollars?)$/iu;

function scalar(raw: string) {
  const [whole = "", fraction = ""] = raw.replace(/^[+−-]/u, "").split(/[.,]/u);
  // SI grouping uses spaces; a lone 3-digit tail could otherwise be a decimal or imported grouping.
  if (fraction.length === 3 && /^[1-9][0-9]{0,2}$/u.test(whole)) return null;
  const digits = whole.replace(/\s/gu, "") + fraction;
  if (fraction.length > 20 || digits.replace(/^0+|0+$/gu, "").length > 17) return null;
  const value = Number(raw.replace(/\s/gu, "").replace(",", ".").replace("−", "-"));
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value || 0 : null;
}

function fieldUnit(raw: string): string | undefined {
  const unit = raw.trim();
  return ambiguousCurrency.test(unit) ? undefined : recognizedMeasureUnit(unit);
}

function quantity(raw: string, name: string, currencyPrefix = false): MeasuredText | null {
  const unit = fieldUnit(name);
  if (!unit || (currencyPrefix && !monetary(unit))) return null;
  const value = scalar(raw);
  return value === null ? null : { value, unit };
}

/** A whole field consisting only of one number and one supported, unambiguous unit. */
export function parseMeasuredText(text: string): MeasuredText | null {
  if (text.length > 96 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(text)) return null;
  const trimmed = text.trim();
  const after = suffix.exec(trimmed);
  if (after?.[1] && after[2]) return quantity(after[1], after[2]);
  const before = prefix.exec(trimmed);
  if (before?.[1] && before[2]) return quantity(before[2], before[1], true);
  const signed = signedPrefix.exec(trimmed);
  return signed?.[1] && signed[2] && signed[3] ? quantity(signed[1] + signed[3], signed[2], true) : null;
}

/** Comparable only within the same family. Never compare two different currencies. */
export function normalizeMeasuredText(text: string): { family: string; value: number } | null {
  const parsed = parseMeasuredText(text);
  return parsed ? measureMagnitude(parsed.value, parsed.unit) : null;
}

const preamble = /^(?:(?:please|stp|svp)[, ]+|(?:can you|could you|would you|peux-tu|pouvez-vous|pourrais-tu|je voudrais que tu|j['’]aimerais que tu)\s+)/iu;
const politeEnd = /[, ]+(?:please|stp|svp|s['’]il (?:te|vous) pla[iî]t)$/iu;
const explicitVerb = /^(?:convert(?:is|ir|issez|isses)?|conversion)(?:\s+|$)/iu;
const displayVerb = /^(?:le |la |les |l['’])?(?:show|display|affiche|afficher|mets|mettre|passe|passer|exprime|exprimer|donne-moi|what(?:['’]s| is)|combien (?:fait|vaut))\s+/iu;
const temperatureInterval = /\b(?:difference|interval(?:le)?|delta|ecart|variation|rise|drop)\b/u;
const textTarget = /^(?:(?:(?:a|an|un|une|du) )?(?:headline|title|caption|summary|note|paragraph|titre|libelle|resume|legende|texte|paragraphe)|english|french|francais|anglais|words|lettres)$/u;
const quantityLike = /[0-9][\s\p{L}°%€$¥£.,]/u;
const foldWords = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
const possibleSymbol = (text: string) =>
  ambiguousCurrency.test(text) || Boolean(fieldUnit(text.toLowerCase()) ?? fieldUnit(text.toUpperCase()));
function writtenInterval(unit: string) {
  return unit === "°C" || unit === "°F" || unit === "K" ? "Δ" + unit : unit;
}

function unquote(text: string) {
  return text.trim().replace(/^"(.+)"$|^«(.+)»$|^“(.+)”$/u, "$1$2$3").trim();
}

function requestedFieldConversion(instruction: string) {
  const clean = instruction.trim().replace(/\s+/gu, " ").replace(/[.!?]+$/u, "").trim()
    .replace(preamble, "").replace(preamble, "").replace(politeEnd, "");
  const explicit = explicitVerb.exec(clean);
  const verb = explicit ?? displayVerb.exec(clean);
  const body = verb ? clean.slice(verb[0].length) : clean;
  const rateMarker = /\s+(?:at(?: the rate of)?|au taux de)\s+/iu.exec(body);
  const main = rateMarker ? body.slice(0, rateMarker.index) : body;
  const rate = rateMarker ? body.slice(rateMarker.index + rateMarker[0].length) : undefined;
  const markers = [...main.matchAll(/(?:^|\s)(?:to|into|in|en|vers|à)\s+/giu)];
  const delimiter = markers.at(-1);
  const left = delimiter ? main.slice(0, delimiter.index).trim() : "";
  const rawUnit = delimiter ? unquote(main.slice((delimiter.index ?? 0) + delimiter[0].length)) : "";
  const compact = delimiter && (!left || fieldUnit(unquote(left)) || parseMeasuredText(unquote(left)));
  if (!verb && !compact) return null;
  return { explicit: Boolean(explicit), rawUnit, left, rate };
}

function confirmsSource(left: string, input: MeasuredText, delta: boolean) {
  const from = /(?:^|\s)(from|depuis|de)\s+(.+)$/iu.exec(left);
  const direct = left.replace(/^(?:the|this|that|these|ce|cet|cette|ces|le|la|les)\s+/iu, "");
  const candidate = unquote(from?.[2] && !/^[0-9+−€£$¥-]/u.test(direct) ? from[2] : direct);
  const matches = (unit: string) => (delta ? writtenInterval(unit) : unit) === input.unit;
  const quantity = parseMeasuredText(candidate);
  if (quantity) return matches(quantity.unit) && quantity.value === input.value;
  const unit = fieldUnit(candidate);
  if (unit) return matches(unit);
  // A named French field ("le poids de farine") is not necessarily a "from unit" clause.
  const isFieldLabel = from && from.index > 0 && from[1]?.toLowerCase() === "de" &&
    /^[\p{L}'’ -]+$/u.test(candidate) && !possibleSymbol(candidate);
  return !possibleSymbol(candidate) && (!from || Boolean(isFieldLabel)) && !/^[0-9+−€£$¥-]/u.test(candidate);
}

function explicitRate(raw: string, from: string, to: string): number | undefined {
  const rate = /^1\s+([^=]+?)\s*=\s*(.+)$/u.exec(raw);
  if (!rate?.[1] || !rate[2] || fieldUnit(rate[1]) !== from) return undefined;
  const quote = parseMeasuredText(rate[2]);
  return quote && quote.unit === to && quote.value > 0 ? quote.value : undefined;
}

/** Checks only a conversion of the selected field, not other kinds of edits. */
export function singleConversion(value: string, instruction: string, answer: string): ConversionCheck {
  const request = requestedFieldConversion(instruction);
  if (!request) return "other";
  const input = parseMeasuredText(value);
  const { rawUnit, left, rate } = request;
  const unit = fieldUnit(rawUnit);
  if (!unit) {
    if (textTarget.test(foldWords(rawUnit))) return "other";
    return (request.explicit || possibleSymbol(rawUnit)) && (input || quantityLike.test(value)) ? "unverified" : "other";
  }
  const magnitude = input ? measureMagnitude(input.value, input.unit) : null;
  if (!input || !magnitude) return "unverified";
  // An interval needs to be explicit in both the stored measurement and the result.
  const delta = temperatureInterval.test(foldWords(left)) &&
    (magnitude.family === "temperature" || magnitude.family === "temperature difference");
  if (delta && magnitude.family === "temperature") return "unverified";
  const target = delta ? writtenInterval(unit) : unit;
  if (!confirmsSource(left, input, delta)) return "unverified";
  const foreign = input.unit !== target && monetary(input.unit) && monetary(target);
  const fx = rate === undefined ? undefined : explicitRate(rate, input.unit, target);
  if ((foreign && fx === undefined) || (!foreign && rate !== undefined)) return "unverified";
  const expected = convertMeasure(input.value, input.unit, target, fx);
  if (expected === undefined) return "unverified";
  const result = parseMeasuredText(answer);
  if (!result || !measureMagnitude(result.value, result.unit)) return "unverified";
  if (result.unit !== target) return "wrong";
  const numericalNoise = 8 * Number.EPSILON * Math.max(Math.abs(expected), Math.abs(result.value));
  if (Math.abs(expected - result.value) <= numericalNoise) return "equivalent";
  // An offset can magnify cancellation close to 0. Require exact agreement in the original unit
  // rather than widening the tolerance for all small values.
  const roundTrip = magnitude.family === "temperature" && expected !== 0 &&
    Math.sign(expected) === Math.sign(result.value) && convertMeasure(result.value, target, input.unit) === input.value;
  return roundTrip ? "equivalent" : "wrong";
}

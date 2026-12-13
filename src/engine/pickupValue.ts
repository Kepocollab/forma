import { parseMeasuredText, singleConversion } from "./measuredText";
import { measureMagnitude, monetary } from "./measurementUnits";

export type PickupResult =
  | { ok: true; value: string; converted: boolean }
  | { ok: false; reason: "incompatible" | "unclear" | "same" };

type Kind =
  | { kind: "empty" | "unclear" | "number" | "text" }
  | { kind: "measure"; unit: string; family: string; number: string };
type Ratio = readonly [bigint, bigint];
type Linear = { factor: Ratio; offset: Ratio };

const unsafe = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u;
const formulaOrReference = /^(?:[=@#]|[+−-](?=\s*[^\s\d])|(?:(?:id|sku|code|réf\.?|ref\.?|n[°º])\s*[:#_-]?\s*)[\p{L}\d_-]*\d)/iu;
const bareFormula = /^(?:SUM|SOMME|AVG|AVERAGE|MOYENNE|MAX|MIN|COUNT|NB|ROUND|ARRONDI|IF|SI|ABS)\s*\(.*\)$/iu;
const numberLead = /^[+−-]?[\d.,\p{Sc}∞]/u;
const idLike = /^(?=[\p{L}\d_-]*\p{L})(?=[\p{L}\d_-]*\d)[\p{L}\d_-]+$/u;
const writtenDate = /^(?:(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|lun(?:di)?|mar(?:di)?|mer(?:credi)?|jeu(?:di)?|ven(?:dredi)?|sam(?:edi)?|dim(?:anche)?)\.?,?\s+)?(?:janv(?:ier)?|févr(?:ier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|août|sept(?:embre)?|oct(?:obre)?|nov(?:embre)?|déc(?:embre)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(?:\d{2,4}|\d{1,2},?\s+\d{4})$/iu;

function classify(raw: string): Kind {
  if (unsafe.test(raw)) return { kind: "unclear" };
  const value = raw.trim();
  if (!value) return { kind: "empty" };
  const measured = parseMeasuredText(value);
  if (measured) {
    const magnitude = measureMagnitude(measured.value, measured.unit);
    const number = /^[+−-]?[0-9](?:[0-9.,\s]*[0-9])?/u.exec(value)?.[0];
    return magnitude && (number || monetary(measured.unit))
      ? { kind: "measure", unit: measured.unit, family: magnitude.family, number: number ?? "" }
      : { kind: "unclear" };
  }
  // The existing parser supplies the same locale and precision checks for an unadorned number.
  // The sentinel is used only for a match; it is never part of the copied text.
  if (parseMeasuredText(value + " %")?.unit === "%") return { kind: "number" };
  if (numberLead.test(value) || formulaOrReference.test(value) || idLike.test(value) ||
      writtenDate.test(value) || bareFormula.test(value) || /^(?:NaN|Infinity)$/u.test(value)) return { kind: "unclear" };
  return { kind: "text" };
}

function decimal(raw: string): Ratio | undefined {
  const clean = raw.replace(/\s/gu, "").replace("−", "-").replace(",", ".");
  const parts = /^([+-]?)([0-9]+)(?:\.([0-9]+))?$/u.exec(clean);
  if (!parts?.[2]) return;
  const tail = parts[3] ?? "";
  const magnitude = BigInt(parts[2] + tail);
  return [parts[1] === "-" ? -magnitude : magnitude, 10n ** BigInt(tail.length)];
}

const add = ([a, b]: Ratio, [c, d]: Ratio): Ratio => [a * d + c * b, b * d];
const subtract = (a: Ratio, [c, d]: Ratio): Ratio => add(a, [-c, d]);
const multiply = ([a, b]: Ratio, [c, d]: Ratio): Ratio => [a * c, b * d];
const divide = (a: Ratio, [c, d]: Ratio): Ratio => multiply(a, [d, c]);
const noOffset: Ratio = [0n, 1n];

function basis(unit: string): Linear | undefined {
  // The regular scale is already in measurementUnits. Only these non-decimal
  // or affine bases need to be expressed exactly instead of as binary floats.
  if (unit === "°F") return { factor: [5n, 9n], offset: [-160n, 9n] };
  if (unit === "Δ°F") return { factor: [5n, 9n], offset: noOffset };
  if (unit === "K") return { factor: [1n, 1n], offset: [-27315n, 100n] };
  const normalized = measureMagnitude(1, unit);
  const factor = normalized && decimal(String(normalized.value));
  return factor ? { factor, offset: noOffset } : undefined;
}

function gcd(a: bigint, b: bigint) {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** Produce a finite, canonical decimal or no leading/trailing approximation. */
function printExact([numerator, denominator]: Ratio, lang: "fr" | "en"): string | undefined {
  if (denominator <= 0n) return;
  const magnitude = numerator < 0n ? -numerator : numerator;
  const reduced = gcd(magnitude, denominator);
  const exactDenominator = denominator / reduced;
  let precision = 0, scale = 1n;
  while (scale % exactDenominator !== 0n) {
    if (++precision > 20) return; // Repeating decimal or outside the established parser's precision.
    scale *= 10n;
  }
  const digits = (magnitude * scale / denominator).toString().padStart(precision + 1, "0");
  const sign = numerator < 0n ? "-" : "";
  if (!precision) return sign + digits;
  const whole = digits.slice(0, -precision), tail = digits.slice(-precision);
  // 1,234/1.234 is ambiguous when a table may contain both French and English.
  const fraction = precision === 3 && /^[1-9][0-9]{0,2}$/u.test(whole) ? tail + "0" : tail;
  return sign + whole + (lang === "fr" ? "," : ".") + fraction;
}

function convertedValue(measure: Extract<Kind, { kind: "measure" }>, targetUnit: string, lang: "fr" | "en") {
  const start = decimal(measure.number), from = basis(measure.unit), to = basis(targetUnit);
  if (!start || !from || !to) return;
  const base = add(multiply(start, from.factor), from.offset);
  const local = divide(subtract(base, to.offset), to.factor);
  const exact = printExact(local, lang);
  return exact === undefined ? undefined : exact + " " + targetUnit;
}

const refuse = (reason: "incompatible" | "unclear" | "same"): PickupResult => ({ ok: false, reason });
const finish = (value: string, target: string, converted = false): PickupResult =>
  value === target ? refuse("same") : { ok: true, value, converted };

/** Deliberate local replacement of a single editable text value; no implicit conversion or I/O. */
export function pickupValue(source: string, target: string, lang: "fr" | "en"): PickupResult {
  const from = classify(source), to = classify(target);
  if (from.kind === "unclear" || from.kind === "empty" || to.kind === "unclear") return refuse("unclear");
  if (to.kind === "empty") return finish(source, target);
  if (from.kind === "measure" && to.kind === "measure") {
    if (from.unit === to.unit) return finish(source, target);
    if (monetary(from.unit) && monetary(to.unit)) return refuse("unclear");
    if (from.family !== to.family) return refuse("incompatible");
    const output = convertedValue(from, to.unit, lang);
    return output && singleConversion(source, "Convert to " + to.unit, output) === "equivalent"
      ? finish(output, target, true) : refuse("unclear");
  }
  if (from.kind === "measure" && to.kind === "number" || from.kind === "number" && to.kind === "measure")
    return refuse("unclear"); // A bare number neither acquires nor discards a unit.
  return from.kind === to.kind ? finish(source, target) : refuse("incompatible");
}

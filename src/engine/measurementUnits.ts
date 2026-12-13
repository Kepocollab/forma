type Scale = { family: string; factor: number; offset: number };
const scale = new Map<string, Scale>();
const aliases = new Map<string, string>();
const symbols = new Map<string, string>();
const names = new Map<string, string>();
const protectedCasing = new Set<string>();

const unitSpace = (unit: string) => unit.normalize("NFC").trim().replace(/\s+/gu, " ");
const unitText = (unit: string) => unitSpace(unit).toLowerCase();
const plain = (text: string) => unitText(text).normalize("NFD").replace(/\p{Diacritic}/gu, "");

function measure(id: string, family: string, factor: number, alternate: string[], offset = 0, strict = false) {
  scale.set(id, { family, factor, offset });
  for (const alias of [id, ...alternate]) {
    const symbol = unitSpace(alias);
    const name = plain(alias);
    const spelled = /^\p{L}+(?: \p{L}+)*$/u.test(name) && name.length > 3;
    aliases.set(unitText(alias), id);
    if (spelled) names.set(name, id);
    else {
      symbols.set(symbol, id);
      if (strict) protectedCasing.add(unitText(symbol));
    }
  }
}

export const measurementName = (name: string) => plain(name).replace(/^["«“]|["»”]$/gu, "").trim();

measure("kg", "mass", 1, ["kilogram", "kilograms", "kilogramme", "kilogrammes"]);
measure("g", "mass", 0.001, ["gram", "grams", "gramme", "grammes"]);
measure("lb", "mass", 0.45359237, ["lbs", "pound", "pounds", "livre", "livres"]);
measure("oz", "mass", 0.028349523125, ["ounce", "ounces", "once", "onces"]);
measure("h", "duration", 3600, ["hour", "hours", "hr", "hrs", "heure", "heures"]);
measure("min", "duration", 60, ["minute", "minutes", "mins"]);
measure("s", "duration", 1, ["second", "seconds", "sec", "seconde", "secondes"]);
measure("ms", "duration", 0.001, ["millisecond", "milliseconds", "milliseconde", "millisecondes"], 0, true);
measure("d", "duration", 86400, ["day", "days", "j", "jour", "jours"]);
measure("wk", "duration", 604800, ["week", "weeks", "semaine", "semaines"]);
measure("m", "length", 1, ["metre", "metres", "mètre", "mètres", "meter", "meters"]);
measure("km", "length", 1000, ["kilometre", "kilometres", "kilomètre", "kilomètres", "kilometer", "kilometers"]);
measure("cm", "length", 0.01, ["centimetre", "centimetres", "centimètre", "centimètres", "centimeter", "centimeters"]);
measure("mi", "length", 1609.344, ["mile", "miles"]);
measure("mm", "length", 0.001, ["millimetre", "millimetres", "millimètre", "millimètres", "millimeter", "millimeters"], 0, true);
measure("L", "volume", 1, ["l", "litre", "litres", "liter", "liters"], 0, true);
measure("cL", "volume", 0.01, ["cl", "centilitre", "centilitres", "centiliter", "centiliters"], 0, true);
measure("mL", "volume", 0.001, ["ml", "millilitre", "millilitres", "milliliter", "milliliters"], 0, true);
measure("°C", "temperature", 1, ["celsius", "deg c", "degree celsius", "degrees celsius", "degrés celsius"]);
measure("°F", "temperature", 5 / 9, ["fahrenheit", "deg f", "degree fahrenheit", "degrees fahrenheit", "degrés fahrenheit"], -32 * 5 / 9);
measure("K", "temperature", 1, ["kelvin", "kelvins"], -273.15);
measure("Δ°C", "temperature difference", 1, ["delta celsius", "écart celsius"]);
measure("Δ°F", "temperature difference", 5 / 9, ["delta fahrenheit", "écart fahrenheit"]);
measure("ΔK", "temperature difference", 1, ["delta kelvin", "écart kelvin"], 0, true);
for (const [currency, names] of [
  ["EUR", ["€", "euro", "euros"]], ["USD", ["$", "us$", "dollar", "dollars", "us dollar", "us dollars"]],
  ["GBP", ["£", "pound sterling", "pounds sterling"]], ["CAD", ["ca$", "c$", "canadian dollar", "canadian dollars"]],
  ["JPY", ["¥", "yen"]], ["CHF", ["swiss franc", "swiss francs", "franc suisse", "francs suisses"]],
] as const) measure(currency, "currency", 1, [...names]);
measure("%", "percentage", 1, ["percent", "pour cent"]);

export function unitKey(unit: string) {
  const key = unitText(unit);
  if (protectedCasing.has(key)) return symbols.get(unitSpace(unit)) ?? unit.trim().normalize("NFC");
  return aliases.get(key) ?? unit.trim().normalize("NFC");
}

// As in the SI Brochure, a symbol's case matters, even when a spelled name's case does not.
export function recognizedMeasureUnit(raw: string): string | undefined {
  return symbols.get(unitSpace(raw)) ?? names.get(plain(raw));
}
export function monetary(unit: string) { return scale.get(unitKey(unit))?.family === "currency"; }
export type MeasureUnit = { unit: string; qualifier: string };
export function displayedMeasure(prefix: string, suffix: string): MeasureUnit {
  const a = unitKey(prefix), b = unitKey(suffix);
  if (!a || scale.has(a)) return { unit: a || b, qualifier: a ? b : "" };
  return { unit: b, qualifier: a };
}

// NIST SP 811, Appendix B.9: an absolute temperature and an interval are different quantities.
const absoluteZeros = new Map([["°C", -273.15], ["°F", -459.67], ["K", 0]]);
function baseMeasure(value: number, unit: string, spec: Scale): number | undefined {
  const zero = absoluteZeros.get(unit);
  if (!Number.isFinite(value) || (zero !== undefined && value < zero)) return undefined;
  if (value === zero) return -273.15;
  const base = unit === "°F" ? (value - 32) / 1.8 : value * spec.factor + spec.offset;
  return Number.isFinite(base) ? base : undefined;
}

export function measureMagnitude(value: number, unit: string): { family: string; value: number } | null {
  const spec = scale.get(unit);
  if (!spec) return null;
  const normalized = baseMeasure(value, unit, spec);
  if (normalized === undefined) return null;
  return { family: spec.family === "currency" ? "currency:" + unit : spec.family, value: normalized };
}

export function convertMeasure(value: number, from: string, to: string, rate?: number): number | undefined {
  const idFrom = unitKey(from), idTo = unitKey(to);
  if (idFrom === idTo) return value;
  const a = scale.get(idFrom), b = scale.get(idTo);
  if (!a || !b || a.family !== b.family) return undefined;
  if (a.family === "currency") {
    const next = value * (rate ?? 0);
    return rate !== undefined && rate > 0 && Number.isFinite(next) ? next : undefined;
  }
  const base = baseMeasure(value, idFrom, a);
  if (base === undefined) return undefined;
  let next: number;
  if (idFrom === "°F" && idTo === "K") next = (value + 459.67) / 1.8;
  else if (idFrom === "K" && idTo === "°F") next = value * 1.8 - 459.67;
  else if (idTo === "°F") next = value * 1.8 + 32;
  else next = (base - b.offset) / b.factor;
  return Number.isFinite(next) ? next : undefined;
}

export type MeasureConversion = { label: string; from?: string; to: string; rate?: number };
export function measurementConversion(instruction: string): MeasureConversion | null {
  const command = instruction.trim().replace(/[.!?]$/u, "");
  const match = /^(?:please\s+|stp\s+)?(?:(?:convert|convertis|convertir)\s+(.+?)(?:\s+(?:from|de)\s+(.+?))?\s+(?:to|en)\s+(.+?)|(?:show|display|affiche|afficher)\s+(.+?)\s+(?:in|en)\s+(.+?))(?:\s+(?:at|au taux de)\s+1\s+(\S+)\s*=\s*(\d+(?:[.,]\d+)?)\s+(\S+))?$/iu.exec(command);
  if (!match) return null;
  const label = measurementName((match[1] ?? match[4] ?? "").replace(/^(?:the|le|la|les)\s+/iu, ""));
  const from = match[2] ? unitKey(match[2]) : undefined;
  const to = unitKey(match[3] ?? match[5] ?? "");
  if (!label || !scale.has(to) || (from && !scale.has(from))) return null;
  const rate = match[7] && match[8] && match[6] && from && monetary(from) && monetary(to) &&
    unitKey(match[6]) === from && unitKey(match[8]) === to ? Number(match[7].replace(",", ".")) : undefined;
  return { label, from, to, rate };
}

export function requestedCalculation(instruction: string | undefined, label: string) {
  if (!instruction) return false;
  const match = /^(?:(?:please|stp)\s+)?(?:(?:change|update|fix)\s+(?:the\s+)?(?:formula|calculation)\s+(?:of|for)|(?:modifie|corrige|change)\s+(?:la formule|le calcul)\s+(?:de|pour))\s+(.+?)(?:\s+(?:to|so it|pour|afin de)\s+|[.:=])/iu.exec(instruction);
  if (!match?.[1]) return false;
  return measurementName(match[1]) === measurementName(label);
}

export function currencyRelabelRequest(instruction: string) {
  const match = /^(?:relabel (?:all )?(?:amounts|prices) (?:in|to|as) (.+?) without converting|(?:libelle|affiche) (?:les|tous les) montants en (.+?) sans (?:les )?convertir)[.!?]?$/iu.exec(instruction.trim());
  const unit = unitKey(match?.[1] ?? match?.[2] ?? "");
  return monetary(unit) ? unit : null;
}

import { measureValue, printMeasurement, type Grid, type Measure, type EvidenceLanguage } from "./evidenceMath";
import { labelAliases, normalizeText } from "./evidenceTerms";

const MONEY = [["€", "eur", "euros", "euro"], ["$", "usd", "dollars", "dollar"], ["£", "gbp"], ["¥", "jpy"]];
const UNITS = [
  ...MONEY,
  ["min", "minutes", "minute", "mins"], ["h", "hour", "hours", "heures", "heure", "hr", "hrs"],
  ["s", "sec", "seconds", "second", "secondes", "seconde"], ["ms", "milliseconds", "millisecondes"],
  ["j", "jours", "jour", "day", "days"],
];

function fold(text: string) {
  return normalizeText(text).toLowerCase();
}

function prefix(text: string, choices: string[], currency = false) {
  return choices.find(value => value && text.slice(0, value.length).toLowerCase() === value &&
    (text.length === value.length || /^[\s,;:=·–—]/u.test(text.slice(value.length)) ||
      (currency && /^[-+−\d]/.test(text.slice(value.length)))));
}

function remainder(text: string, word: string) {
  return text.slice(word.length).replace(/^\s*(?:[:=·–—]\s*)?/, "");
}

interface Reading { option: number; raw: string; value: number }

/** Accept a complete message for one row. Every value must name its option
 * and use the exact same unit. No free text, ranges or implicit conversions. */
function readMeasurements(text: string, names: string[], row: Measure, lang: EvidenceLanguage): Reading[] | null {
  const labels = labelAliases(row.label);
  const unit = fold(row.unit);
  const units = UNITS.find(group => group.includes(unit)) ?? [unit];
  const allowPrefix = MONEY.includes(units);
  const keys = names.map(fold);
  if (new Set(keys).size !== names.length) return null;
  const ordered = [...keys].sort((a, b) => b.length - a.length);
  const title = prefix(text, labels);
  let rest = title ? remainder(text, title) : text;
  const readings: Reading[] = [];
  while (rest && readings.length < names.length) {
    const name = prefix(rest, ordered);
    if (!name) return null;
    const option = keys.indexOf(name);
    if (readings.some(entry => entry.option === option)) return null;
    rest = remainder(rest, name);
    const localTitle = prefix(rest, labels);
    if (!localTitle && !title && !readings.length) return null;
    if (localTitle) rest = remainder(rest, localTitle);
    rest = rest.replace(/^(?:is|takes|prend|est de|est à|à|en|at)\s+/iu, "");
    const before = allowPrefix && prefix(rest, units, true);
    if (before) rest = rest.slice(before.length).trimStart();
    const raw = /^[-+−]?\d(?:[\d,. ]*\d)?/.exec(rest)?.[0];
    if (!raw || raw.length > 24) return null;
    const value = measureValue(raw, lang, row.label);
    if (value === null) return null;
    rest = rest.slice(raw.length).replace(/^ +/, "");
    if (!before) {
      const after = prefix(rest, units);
      if (!after) return null;
      if (!UNITS.includes(units) && !rest.startsWith(normalizeText(row.unit))) return null;
      rest = rest.slice(after.length);
    }
    readings.push({ option, raw, value });
    if (!rest) break;
    const join = /^\s*(?:[,;\n]\s*(?:(?:et|and)\s+)?|(?:et|and)\s+)/iu.exec(rest);
    if (!join) return null;
    rest = rest.slice(join[0].length);
    if (!rest) return null;
  }
  return !rest && readings.length ? readings : null;
}

function availableUnits(row: Measure) {
  if (row.unit.trim()) return [row.unit];
  // A currency may be supplied for a blank price row. Never relabel a
  // measurement or limit which has already been entered without a unit.
  const label = labelAliases(row.label)[0];
  if (!["price", "monthly cost"].includes(label ?? "") || row.limit.trim() || row.values.some(v => v.trim())) return [];
  return MONEY.map(group => group[0]!);
}

export function evidenceUpdate(prompt: string, grid: Grid, lang: EvidenceLanguage) {
  const text = normalizeText(prompt).replace(/\s*[.!]$/, "");
  if (!text || text.length > 4000) return null;
  const matching = grid.rows.flatMap((row, i) => availableUnits(row).flatMap(unit => {
    const entries = readMeasurements(text, grid.names, { ...row, unit }, lang);
    return entries ? [{ row, i, entries, unit }] : [];
  }));
  if (matching.length !== 1) return null;
  const { row, i, entries, unit } = matching[0]!;
  const values = [...row.values];
  const changed: string[] = [];
  for (const { option, raw, value } of entries) {
    const previous = measureValue(values[option] ?? "", lang, row.label);
    if (previous === value) continue;
    values[option] = raw;
    const from = previous === null ? "" : printMeasurement(previous, unit, lang) + " → ";
    changed.push(grid.names[option] + " " + from + printMeasurement(value, unit, lang));
  }
  if (!changed.length) return null;
  const rows = grid.rows.map((item, index) => i === index ? { ...row, unit, values } : item);
  return { next: { ...grid, rows }, summary: [row.label, ...changed].join(" · ") };
}

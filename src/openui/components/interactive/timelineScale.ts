interface TimedRow { id: string; window: string }
interface TimeSpan { id: string; start: number; end: number }
export interface WindowScale {
  spans: TimeSpan[];
  first: number;
  last: number;
  unit: string;
  plural: string;
  fr: boolean;
  signature: string;
}

// Accept explicit ordinal windows only. No locale guessing, inferred deadlines,
// or mixing a clock time, an unplaced note and a calendar day on the same axis.
const WINDOW = /^(days?|weeks?|months?|jours?|semaines?|mois)\s+(\d{1,3})(?:\s*(?:[-–—]|to|à)\s*(\d{1,3}))?$/iu;
export function timelineScale(rows: readonly TimedRow[]): WindowScale | null {
  if (rows.length < 2 || rows.length > 12) return null;
  let unit = "";
  const spans: TimeSpan[] = [];
  for (const row of rows) {
    const parts = WINDOW.exec(row.window.trim().toLowerCase());
    if (!parts) return null;
    const name = parts[1] === "mois" ? "mois" : parts[1]!.replace(/s$/, "");
    const start = Number(parts[2]), end = Number(parts[3] ?? parts[2]);
    if ((unit && name !== unit) || start < 1 || start > end) return null;
    unit = name;
    spans.push({ id: row.id, start, end });
  }
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const first = spans[0]!.start;
  let last = first;
  for (const span of spans) {
    if (span.start > last + 1) return null;
    last = Math.max(last, span.end);
  }
  if (first === last || last - first > 365 || spans.every(s => s.start === first && s.end === last)) return null;
  const fr = ["jour", "semaine", "mois"].includes(unit);
  const signature = JSON.stringify([unit, spans]);
  unit = unit[0]!.toUpperCase() + unit.slice(1);
  return { spans, first, last, unit, plural: unit === "Mois" ? unit : unit + "s", fr, signature };
}

export function timelineMatches(model: WindowScale, period: number) {
  return new Set(model.spans.filter(s => s.start <= period && period <= s.end).map(s => s.id));
}

export function periodAt(model: WindowScale, fraction: number) {
  const count = model.last - model.first + 1;
  return Math.max(model.first, Math.min(model.last, model.first + Math.floor(fraction * count)));
}

import { z } from "zod";
import { durationLabel } from "./evidenceTerms";

export type EvidenceLanguage = "en" | "fr";
const measureSchema = z.object({
  label: z.string().max(80),
  unit: z.string().max(16),
  goal: z.enum(["min", "max"]),
  limit: z.string().max(24),
  values: z.array(z.string().max(24)),
});
const gridSchema = z.object({
  names: z.array(z.string()),
  rows: z.array(measureSchema).min(1).max(8),
  priority: z.number().int().nonnegative().nullable(),
});
export type Grid = z.infer<typeof gridSchema>;
export type Measure = z.infer<typeof measureSchema>;

export function newMeasure(label: string, unit: string, count: number, goal: Measure["goal"] = "min"): Measure {
  return { label, unit, goal, limit: "", values: Array.from({ length: count }, () => "") };
}

/** A relevant starting question, never a claim about the named options. */
export function suggestMeasure(names: string[], purpose: string, lang: EvidenceLanguage): Measure {
  const subject = purpose.toLowerCase();
  const fr = lang === "fr";
  if (/\b(videos?|vidéos?|montage|rendering|editing|export)\b/u.test(subject))
    return newMeasure(fr ? "Temps d’export" : "Export time", "min", names.length);
  if (/\b(battery|batterie|autonomie)\b/.test(subject))
    return newMeasure(fr ? "Autonomie" : "Battery life", "h", names.length, "max");
  if (/\b(latency|latence|database|queries|query)\b/.test(subject))
    return newMeasure(fr ? "Latence" : "Latency", "ms", names.length);
  if (/\b(commute|travel time|trajet)\b/.test(subject))
    return newMeasure(fr ? "Durée du trajet" : "Travel time", "min", names.length);
  if (/\b(running|race|course)\b/.test(subject))
    return newMeasure(fr ? "Temps" : "Time", "min", names.length);
  const monthly = /\b(remote work|monthly|subscription|mensuel|abonnement|télétravail)\b/.test(subject);
  const unit = /[€$£¥]/u.exec(purpose)?.[0] ?? (fr ? "€" : "");
  return newMeasure(monthly ? fr ? "Coût mensuel" : "Monthly cost" : fr ? "Prix" : "Price", unit, names.length);
}

/** Match measurements by option identity, never by position after a refinement. */
export function readGrid(names: string[], purpose: string, lang: EvidenceLanguage, raw: unknown): Grid {
  const saved = decodeGrid(raw);
  if (!saved) return { names, rows: [suggestMeasure(names, purpose, lang)], priority: null };
  const lookup = new Map(saved.names.map((name, i) => [name.toLowerCase(), i]));
  const rows = saved.rows.map(row => ({
    ...row, values: names.map(name => row.values[lookup.get(name.toLowerCase()) ?? -1] ?? ""),
  }));
  const priority = saved.priority !== null && saved.priority < rows.length && rows.length > 1 ? saved.priority : null;
  return { names, rows, priority };
}

function decodeGrid(raw: unknown): Grid | undefined {
  if (!raw || typeof raw !== "string") return;
  try { return gridSchema.safeParse(JSON.parse(raw)).data; }
  catch { return; }
}

/** Fixed-point arithmetic keeps decimal gaps and equalities exact. Empty is never zero. */
export function measureValue(raw: string, lang: EvidenceLanguage, label: string): number | null {
  const signed = raw.trim();
  const negative = /^[-−]/.test(signed);
  if (negative && durationLabel(label)) return null;
  let value = signed.replace(/^[-+−]/, "");
  const grouped = lang === "en" ? /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,4})?$/ : /^[1-9]\d{0,2}(?:\.\d{3})+,\d{1,4}$/;
  if (grouped.test(value)) value = value.replaceAll(lang === "en" ? "," : ".", "");
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,4})?$/u.test(value)) return null;
  const [whole = "0", fraction = ""] = value.replace(/\s/g, "").split(/[.,]/);
  const scaled = Number(whole + fraction.padEnd(4, "0"));
  // Even the difference between the largest positive and negative must be exact.
  return Number.isSafeInteger(scaled * 2) ? negative ? -scaled : scaled : null;
}

export function printMeasurement(value: number, unit: string, lang: EvidenceLanguage) {
  const whole = Math.floor(Math.abs(value) / 10_000);
  const fraction = String(Math.abs(value) % 10_000).padStart(4, "0").replace(/0+$/, "");
  const suffix = fraction ? (lang === "fr" ? "," : ".") + fraction : "";
  return `${value < 0 ? "−" : ""}${whole}${suffix} ${unit}`.trim();
}

function scoreRow(row: Measure, lang: EvidenceLanguage) {
  const values = row.values.map(raw => measureValue(raw, lang, row.label));
  const limit = measureValue(row.limit, lang, row.label);
  const failures = values.map(value => value !== null && limit !== null && (row.goal === "min" ? value > limit : value < limit));
  const max = values.reduce<number>((largest, value) => Math.max(largest, value ?? 0), 0);
  const min = values.reduce<number>((smallest, value) => Math.min(smallest, value ?? 0), 0);
  return { ...row, values, limit, failures, min, max };
}

export interface Decision {
  status: "invalid" | "missing" | "none" | "tie" | "winner" | "tradeoff";
  rows: ReturnType<typeof scoreRow>[];
  excluded: number[];
  eligible: number[];
  leaders: number[];
  missing: { row: number; option: number | null }[];
}

export function compareGrid(grid: Grid, lang: EvidenceLanguage): Decision {
  const rows = grid.rows.map(row => scoreRow(row, lang));
  const excluded: number[] = [];
  const eligible: number[] = [];
  grid.names.forEach((_, i) => (rows.some(row => row.failures[i]) ? excluded : eligible).push(i));
  const missing: Decision["missing"] = [];
  const invalid: Decision["missing"] = [];
  const pending = { rows, excluded, eligible, leaders: [], missing };
  rows.forEach((row, i) => {
    if (row.limit === null && grid.rows[i]?.limit.trim()) invalid.push({ row: i, option: null });
    for (const option of eligible) {
      if (row.values[option] != null) continue;
      if (grid.rows[i]?.values[option]?.trim()) invalid.push({ row: i, option });
      else if (row.limit !== null || grid.priority === null || grid.priority === i) missing.push({ row: i, option });
    }
  });
  if (invalid.length) return { ...pending, status: "invalid", missing: invalid };
  if (!eligible.length) return { ...pending, status: "none" };
  if (missing.length || grid.names.length < 2) return { ...pending, status: "missing" };

  // A candidate must meet every limit and lead on every metric. Conflicting
  // metrics stay unresolved until the user actually chooses a priority.
  const objectives = grid.priority === null ? rows : rows.filter((_, i) => i === grid.priority);
  let leaders = eligible;
  for (const row of objectives) {
    const best = eligible.reduce((current, option) => {
      const value = row.values[option]!;
      return row.goal === "min" ? Math.min(current, value) : Math.max(current, value);
    }, row.goal === "min" ? Infinity : -Infinity);
    leaders = leaders.filter(option => row.values[option] === best);
  }
  return { ...pending, leaders, status: leaders.length > 1 ? "tie" : leaders.length ? "winner" : "tradeoff" };
}

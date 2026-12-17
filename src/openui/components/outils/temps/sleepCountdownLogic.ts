/* Pure logic, wave geometry, and parsers for SleepCycles and CountdownBlock. */
import { addDays, clamp, daysBetween, dur, fmtDate, hm, pad, today } from "../cadre/outilKit";

export type TempsLang = "fr" | "en";
export type SleepMode = "wake" | "now";

export interface SleepOption {
  readonly n: number;
  readonly at: number;
}

export interface SleepPersistedState {
  readonly seedKey: string;
  readonly wake: number;
  readonly mode: SleepMode;
  readonly pick: number;
}

/** Computes recommended bedtimes for 6, 5, and 4 cycles (with 15 min fall-asleep buffer). */
export const bedtimes = (wake: number): readonly SleepOption[] =>
  [6, 5, 4].map((n) => ({ n, at: wake - n * 90 - 15 }));

/** Computes recommended wake times for 4, 5, and 6 cycles from bedtime. */
export const wakes = (bed: number): readonly SleepOption[] =>
  [4, 5, 6].map((n) => ({ n, at: bed + 15 + n * 90 }));

/** Builds the SVG cubic wave path representing `n` 90-minute sleep cycles. */
export function wavePath(n: number): string {
  const x0 = 16;
  const x1 = 324;
  const total = 15 + n * 90;
  const ppm = (x1 - x0) / total;
  let x = x0 + 15 * ppm;
  let d = `M${x0} 24H${x.toFixed(1)}`;
  for (let i = 0; i < n; i += 1) {
    const w = 90 * ppm;
    d += `C${(x + w * 0.22).toFixed(1)} 24 ${(x + w * 0.2).toFixed(1)} 74 ${(x + w * 0.5).toFixed(1)} 74C${(x + w * 0.8).toFixed(1)} 74 ${(x + w * 0.78).toFixed(1)} 26 ${(x + w).toFixed(1)} 26`;
    x += w;
  }
  return d;
}

export function formatSleepCopy(bedMin: number, wakeMin: number, cycles: number, lang: TempsLang): string {
  if (lang === "en") return `Bed ${hm(bedMin)} → Wake ${hm(wakeMin)} (${cycles} cycles · ${dur(cycles * 90)})`;
  return `Coucher ${hm(bedMin)} → Réveil ${hm(wakeMin)} (${cycles} cycles · ${dur(cycles * 90)})`;
}

export interface CountdownEvent {
  readonly id: string;
  readonly name: string;
  readonly iso: string;
}

export interface CountdownPersistedState {
  readonly seedKey: string;
  readonly cur: number;
  readonly events: readonly CountdownEvent[];
}

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseIsoDateNoon(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return null;
  const d = new Date(`${iso.trim()}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function defaultCountdownEvents(lang: TempsLang, refToday: Date = today()): readonly CountdownEvent[] {
  const specs = lang === "en"
    ? [["Lea’s birthday", 3], ["Vacation", 11], ["Project launch", 28]] as const
    : [["Anniv. de Léa", 3], ["Vacances", 11], ["Fin du projet", 28]] as const;
  return specs.map(([name, offset], idx) => ({
    id: `ev-${idx}`,
    name,
    iso: toIsoDate(addDays(refToday, offset)),
  }));
}

export function parseCountdownItem(raw: string, idx: number, refToday: Date = today()): CountdownEvent | null {
  const m = /^([^:|]+?)\s*[:|]\s*(.+)$/.exec(raw.trim());
  if (!m) return null;
  const name = m[1]?.trim().slice(0, 20);
  const val = m[2]?.trim() ?? "";
  if (!name) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const parsed = parseIsoDateNoon(val);
    if (!parsed || daysBetween(refToday, parsed) < 0) return null;
    return { id: `ev-${idx}-${val}`, name, iso: val };
  }
  if (/^\d{1,3}$/.test(val)) {
    const iso = toIsoDate(addDays(refToday, clamp(Number(val), 0, 999)));
    return { id: `ev-${idx}-${iso}`, name, iso };
  }
  return null;
}

export function parseCountdownPaste(text: string, refToday: Date = today()): readonly CountdownEvent[] {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const out: CountdownEvent[] = [];
  lines.forEach((line, i) => {
    const item = parseCountdownItem(line, Date.now() + i, refToday);
    if (item) out.push(item);
  });
  return out;
}

export function formatCountdownDate(iso: string, lang: TempsLang): string {
  const d = parseIsoDateNoon(iso) ?? today();
  if (lang === "en") return d.toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long" });
  return fmtDate(d);
}

export function formatCountdownCopy(ev: CountdownEvent, lang: TempsLang, refToday: Date = today()): string {
  const d = parseIsoDateNoon(ev.iso) ?? refToday;
  const days = Math.max(0, daysBetween(refToday, d));
  const shortDate = lang === "en"
    ? d.toLocaleDateString("en-US", { day: "numeric", month: "long" })
    : fmtDate(d, { day: "numeric", month: "long" });
  const prefix = lang === "en" ? (days === 0 ? "D" : `D-${days}`) : (days === 0 ? "J" : `J-${days}`);
  return `${ev.name} : ${prefix} (${shortDate})`;
}

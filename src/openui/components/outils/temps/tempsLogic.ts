/* Pure domain logic, geometry, parsers, and state hydration for Temps tools. */
import { addDays, clamp, daysBetween, dur, hm, mmss, nowMin, today } from "../cadre/outilKit";
import type { TempsLang } from "./sleepCountdownLogic";

export * from "./sleepCountdownLogic";
export type LeaveModeKey = "walk" | "bike" | "bus" | "car";

export function normalizeMin(minutes: number): number {
  const m = Math.round(minutes);
  return ((m % 1440) + 1440) % 1440;
}

export function parseHmToMin(raw: string): number | null {
  const trimmed = raw.trim();
  const match = /\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\b/.exec(trimmed);
  if (match) return Number(match[1]) * 60 + Number(match[2]);
  const bare = /\b([01]?\d|2[0-3])\s*[hH]\b/.exec(trimmed);
  return bare ? Number(bare[1]) * 60 : null;
}

export function parseToolJson<T>(raw: string | undefined): T | null {
  if (!raw || !raw.trim().startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as T) : null;
  } catch {
    return null;
  }
}

/* ── 01 · KitchenTimer ── */
export interface TimerEntry {
  readonly id: string;
  readonly label: string;
  readonly total: number;
  readonly left: number;
  readonly startedAt: number | null;
  readonly done: boolean;
  readonly shared?: boolean;
}

export interface TimerPersistedState {
  readonly seedKey: string;
  readonly activeId: string;
  readonly timers: readonly TimerEntry[];
  readonly dismissedShared?: readonly string[];
}

export const TIMER_TICKS: string = (() => {
  let d = "";
  for (let i = 0; i < 60; i += 1) {
    const a = (i * 6 * Math.PI) / 180;
    const r2 = i % 5 === 0 ? 77 : 83;
    d += `M${(100 + Math.sin(a) * r2).toFixed(1)} ${(100 - Math.cos(a) * r2).toFixed(1)}L${(100 + Math.sin(a) * 89).toFixed(1)} ${(100 - Math.cos(a) * 89).toFixed(1)}`;
  }
  return d;
})();

export const TIMER_PRESETS = [
  { id: "eggs", fr: "Œufs", en: "Eggs", min: 9 },
  { id: "rice", fr: "Riz", en: "Rice", min: 12 },
  { id: "tea", fr: "Thé", en: "Tea", min: 4 },
  { id: "oven", fr: "Four", en: "Oven", min: 25 },
] as const;

/** Converts clockwise dial degrees (0 = top) to timer minutes in [1, 60]. */
export function angleToMin(deg: number): number {
  return clamp(Math.round((((deg % 360) + 360) % 360) / 6), 1, 60);
}

/** Builds the SVG wedge path for `sec` remaining seconds on a 60-minute dial. */
export function wedgePath(sec: number): string {
  const m = sec / 60;
  if (m <= 0.01) return "";
  if (m >= 59.99) return "M100 28A72 72 0 1 1 99.99 28Z";
  const a = (m * 6 * Math.PI) / 180;
  const x = 100 + Math.sin(a) * 72;
  const y = 100 - Math.cos(a) * 72;
  return `M100 100L100 28A72 72 0 ${m > 30 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`;
}

export function timerRemainingSec(timer: TimerEntry, nowMs: number = Date.now()): number {
  if (timer.done) return 0;
  if (timer.startedAt === null) return Math.max(0, timer.left);
  return Math.max(0, timer.left - (nowMs - timer.startedAt) / 1000);
}

export function parseTimerPaste(text: string): { label?: string; minutes: number } | null {
  const clean = text.trim();
  if (!clean) return null;
  const bare = /^(\d{1,2})\s*(?:min|m)?$/i.exec(clean);
  if (bare) {
    const minutes = Number(bare[1]);
    return minutes >= 1 && minutes <= 60 ? { minutes } : null;
  }
  const labeled = /^([^\d:]{1,24}?)\s*[:\-–]?\s*(\d{1,2})\s*(?:min|m)?$/i.exec(clean);
  if (!labeled) return null;
  const label = labeled[1]?.trim();
  const minutes = Number(labeled[2]);
  if (!label || !Number.isFinite(minutes) || minutes < 1 || minutes > 60) return null;
  return { label: label.slice(0, 16), minutes };
}

export function formatTimerCopy(
  timers: readonly TimerEntry[],
  selectedIds: readonly string[],
  lang: TempsLang,
  nowMs: number = Date.now(),
): string {
  const set = new Set(selectedIds);
  const doneText = lang === "fr" ? "Prêt" : "Done";
  return timers
    .filter((t) => set.has(t.id))
    .map((t) => `${t.label} : ${t.done ? doneText : mmss(timerRemainingSec(t, nowMs))}`)
    .join("\n");
}

/* ── 02 · MorningRoutine ── */
export const ROUTINE_MIN_DUR = 10;
export const ROUTINE_MAX_SPAN = 180;

export interface RoutineStep {
  readonly id: string;
  readonly name: string;
  readonly dur: number;
  readonly on: boolean;
  readonly offset?: number;
}

export interface RoutinePersistedState {
  readonly seedKey: string;
  readonly dep: number;
  readonly wake?: number;
  readonly steps: readonly RoutineStep[];
}

export const DEFAULT_ROUTINE_STEPS: Record<TempsLang, readonly string[]> = {
  fr: ["Douche:12", "Petit-déj:15", "S’habiller:10", "Sac & clés:10", "Marge:10"],
  en: ["Shower:12", "Breakfast:15", "Get dressed:10", "Bag & keys:10", "Buffer:10"],
};

/** Computes per-step end offsets (minutes before departure), allowing overlaps when custom offsets are set. */
export function computeRoutineOffsets(steps: readonly { id: string; dur: number; on: boolean; offset?: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  let cursor = 0;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const s = steps[i]!;
    const off = typeof s.offset === "number" && Number.isFinite(s.offset) ? Math.max(0, s.offset) : cursor;
    out.set(s.id, off);
    if (s.on) cursor = Math.max(cursor, off + s.dur);
  }
  return out;
}

/** Computes wake-up time (minutes since midnight), respecting custom overlapping offsets when present. */
export function wakeOf(dep: number, steps: readonly { dur: number; on: boolean; offset?: number }[]): number {
  const enabled = steps.filter((s) => s.on);
  if (enabled.length === 0) return dep;
  const hasCustom = enabled.some((s) => typeof s.offset === "number" && Number.isFinite(s.offset));
  if (!hasCustom) return dep - enabled.reduce((acc, s) => acc + s.dur, 0);
  let maxEnd = 0;
  let cursor = 0;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const s = steps[i]!;
    if (!s.on) continue;
    const off = typeof s.offset === "number" && Number.isFinite(s.offset) ? Math.max(0, s.offset) : cursor;
    const end = off + s.dur;
    if (end > maxEnd) maxEnd = end;
    cursor = Math.max(cursor, end);
  }
  return dep - maxEnd;
}

export function parseRoutineStep(raw: string, idx: number): RoutineStep | null {
  const clean = raw.trim();
  if (!clean) return null;
  const parts = clean.split(":");
  const space = parts.length === 1 ? /^([^:\d]{1,36}?)\s+(\d{1,2})\s*(?:min(?:utes?)?|mn|m)?$/i.exec(clean) : null;
  const name = (space?.[1] ?? parts[0] ?? "").trim();
  if (!name) return null;
  const parsedDur = space ? Number(space[2]) : parts[1] !== undefined ? Number(parts[1].replace(/[^\d]/g, "")) : 10;
  const durVal = Number.isFinite(parsedDur) && parsedDur > 0 ? clamp(Math.round(parsedDur), 1, 90) : 10;
  return { id: `step-${idx}-${name.toLowerCase().replace(/\s+/g, "-")}`, name, dur: durVal, on: parts[2]?.trim().toLowerCase() !== "off" };
}

export function parseRoutinePaste(text: string): readonly { name: string; dur: number }[] {
  const out: { name: string; dur: number }[] = [];
  for (const chunk of text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^([^:\d]{1,28}?)\s*(?::\s*|\s+)(\d{1,2})\s*(?:min|m)?$/i.exec(chunk);
    if (!m) continue;
    const name = m[1]?.trim();
    const d = Number(m[2]);
    if (name && Number.isFinite(d) && d >= 1 && d <= 90) out.push({ name, dur: Math.round(d) });
  }
  return out;
}

export function enforceRoutineMinDur(steps: readonly RoutineStep[]): RoutineStep[] {
  return steps.map((s) => (s.dur < ROUTINE_MIN_DUR ? { ...s, dur: ROUTINE_MIN_DUR } : s));
}

export function buildRoutineInitialState(
  rawState: string | undefined,
  departure: string,
  stepsProp: readonly string[],
  lang: TempsLang,
  fromDisk: RoutinePersistedState | null,
  allowDefaultRestore = true,
): RoutinePersistedState {
  const seedKey = `${departure}|${stepsProp.join(",")}|${lang}`;
  const fromField = parseToolJson<RoutinePersistedState>(rawState);
  if (fromField && Array.isArray(fromField.steps) && fromField.steps.length > 0) return { ...fromField, steps: enforceRoutineMinDur(fromField.steps) };
  if (allowDefaultRestore && fromDisk && Array.isArray(fromDisk.steps) && fromDisk.steps.length > 0) {
    const isDefault = departure.trim() === "08:15" && stepsProp.length === 0;
    if (fromDisk.seedKey === seedKey || isDefault) return { ...fromDisk, steps: enforceRoutineMinDur(fromDisk.steps) };
  }
  const dep = parseHmToMin(departure) ?? 495;
  const source = stepsProp.length > 0 ? stepsProp : DEFAULT_ROUTINE_STEPS[lang];
  const parsed = source.map((s, i) => parseRoutineStep(s, i)).filter((s): s is RoutineStep => s !== null);
  return { seedKey, dep, steps: enforceRoutineMinDur(parsed.length > 0 ? parsed : DEFAULT_ROUTINE_STEPS[lang].map((s, i) => parseRoutineStep(s, i)!)) };
}

export function adjustRoutineWindow(cur: RoutinePersistedState, kind: "wake" | "dep", deltaMin: number): RoutinePersistedState {
  const curWake = typeof cur.wake === "number" ? cur.wake : wakeOf(cur.dep, cur.steps);
  const minSpan = Math.max(ROUTINE_MIN_DUR, cur.dep - wakeOf(cur.dep, cur.steps));
  if (kind === "wake") {
    const nextWake = curWake + deltaMin;
    const nextDep = cur.dep - nextWake > ROUTINE_MAX_SPAN ? nextWake + ROUTINE_MAX_SPAN : cur.dep - nextWake < minSpan ? nextWake + minSpan : cur.dep;
    return { ...cur, wake: nextWake, dep: nextDep };
  }
  const nextDep = cur.dep + deltaMin;
  const nextWake = nextDep - curWake > ROUTINE_MAX_SPAN ? nextDep - ROUTINE_MAX_SPAN : nextDep - curWake < minSpan ? nextDep - minSpan : curWake;
  return { ...cur, dep: nextDep, wake: nextWake };
}

export function formatRoutineCopy(steps: readonly RoutineStep[], selectedIds: readonly string[]): string {
  const set = new Set(selectedIds);
  return steps.filter((s) => set.has(s.id)).map((s) => `${s.name} : ${s.dur} min`).join("\n");
}

/* ── 03 · LeaveWhen ── */
export interface LeaveModeDef {
  readonly key: LeaveModeKey;
  readonly fr: string;
  readonly en: string;
  readonly min: number;
}

export const LEAVE_MODES: readonly LeaveModeDef[] = [
  { key: "walk", fr: "À pied", en: "Walk", min: 35 },
  { key: "bike", fr: "Vélo", en: "Bike", min: 15 },
  { key: "bus", fr: "Bus", en: "Bus", min: 25 },
  { key: "car", fr: "Voiture", en: "Car", min: 20 },
] as const;

export const LEAVE_MARGINS = [0, 5, 10, 15] as const;

export const TK_PATH =
  "M12 1H240A10 10 0 0 0 260 1H348Q359 1 359 12V178Q359 189 348 189H260A10 10 0 0 0 240 189H12Q1 189 1 178V12Q1 1 12 1Z";

export interface LeavePersistedState {
  readonly seedKey: string;
  readonly event: string;
  readonly at: number;
  readonly mode: LeaveModeKey;
  readonly margin: number;
}

/** Computes recommended departure time (minutes since midnight). */
export function leaveAt(at: number, travel: number, margin: number): number {
  return at - travel - margin;
}

export function parseLeavePaste(text: string): { event?: string; atMin: number } | null {
  const clean = text.trim();
  const timeMatch = /\b([01]?\d|2[0-3])\s*[:hH]\s*([0-5]\d)\b/.exec(clean);
  if (!timeMatch || timeMatch.index === undefined) return null;
  const atMin = Number(timeMatch[1]) * 60 + Number(timeMatch[2]);
  const before = clean.slice(0, timeMatch.index).replace(/(?:à|at|·|\-|:)\s*$/i, "").trim();
  return before ? { event: before.slice(0, 22), atMin } : { atMin };
}

export function formatLeaveCopy(
  event: string,
  leaveMin: number,
  mode: LeaveModeDef,
  margin: number,
  lang: TempsLang,
): string {
  const modeLabel = lang === "fr" ? mode.fr : mode.en;
  if (lang === "en") return `${event} · Leave ${hm(leaveMin)} (${modeLabel} ${mode.min} min, ${margin} min buffer)`;
  return `${event} · Départ ${hm(leaveMin)} (${modeLabel} ${mode.min} min, marge ${margin} min)`;
}

export { addDays, clamp, daysBetween, dur, hm, mmss, nowMin, today };

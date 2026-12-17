import { addDays, parseIsoDay } from "@/plan/planDates";
import { readPlanFromCode } from "@/plan/planCode";
import { schedulePlan } from "@/plan/planSchedule";
import { localToday, timeLabel } from "@/day/clock";
import { dayProgress, readDay, verdict } from "@/day/program";
import { scheduleDay, type DayPlan } from "@/day/schedule";
import type { HomePreview } from "./homePreview";
import { localStatus } from "./storageStatus";
import { formatSnapshotValue, snapshotValueKey } from "./todayText";
import { isPlainObject, type SavedWorkspace } from "./workspaceSanitize";

/** One record per local calendar date, kept as primitive strings only. */
export const TODAY_SNAPSHOT_KEY = "forma.today.v1";
const MAX_SNAPSHOTS = 8;
const MAX_VALUE_CHARS = 120;

export interface TodaySnapshot {
  date: string;
  values: Record<string, Record<string, string>>;
}

export interface SinceChange {
  workspaceId: string;
  label: string;
  before: string;
  after: string;
}

export interface DayHeadline {
  text: string;
  tone: "ok" | "late" | "done";
}

/** A locked, unsaved or still-running workspace cannot answer the morning briefing. */
export function isBriefingSpace(workspace: SavedWorkspace): boolean {
  return workspace.status !== "locked" && !workspace.run && localStatus(workspace.id) !== "failed";
}

/** "Done by 17:25", "45 min late", "Day complete" — never a task name. */
export function dayHeadline(day: DayPlan, lang: "fr" | "en"): DayHeadline | null {
  if (!parseIsoDay(day.date) || day.tasks.length === 0) return null;
  const plan = scheduleDay(day);
  if (!plan.ready) return null;
  const fr = lang === "fr";
  if (dayProgress(day).complete) {
    return { text: fr ? "Journée terminée" : "Day complete", tone: "done" };
  }
  if (plan.deadline !== null && plan.finish > plan.deadline) {
    return { text: verdict(plan, fr), tone: "late" };
  }
  return { text: fr ? `Fin à ${timeLabel(plan.finish)}` : `Done by ${timeLabel(plan.finish)}`, tone: "ok" };
}

/** The project end date exactly as the home preview shows it. */
export function projectHeadline(preview: HomePreview): string | null {
  const text = preview.kind === "project" ? preview.primary?.trim() ?? "" : "";
  return /\d/u.test(text) ? text : null;
}

/** Today's finish instant as a language-independent minute token. */
function dayToken(day: DayPlan): string | null {
  if (!parseIsoDay(day.date) || day.tasks.length === 0) return null;
  const plan = scheduleDay(day);
  if (!plan.ready) return null;
  if (dayProgress(day).complete) return "d:done";
  if (plan.deadline !== null && plan.finish > plan.deadline) return `d:late:${plan.finish - plan.deadline}`;
  return `d:ok:${plan.finish}`;
}

/** The project release date as an ISO token, independent of the display language. */
function projectToken(workspace: SavedWorkspace): string | null {
  const plan = readPlanFromCode(workspace.code, workspace.state);
  if (!plan || plan.tasks.length === 0) return null;
  const result = schedulePlan(plan.start, plan.tasks);
  return result.ok ? `due:${result.schedule.release}` : null;
}

/** Short, private snapshot of each space's headline for tomorrow's diff. */
export function snapshotValues(
  workspaces: readonly SavedWorkspace[],
  _lang: "fr" | "en",
  now: Date,
): TodaySnapshot["values"] {
  const today = localToday(now);
  const values: TodaySnapshot["values"] = {};
  for (const workspace of workspaces) {
    if (!isBriefingSpace(workspace)) continue;
    try {
      if (workspace.code.includes("DayPlanner(")) {
        const day = readDay(workspace.state);
        if (day.date !== today) continue;
        const token = dayToken(day);
        if (token) values[workspace.id] = { day: token };
      } else if (workspace.code.includes("ProjectPlan(")) {
        const token = projectToken(workspace);
        if (token) values[workspace.id] = { project: token };
      }
    } catch {
      // A half-written program must never block the rest of the briefing.
    }
  }
  return values;
}

function parseSnapshot(raw: unknown): TodaySnapshot | null {
  if (!isPlainObject(raw)) return null;
  const { date, values: rawValues } = raw;
  if (typeof date !== "string" || !parseIsoDay(date) || !isPlainObject(rawValues)) return null;
  const values: TodaySnapshot["values"] = {};
  for (const [workspaceId, record] of Object.entries(rawValues)) {
    if (!workspaceId || !isPlainObject(record)) continue;
    const fields: Record<string, string> = {};
    for (const [key, value] of Object.entries(record)) {
      if (typeof value === "string" && value.length > 0 && value.length <= MAX_VALUE_CHARS) fields[key] = value;
    }
    if (Object.keys(fields).length) values[workspaceId] = fields;
  }
  return { date, values };
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function resolveStorage(storage?: Storage | null): Storage | null {
  return storage === undefined ? browserStorage() : storage;
}

function readRaw(storage: Storage): string | null {
  try {
    return storage.getItem(TODAY_SNAPSHOT_KEY);
  } catch {
    return null;
  }
}

/** Newest last, at most eight dates, junk and duplicates ignored. */
export function readSnapshots(storage?: Storage | null): TodaySnapshot[] {
  const target = resolveStorage(storage);
  if (!target) return [];
  const raw = readRaw(target);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const byDate = new Map<string, TodaySnapshot>();
  for (const entry of parsed.slice(-200)) {
    const snapshot = parseSnapshot(entry);
    if (snapshot) byDate.set(snapshot.date, snapshot);
  }
  return [...byDate.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_SNAPSHOTS);
}

/**
 * Writes today's record once, then stays silent for the rest of the day.
 * Returns the latest strictly earlier snapshot, or null when there is none.
 */
export function recordToday(storage: Storage | null | undefined, today: TodaySnapshot): TodaySnapshot | null {
  const snapshot = parseSnapshot(today);
  const target = resolveStorage(storage);
  if (!snapshot || !target) return null;
  const existing = readSnapshots(target);
  const previous = existing.filter((entry) => entry.date < snapshot.date).at(-1) ?? null;
  if (existing.some((entry) => entry.date === snapshot.date)) return previous;
  const next = [...existing, snapshot].sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_SNAPSHOTS);
  try {
    target.setItem(TODAY_SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    return null;
  }
  return previous;
}

const MEASURES: Record<string, { fr: string; en: string }> = {
  day: { fr: "Fin", en: "Finish" },
  project: { fr: "Fin prévue", en: "End date" },
  spend: { fr: "Aujourd’hui", en: "Today" },
};

const monthDayFormats = new Map<string, Intl.DateTimeFormat>();

function monthDay(iso: string, lang: "fr" | "en"): string {
  const locale = lang === "fr" ? "fr-FR" : "en-US";
  let format = monthDayFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
    monthDayFormats.set(locale, format);
  }
  return format.format(new Date(`${iso}T00:00:00Z`));
}

/** Only real, strictly earlier dates qualify — never a same-day rewrite. */
export function sinceChanges(
  previous: TodaySnapshot | null,
  current: TodaySnapshot,
  lang: "fr" | "en",
): SinceChange[] {
  if (!previous || !parseIsoDay(previous.date) || !parseIsoDay(current.date)) return [];
  if (previous.date >= current.date) return [];
  const fr = lang === "fr";
  const when = previous.date === addDays(current.date, -1)
    ? fr ? "depuis hier" : "since yesterday"
    : fr ? `depuis le ${monthDay(previous.date, lang)}` : `since ${monthDay(previous.date, lang)}`;
  const changes: SinceChange[] = [];
  for (const [workspaceId, fields] of Object.entries(current.values)) {
    const before = previous.values[workspaceId];
    if (!before) continue;
    for (const [key, after] of Object.entries(fields)) {
      const prior = before[key];
      const measure = MEASURES[key];
      if (!prior || !after || !measure || prior === after) continue;
      const priorKey = snapshotValueKey(key, prior);
      const afterKey = snapshotValueKey(key, after);
      if (!priorKey || !afterKey || priorKey === afterKey) continue;
      const priorText = formatSnapshotValue(key, prior, lang);
      const afterText = formatSnapshotValue(key, after, lang);
      if (!priorText || !afterText) continue;
      changes.push({ workspaceId, label: `${measure[lang]} · ${when}`, before: priorText, after: afterText });
    }
  }
  return changes;
}

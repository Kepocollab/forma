import { localToday } from "@/day/clock";
import { readDay } from "@/day/program";
import type { DayPlan, DayTask } from "@/day/schedule";
import { money } from "@/ledger/format";
import { addDays, dayDiff, formatDay, parseIsoDay } from "@/plan/planDates";
import { previewOf } from "./homePreview";
import {
  dayHeadline, isBriefingSpace, projectHeadline, sinceChanges, snapshotValues,
  type SinceChange, type TodaySnapshot,
} from "./todaySnapshot";
import type { SavedWorkspace } from "./workspaceSanitize";

export type { SinceChange } from "./todaySnapshot";

/** Supplied by the caller: no budget means no money clause, never a guess. */
export interface TodayMoney {
  workspaceId: string;
  allowanceCents: number;
  currency: string;
  state: string;
}

export type TodayClause =
  | { kind: "day"; workspaceId: string; text: string; tone: "ok" | "late" | "done" }
  | { kind: "money"; workspaceId: string; text: string }
  | { kind: "project"; workspaceId: string; text: string };

export type OpenLoop =
  | { kind: "carry"; id: string; workspaceId: string; text: string; count: number; minutes: number }
  | { kind: "tomorrow"; id: string; workspaceId: string; text: string; count: number }
  | { kind: "bill"; id: string; workspaceId: string; text: string; day: number };

export interface TodayDigest {
  clauses: TodayClause[];
  loops: OpenLoop[];
  since: SinceChange[];
  greeting: "morning" | "afternoon" | "evening" | "night";
}

export interface TodayInput {
  workspaces: readonly SavedWorkspace[];
  lang: "fr" | "en";
  now: Date;
  money?: TodayMoney | null;
  bills?: readonly { workspaceId: string; label: string; cents: number; day: number; currency: string }[];
  snapshot?: TodaySnapshot | null;
  pinnedId?: string;
}

const MAX_CLAUSE_CHARS = 48;
const LABEL_CHARS = 18;

function greetingAt(hour: number): TodayDigest["greeting"] {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 23) return "evening";
  return "night";
}

function shortLabel(title: string, fallback: string): string {
  const clean = title.replace(/\s+/gu, " ").trim() || fallback;
  return clean.length <= LABEL_CHARS ? clean : `${clean.slice(0, LABEL_CHARS - 1).trimEnd()}…`;
}

function fitText(label: string, headline: string): string {
  const joined = label ? `${label} · ${headline}` : headline;
  const text = joined.length <= MAX_CLAUSE_CHARS ? joined : headline;
  return text.length <= MAX_CLAUSE_CHARS ? text : `${text.slice(0, MAX_CLAUSE_CHARS - 1).trimEnd()}…`;
}

/** The pin wins when it can answer; otherwise the most recently touched space. */
function pickSpace<T>(
  workspaces: readonly SavedWorkspace[],
  pinnedId: string | undefined,
  read: (workspace: SavedWorkspace) => T | null,
): { workspace: SavedWorkspace; value: T } | null {
  const pinned = pinnedId ? workspaces.find((workspace) => workspace.id === pinnedId) : undefined;
  if (pinned) {
    const value = read(pinned);
    if (value !== null) return { workspace: pinned, value };
  }
  const rest = workspaces
    .filter((workspace) => workspace !== pinned)
    .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  for (const workspace of rest) {
    const value = read(workspace);
    if (value !== null) return { workspace, value };
  }
  return null;
}

function dayClause(
  workspaces: readonly SavedWorkspace[],
  lang: "fr" | "en",
  today: string,
  pinnedId: string | undefined,
): TodayClause | null {
  const picked = pickSpace(workspaces, pinnedId, (workspace) => {
    if (!isBriefingSpace(workspace) || !workspace.code.includes("DayPlanner(")) return null;
    const day = readDay(workspace.state);
    return day.date === today ? dayHeadline(day, lang) : null;
  });
  if (!picked) return null;
  const label = shortLabel(picked.workspace.title, lang === "fr" ? "Journée" : "Day");
  return { kind: "day", workspaceId: picked.workspace.id, text: fitText(label, picked.value.text), tone: picked.value.tone };
}

function moneyClause(
  allowance: TodayMoney | null | undefined,
  workspaces: readonly SavedWorkspace[],
  lang: "fr" | "en",
): TodayClause | null {
  if (!allowance || allowance.state !== "ok" || !Number.isFinite(allowance.allowanceCents) || !allowance.currency) {
    return null;
  }
  let amount: string;
  try {
    amount = money(allowance.allowanceCents, { lang, currency: allowance.currency });
  } catch {
    return null;
  }
  const base = lang === "fr" ? `Vous pouvez dépenser ${amount} aujourd’hui` : `You can spend ${amount} today`;
  const workspace = workspaces.find((item) => item.id === allowance.workspaceId);
  const label = workspace ? shortLabel(workspace.title, "") : "";
  return { kind: "money", workspaceId: allowance.workspaceId, text: fitText(label, base) };
}

function projectClause(
  workspaces: readonly SavedWorkspace[],
  lang: "fr" | "en",
  now: Date,
  pinnedId: string | undefined,
): TodayClause | null {
  const picked = pickSpace(workspaces, pinnedId, (workspace) => {
    if (!isBriefingSpace(workspace) || !workspace.code.includes("ProjectPlan(")) return null;
    try {
      return projectHeadline(previewOf(workspace, lang, now));
    } catch {
      return null;
    }
  });
  if (!picked) return null;
  const label = shortLabel(picked.workspace.title, lang === "fr" ? "Projet" : "Project");
  return { kind: "project", workspaceId: picked.workspace.id, text: fitText(label, picked.value) };
}

function unfinished(day: DayPlan): DayTask[] {
  return day.tasks.filter((task) => task.label.trim().length > 0 && !task.completedOn?.includes(day.date));
}

function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours} h${rest ? ` ${String(rest).padStart(2, "0")}` : ""}` : `${minutes} min`;
}

function carryLoops(workspaces: readonly SavedWorkspace[], lang: "fr" | "en", today: string): OpenLoop[] {
  const fr = lang === "fr";
  const found: { date: string; updatedAt: number; loop: OpenLoop }[] = [];
  for (const workspace of workspaces) {
    if (!isBriefingSpace(workspace) || !workspace.code.includes("DayPlanner(")) continue;
    const day = readDay(workspace.state);
    if (!parseIsoDay(day.date) || dayDiff(day.date, today) <= 0) continue;
    const pending = unfinished(day);
    if (!pending.length) continue;
    const minutes = pending.reduce((sum, task) => sum + (task.minutes ?? 0), 0);
    const when = day.date === addDays(today, -1)
      ? fr ? "d’hier" : "from yesterday"
      : fr ? `du ${formatDay(day.date, lang, false)}` : `from ${formatDay(day.date, lang, false)}`;
    const head = fr
      ? `${pending.length} ${pending.length > 1 ? "tâches restantes" : "tâche restante"} ${when}`
      : `${pending.length} ${pending.length === 1 ? "task left" : "tasks left"} ${when}`;
    found.push({
      date: day.date,
      updatedAt: workspace.updatedAt,
      loop: {
        kind: "carry", id: `carry:${workspace.id}:${day.date}`, workspaceId: workspace.id,
        text: minutes > 0 ? `${head} · ${durationText(minutes)}` : head,
        count: pending.length, minutes,
      },
    });
  }
  found.sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt || a.loop.id.localeCompare(b.loop.id));
  return found.map((entry) => entry.loop);
}

function tomorrowLoop(
  workspaces: readonly SavedWorkspace[],
  lang: "fr" | "en",
  now: Date,
  today: string,
): OpenLoop | null {
  if (now.getHours() < 18) return null;
  const fr = lang === "fr";
  let best: { workspace: SavedWorkspace; count: number } | null = null;
  for (const workspace of workspaces) {
    if (!isBriefingSpace(workspace) || !workspace.code.includes("DayPlanner(")) continue;
    const day = readDay(workspace.state);
    if (day.date !== today) continue;
    const count = unfinished(day).length;
    if (!count) continue;
    if (!best || workspace.updatedAt > best.workspace.updatedAt) best = { workspace, count };
  }
  if (!best) return null;
  const text = fr
    ? `${best.count} ${best.count > 1 ? "tâches restantes" : "tâche restante"} · à demain`
    : `${best.count} ${best.count === 1 ? "task left" : "tasks left"} · move to tomorrow`;
  return { kind: "tomorrow", id: `tomorrow:${best.workspace.id}`, workspaceId: best.workspace.id, text, count: best.count };
}

function dueOffset(today: string, day: number): number | null {
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  for (let offset = 0; offset <= 3; offset += 1) {
    if (Number(addDays(today, offset).slice(8, 10)) === day) return offset;
  }
  return null;
}

function billLoops(
  bills: readonly { workspaceId: string; label: string; cents: number; day: number; currency: string }[],
  lang: "fr" | "en",
  today: string,
): OpenLoop[] {
  const fr = lang === "fr";
  const found: { offset: number; loop: OpenLoop }[] = [];
  for (const bill of bills) {
    const offset = dueOffset(today, bill.day);
    if (offset === null || !Number.isFinite(bill.cents) || !bill.currency) continue;
    let amount: string;
    try {
      amount = money(bill.cents, { lang, currency: bill.currency });
    } catch {
      continue;
    }
    const label = bill.label.replace(/\s+/gu, " ").trim().slice(0, 32) || (fr ? "Facture" : "Bill");
    const when = offset === 0 ? fr ? "aujourd’hui" : "today"
      : offset === 1 ? fr ? "demain" : "tomorrow"
        : fr ? `dans ${offset} jours` : `in ${offset} days`;
    const text = fr ? `${label} à payer ${when} · ${amount}` : `${label} due ${when} · ${amount}`;
    found.push({
      offset,
      loop: { kind: "bill", id: `bill:${bill.workspaceId}:${bill.day}:${label}`, workspaceId: bill.workspaceId, text, day: bill.day },
    });
  }
  found.sort((a, b) => a.offset - b.offset || a.loop.id.localeCompare(b.loop.id));
  return found.map((entry) => entry.loop);
}

/** One sentence across the person's spaces, then at most three open loops. */
export function todayDigest(input: TodayInput): TodayDigest {
  const { workspaces, lang, now } = input;
  const today = localToday(now);
  const clauses: TodayClause[] = [];
  const day = dayClause(workspaces, lang, today, input.pinnedId);
  if (day) clauses.push(day);
  const allowance = moneyClause(input.money, workspaces, lang);
  if (allowance) clauses.push(allowance);
  const project = projectClause(workspaces, lang, now, input.pinnedId);
  if (project) clauses.push(project);

  const loops = carryLoops(workspaces, lang, today).slice(0, 3);
  if (loops.length < 3) {
    const evening = tomorrowLoop(workspaces, lang, now, today);
    if (evening) loops.push(evening);
  }
  const seen = new Set(loops.map((loop) => loop.id));
  for (const bill of billLoops(input.bills ?? [], lang, today)) {
    if (loops.length >= 3) break;
    if (seen.has(bill.id)) continue;
    seen.add(bill.id);
    loops.push(bill);
  }

  const since = input.snapshot
    ? sinceChanges(input.snapshot, { date: today, values: snapshotValues(workspaces, lang, now) }, lang)
    : [];
  return { clauses, loops, since, greeting: greetingAt(now.getHours()) };
}

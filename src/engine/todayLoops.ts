import { MAX_DAY_TASKS, carryableTasks } from "@/day/carryOver";
import { readDay } from "@/day/program";
import type { DayPlan, DayTask } from "@/day/schedule";
import { money } from "@/ledger/format";
import { addDays, dayDiff, formatDay, parseIsoDay } from "@/plan/planDates";
import type { DigestLang } from "./todaySentence";
import { isBriefingSpace } from "./todaySnapshot";
import { durationText, fitTail } from "./todayText";
import type { SavedWorkspace } from "./workspaceSanitize";

export type OpenLoop =
  | { kind: "carry"; id: string; workspaceId: string; text: string; count: number; minutes: number }
  | { kind: "tomorrow"; id: string; workspaceId: string; text: string; count: number }
  | { kind: "bill"; id: string; workspaceId: string; text: string; day: number };

export interface TodayBill {
  workspaceId: string;
  label: string;
  cents: number;
  day: number;
  currency: string;
}

export function carryLoops(workspaces: readonly SavedWorkspace[], lang: DigestLang, today: string): OpenLoop[] {
  const fr = lang === "fr";
  const found: { date: string; updatedAt: number; loop: OpenLoop }[] = [];
  // A today plan can only be the carry target when it shares this workspace id.
  const targets = new Map<string, DayTask[]>();
  const past: { workspace: SavedWorkspace; day: DayPlan }[] = [];
  for (const workspace of workspaces) {
    if (!isBriefingSpace(workspace) || !workspace.code.includes("DayPlanner(")) continue;
    const day = readDay(workspace.state);
    if (day.date === today) {
      targets.set(workspace.id, [...(targets.get(workspace.id) ?? []), ...day.tasks]);
    } else if (parseIsoDay(day.date) && dayDiff(day.date, today) > 0) {
      past.push({ workspace, day });
    }
  }
  for (const { workspace, day } of past) {
    const target = targets.get(workspace.id) ?? [];
    const capacity = Math.max(0, MAX_DAY_TASKS - target.length);
    const pending = carryableTasks(day, target).slice(0, capacity);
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

export function tomorrowLoop(
  workspaces: readonly SavedWorkspace[],
  lang: DigestLang,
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
    const count = carryableTasks(day).length;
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

export function billLoops(bills: readonly TodayBill[], lang: DigestLang, today: string): OpenLoop[] {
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
    const label = bill.label.replace(/\s+/gu, " ").trim() || (fr ? "Facture" : "Bill");
    const when = offset === 0 ? fr ? "aujourd’hui" : "today"
      : offset === 1 ? fr ? "demain" : "tomorrow"
        : fr ? `dans ${offset} jours` : `in ${offset} days`;
    // Keep the amount and the due day whole; only the label gives way.
    const tail = fr ? `à payer ${when} · ${amount}` : `due ${when} · ${amount}`;
    const text = fitTail(label, tail);
    const id = `bill:${bill.workspaceId}:${bill.day}:${label.slice(0, 32)}`;
    found.push({
      offset,
      loop: { kind: "bill", id, workspaceId: bill.workspaceId, text, day: bill.day },
    });
  }
  found.sort((a, b) => a.offset - b.offset || a.loop.id.localeCompare(b.loop.id));
  return found.map((entry) => entry.loop);
}

import type { SavedWorkspace } from "@/engine/workspaceStore";
import { dayBinding, visibleInstruments } from "@/engine/gestureIntent";
import { hasNamedSection, reviewSource, type ReviewTarget } from "@/engine/homePreviewInstruments";
import { readRefineProgram } from "@/engine/refineLists";
import { recordMiniReview } from "@/openui/components/instruments/reviewDeckModel";
import { isBriefingSpace } from "@/engine/todaySnapshot";
import { localToday } from "@/day/clock";
import { carryableTasks } from "@/day/carryOver";
import { readDay, tasksText } from "@/day/program";
import { addDays, parseIsoDay } from "@/plan/planDates";
import type { HistorySnapshot } from "./useWorkspaceHistory";

/** A miniature may only commit a bounded integer to the day measure that owns it. */
export function homeDayEdit(ws: SavedWorkspace, field: string, value: number): SavedWorkspace | null {
  if (ws.status === "locked" || ws.run || !Number.isInteger(value) || value < 0 || value > 365) return null;
  const { program, calls } = visibleInstruments(ws.code);
  const control = calls.map(call => dayBinding(program, call)).find(binding => binding?.name === field);
  if (!control || value > control.max || (ws.state[field] ?? control.initial) === value) return null;
  return { ...ws, state: { ...ws.state, [field]: value } };
}

/**
 * Rewrites the same day workspace onto `to` with only its unfinished tasks.
 * Completion marks belong to the original day and never travel. A past date
 * can move forward; a day already at or after the target is refused so a
 * second click can never push work further than the person asked for.
 */
export function homeCarryEdit(
  ws: SavedWorkspace,
  to: "today" | "tomorrow" = "today",
  now = new Date(),
): SavedWorkspace | null {
  if (ws.status === "locked" || ws.run || !isBriefingSpace(ws) || !ws.code.includes("DayPlanner(")) return null;
  const day = readDay(ws.state);
  if (!parseIsoDay(day.date)) return null;
  const target = to === "tomorrow" ? addDays(localToday(now), 1) : localToday(now);
  if (day.date >= target) return null;
  const pending = carryableTasks(day);
  if (!pending.length) return null;
  return { ...ws, state: { ...ws.state, $dayDate: target, $dayTasks: tasksText(pending) } };
}

interface HomeEditContext {
  showHome: boolean;
  current: (id: string) => SavedWorkspace | undefined;
  busy: (id: string) => boolean;
  save: (next: SavedWorkspace, requireLocalWrite: boolean) => boolean;
  before: (id: string, snapshot: HistorySnapshot) => void;
  revision?: (id: string) => number | undefined;
  now?: () => Date;
}

export function homeReviewEdit(ws: SavedWorkspace, target: ReviewTarget, known: boolean): SavedWorkspace | null {
  if (!target.field || ws.status === "locked" || ws.run || !hasNamedSection(ws, target.id)) return null;
  const source = reviewSource(target.id, readRefineProgram(ws.code), ws);
  if (!source || source.field !== target.field) return null;
  const raw = recordMiniReview(source.pairs, source.raw, target, known);
  return raw ? { ...ws, state: { ...ws.state, [source.field]: raw } } : null;
}

export type HomeAction =
  | { kind: "day"; field: string; value: number }
  | { kind: "review"; target: ReviewTarget; known: boolean }
  | { kind: "carry"; to?: "today" | "tomorrow" };

function applyHomeAction(ws: SavedWorkspace, action: HomeAction, now: () => Date): SavedWorkspace | null {
  switch (action.kind) {
    case "day": return homeDayEdit(ws, action.field, action.value);
    case "review": return homeReviewEdit(ws, action.target, action.known);
    case "carry": return homeCarryEdit(ws, action.to ?? "today", now());
  }
}

export function commitHomeEdit(context: HomeEditContext) {
  return (ws: SavedWorkspace, action: HomeAction): boolean => {
    if (!context.showHome || context.busy(ws.id) || ws !== context.current(ws.id)) return false;
    const updated = applyHomeAction(ws, action, context.now ?? (() => new Date()));
    if (!updated || !context.save(updated, true)) return false;
    context.before(ws.id, { code: ws.code, state: ws.state, patchCount: ws.patchCount, contextRevision: context.revision?.(ws.id) });
    return true;
  };
}

export function commitPinnedDay(context: HomeEditContext) {
  const apply = commitHomeEdit(context);
  return (ws: SavedWorkspace, field: string, value: number) => apply(ws, { kind: "day", field, value });
}

/** Undo affects the exact miniature the visitor touched, not the last full workspace. */
export function homeCommands(context: Omit<HomeEditContext, "before">,
  history: Pick<ReturnType<typeof import("./useWorkspaceHistory").useWorkspaceHistory>, "undo" | "peekPrevious" | "recordBeforeChange">) {
  const commit = commitHomeEdit({ ...context, before: history.recordBeforeChange });
  function undo(ws: SavedWorkspace) {
    if (!context.showHome || context.busy(ws.id) || context.current(ws.id) !== ws || ws.status === "locked" || ws.run) return false;
    const prior = history.peekPrevious(ws.id);
    if (!prior || prior.code !== ws.code || prior.patchCount !== ws.patchCount) return false;
    if (!context.save({ ...ws, state: prior.state }, true)) return false;
    history.undo(ws.id, { code: ws.code, state: ws.state, patchCount: ws.patchCount, contextRevision: context.revision?.(ws.id) });
    return true;
  }
  return { commit, undo };
}

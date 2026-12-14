import { localToday } from "@/day/clock";
import { readDay } from "@/day/program";
import { scheduleDay } from "@/day/schedule";
import { formatDay } from "@/plan/planDates";
import { readPlanFromCode } from "@/plan/planCode";
import { schedulePlan } from "@/plan/planSchedule";
import { billLoops, carryLoops, tomorrowLoop, type OpenLoop, type TodayBill } from "./todayLoops";
import {
  dayHeadline, isBriefingSpace, sinceChanges, snapshotValues,
  type SinceChange, type TodaySnapshot,
} from "./todaySnapshot";
import { dayFacts, moneyFacts, overFacts, projectFacts, type ClauseFacts, type DayTone } from "./todaySentence";
import type { SavedWorkspace } from "./workspaceSanitize";

export type { SinceChange } from "./todaySnapshot";
export type { OpenLoop, TodayBill } from "./todayLoops";

/** Supplied by the caller: no budget means no money clause, never a guess. */
export interface TodayMoney {
  workspaceId: string;
  allowanceCents: number;
  currency: string;
  state: string;
  /** Positive cents already over the month, when the state is "over". */
  overCents?: number;
}

/** Every clause names its space for the button, and speaks without it in the sentence. */
interface TodayClauseBase extends ClauseFacts {
  workspaceId: string;
  /** Workspace name, exposed as the button's title and accessible name. */
  title: string;
}

export type TodayClause =
  | (TodayClauseBase & { kind: "day"; tone: DayTone })
  | (TodayClauseBase & { kind: "money" })
  | (TodayClauseBase & { kind: "project" });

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
  bills?: readonly TodayBill[];
  snapshot?: TodaySnapshot | null;
  pinnedId?: string;
}

function greetingAt(hour: number): TodayDigest["greeting"] {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 23) return "evening";
  return "night";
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
    if (day.date !== today) return null;
    const headline = dayHeadline(day, lang);
    const plan = scheduleDay(day);
    if (!headline || !plan.ready) return null;
    return { tone: headline.tone, ...dayFacts(headline.tone, plan.finish, plan.deadline, lang) };
  });
  if (!picked) return null;
  return {
    kind: "day",
    workspaceId: picked.workspace.id,
    title: picked.workspace.title,
    tone: picked.value.tone,
    fact: picked.value.fact,
    lead: picked.value.lead,
  };
}

function moneyClause(
  allowance: TodayMoney | null | undefined,
  workspaces: readonly SavedWorkspace[],
  lang: "fr" | "en",
): TodayClause | null {
  if (!allowance || !allowance.currency) return null;
  const over = allowance.overCents;
  const facts = allowance.state === "ok" && Number.isFinite(allowance.allowanceCents)
    ? moneyFacts(allowance.allowanceCents, allowance.currency, lang)
    : allowance.state === "over" && typeof over === "number" && Number.isFinite(over) && over > 0
      ? overFacts(over, allowance.currency, lang)
      : null;
  if (!facts) return null;
  const workspace = workspaces.find((item) => item.id === allowance.workspaceId);
  return {
    kind: "money",
    workspaceId: allowance.workspaceId,
    title: workspace?.title ?? "Budget",
    ...facts,
  };
}

function projectClause(
  workspaces: readonly SavedWorkspace[],
  lang: "fr" | "en",
  today: string,
  pinnedId: string | undefined,
): TodayClause | null {
  const picked = pickSpace(workspaces, pinnedId, (workspace) => {
    if (!isBriefingSpace(workspace) || !workspace.code.includes("ProjectPlan(")) return null;
    try {
      const plan = readPlanFromCode(workspace.code, workspace.state);
      if (!plan || plan.tasks.length === 0) return null;
      const result = schedulePlan(plan.start, plan.tasks);
      if (!result.ok) return null;
      const release = result.schedule.release;
      return projectFacts(workspace.title, formatDay(release, lang), release >= today, lang);
    } catch {
      return null;
    }
  });
  if (!picked) return null;
  return {
    kind: "project",
    workspaceId: picked.workspace.id,
    title: picked.workspace.title,
    fact: picked.value.fact,
    lead: picked.value.lead,
  };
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
  const project = projectClause(workspaces, lang, today, input.pinnedId);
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

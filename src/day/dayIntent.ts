import { DAY_MINUTES } from "./clock";
import { parseDayPrompt } from "./prompt";
import type { DayPlan } from "./schedule";

/**
 * A request the local day planner answers exactly: at least one timed task and a
 * start or a deadline. The home preview and the Enter key share this test, so the
 * preview never promises a tool that Enter would not build.
 */
export function dayIntent(text: string, today?: string): DayPlan | null {
  const plan = parseDayPrompt(text, today);
  if (!plan || plan.deadlineInvalid) return null;
  const timed = plan.tasks.some((task) => task.minutes !== null && task.minutes > 0);
  return timed && (plan.deadline !== null || plan.start !== null) ? plan : null;
}

/** The next five-minute step from now; the only assumption the preview ever makes, and it is shown. */
export function assumedStartAt(now: Date): number {
  const minute = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  return Math.min(DAY_MINUTES - 1, Math.ceil(minute / 5) * 5);
}

/** What Enter builds: the parsed day, with the same assumed start the preview displayed when none was given. */
export function intendedDay(text: string, now = new Date()): DayPlan | null {
  const plan = dayIntent(text);
  if (!plan) return null;
  return plan.start === null && plan.deadline !== null ? { ...plan, start: assumedStartAt(now) } : plan;
}

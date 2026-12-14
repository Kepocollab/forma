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

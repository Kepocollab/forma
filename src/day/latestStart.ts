import { DAY_MINUTES } from "./clock";
import { scheduleDay, type DayPlan } from "./schedule";

type Latest = { start: number; finish: number } | "impossible" | null;

/** Find the last feasible minute on the chosen start date. Starting later cannot make
 * these ordered tasks finish earlier, even when a whole task must jump past a block. */
export function latestStart(day: DayPlan): Latest {
  if (day.deadline === null || !day.date || !day.tasks.length ||
    day.tasks.some(task => task.completedOn?.includes(day.date))) return null;
  const earliest = scheduleDay({ ...day, start: 0 });
  if (!earliest.ready || earliest.deadline === null) return null;
  const deadline = earliest.deadline;
  if (earliest.finish > deadline) return "impossible";
  let low = 1;
  let high = Math.min(deadline - 1, DAY_MINUTES - 1);
  let best = { start: 0, finish: earliest.finish };
  while (low <= high) {
    const start = Math.floor((low + high) / 2);
    const candidate = scheduleDay({ ...day, start });
    if (candidate.ready && candidate.finish <= deadline) {
      best = { start, finish: candidate.finish };
      low = start + 1;
    } else high = start - 1;
  }
  return best;
}

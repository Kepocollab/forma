import type { DayPlan, DayTask } from "./schedule";

/**
 * Mirrors the reload cap in `src/day/program.ts` (`readTasks`): a day with more
 * than 48 rows reloads as an empty plan, so a carry must never cross it.
 */
export const MAX_DAY_TASKS = 48;

/** Case- and accent-insensitive key: "Café", "cafe" and a decomposed "Café" match. */
export function taskKey(label: string): string {
  return label.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").replace(/\s+/gu, " ").trim().toLowerCase();
}

function isFinished(task: DayTask, date: string): boolean {
  return task.completedOn?.includes(date) === true;
}

/**
 * Unfinished tasks that a carry would still move, in plan order, deduplicated
 * against `known` and against themselves with the exact same key as `carryOver`.
 * Completion marks belong to their original day and never travel.
 */
export function carryableTasks(from: DayPlan, known: readonly DayTask[] = []): DayTask[] {
  const seen = new Set(known.map((task) => taskKey(task.label)));
  const carried: DayTask[] = [];
  for (const task of from.tasks) {
    const key = taskKey(task.label);
    if (!key || seen.has(key) || isFinished(task, from.date)) continue;
    seen.add(key);
    carried.push({ label: task.label, minutes: task.minutes });
  }
  return carried;
}

export interface CarryOverResult {
  plan: DayPlan;
  /** Tasks that were unfinished but did not fit under the 48-row cap. */
  skipped: number;
}

/**
 * Moves what fits of the unfinished tasks of a past plan onto the next plan,
 * keeping the target rows untouched and appending until the storage cap.
 */
export function carryOverResult(from: DayPlan, to: DayPlan): CarryOverResult {
  const moved = carryableTasks(from, to.tasks);
  const capacity = Math.max(0, MAX_DAY_TASKS - to.tasks.length);
  const carried = moved.slice(0, capacity);
  return {
    plan: carried.length ? { ...to, tasks: [...to.tasks, ...carried] } : to,
    skipped: moved.length - carried.length,
  };
}

/** The carried plan alone; `carryOverResult` also reports what the cap left behind. */
export function carryOver(from: DayPlan, to: DayPlan): DayPlan {
  return carryOverResult(from, to).plan;
}

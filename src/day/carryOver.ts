import type { DayPlan, DayTask } from "./schedule";

/** Case- and accent-insensitive key: "Café" and "cafe" name the same task. */
function taskKey(label: string): string {
  return label.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").replace(/\s+/gu, " ").trim().toLowerCase();
}

function isFinished(task: DayTask, date: string): boolean {
  return task.completedOn?.includes(date) === true;
}

/**
 * Moves the unfinished tasks of a past plan onto the next plan, keeping only
 * their label and duration. Completion marks belong to their original day and
 * never travel; labels already present in `to` are not duplicated.
 */
export function carryOver(from: DayPlan, to: DayPlan): DayPlan {
  const known = new Set(to.tasks.map((task) => taskKey(task.label)));
  const carried: DayTask[] = [];
  for (const task of from.tasks) {
    const key = taskKey(task.label);
    if (!key || known.has(key) || isFinished(task, from.date)) continue;
    known.add(key);
    carried.push({ label: task.label, minutes: task.minutes });
  }
  return carried.length ? { ...to, tasks: [...to.tasks, ...carried] } : to;
}

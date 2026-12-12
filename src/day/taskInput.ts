import { parseIsoDay } from "@/plan/planDates";
import { durationPattern, readDuration } from "./prompt";
import type { DayTask } from "./schedule";

const suffix = new RegExp(`^(.+?)\\s+${durationPattern.source}$`, "i");

/** Accept an optional duration at the end of the name, e.g. "Review 1h15". */
export function proposedTask(task: DayTask): DayTask {
  const clean = task.label.trim();
  const match = suffix.exec(clean);
  if (!match) return { label: clean, minutes: task.minutes };
  return { label: match[1]!.trim(), minutes: readDuration(match[2], match[3], match[4]) };
}

/** A recurring list shares its durations. A check belongs to exactly one chosen day. */
export function toggleDayCheck(task: DayTask, date: string): DayTask {
  if (!parseIsoDay(date)) return task;
  const previous = task.completedOn ?? [];
  const completedOn = previous.includes(date) ? previous.filter((d) => d !== date) : [...previous, date];
  return { ...task, completedOn };
}

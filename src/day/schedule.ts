import type { ContextLang } from "@/context/types";
import { DAY_MINUTES, endMinute } from "./clock";

export interface DayTask {
  label: string;
  minutes: number | null;
  previous?: number;
  completedOn?: string[];
}
export interface BusyTime { label: string; start: number | null; end: number | null }
export interface DayPlan {
  lang: ContextLang;
  date: string;
  start: number | null;
  deadline: number | null;
  deadlineInvalid?: true;
  tasks: DayTask[];
  draft?: DayTask;
  busy: BusyTime[];
  split: boolean;
}

interface Span { start: number; end: number }
export interface DaySlot extends Span { task: number }
export interface Schedule {
  ready: true;
  start: number;
  deadline: number | null;
  finish: number;
  available: number | null;
  required: number;
  busy: Span[];
  slots: DaySlot[];
}
export type DayResult = Schedule | {
  ready: false;
  issue: "start" | "deadline" | "task" | "busy";
  inverted?: true;
};

function validClock(value: number | null, nextDay = false): value is number {
  return value !== null && Number.isInteger(value) && value >= 0 && value < DAY_MINUTES * (nextDay ? 2 : 1);
}

function mergeBusy(spans: Span[]) {
  const result: Span[] = [];
  for (const { start, end } of spans.sort((a, b) => a.start - b.start)) {
    const last = result.at(-1);
    if (last && last.end >= start) last.end = Math.max(last.end, end);
    else result.push({ start, end });
  }
  return result;
}

/** Minute-precise, half-open intervals. A pause can split a task, never shorten one. */
function place(start: number, durations: number[], busy: Span[], split: boolean, slots?: DaySlot[]) {
  let cursor = start;
  let next = 0;
  durations.forEach((duration, task) => {
    let remaining = duration;
    while (remaining > 0) {
      const gap = busy[next];
      if (gap && (gap.start <= cursor || (!split && cursor + remaining > gap.start))) {
        cursor = Math.max(cursor, gap.end);
        next++;
        continue;
      }
      const minutes = gap ? Math.min(remaining, gap.start - cursor) : remaining;
      slots?.push({ task, start: cursor, end: cursor + minutes });
      remaining -= minutes;
      cursor += minutes;
    }
  });
  return cursor;
}

export function scheduleDay(day: DayPlan): DayResult {
  const { start, deadline, tasks } = day;
  if (!validClock(start)) return { ready: false, issue: "start" };
  if (day.deadlineInvalid || (deadline !== null && !validClock(deadline, true))) return { ready: false, issue: "deadline" };
  const limit = deadline === null ? null : endMinute(deadline);
  if (limit !== null && limit <= start) return { ready: false, issue: "deadline", inverted: true };
  const spans: Span[] = [];
  for (const block of day.busy) {
    if (!validClock(block.start, true) || !validClock(block.end, true)) {
      return { ready: false, issue: "busy" };
    }
    const end = endMinute(block.end);
    if (end <= block.start) return { ready: false, issue: "busy" };
    spans.push({ start: block.start, end });
  }
  const busy = mergeBusy(spans);
  const durations = tasks.map(({ minutes }) => minutes ?? 0);
  if (tasks.some((task) => !task.label.trim()) ||
    durations.some((n) => !Number.isInteger(n) || n < 1 || n > 1440)) return { ready: false, issue: "task" };
  const required = durations.reduce((total, n) => total + n, 0);
  const available = limit === null ? null : busy.reduce((free, span) =>
    free - Math.max(0, Math.min(limit, span.end) - Math.max(start, span.start)), limit - start);
  const slots: DaySlot[] = [];
  const finish = place(start, durations, busy, day.split, slots);
  return { ready: true, start, deadline: limit, finish, required, available, slots, busy };
}

/** Find the smallest feasible single edit. Prefer the longest task when equally effective. */
export function trimOption(day: DayPlan, plan = scheduleDay(day)): { task: number; minutes: number } | null {
  if (!plan.ready || plan.deadline === null || plan.available === null || plan.finish <= plan.deadline) return null;
  const { start, deadline, busy } = plan;
  const durations = day.tasks.map((task) => task.minutes ?? 0);
  const minimum = Math.max(1, plan.required - plan.available);
  let best: { task: number; minutes: number } | null = null;
  let cut = Infinity;
  let longest = 0;
  for (const [task, duration] of durations.entries()) {
    if (day.tasks[task]?.completedOn?.includes(day.date)) continue;
    if (duration <= minimum || (cut === minimum && duration <= longest)) continue;
    let low = minimum;
    let high = Math.min(duration - 1, cut - Number(duration <= longest));
    // Feasibility is monotone even when an entire job jumps to the other side of a meeting.
    while (low <= high) {
      const delta = Math.floor((low + high) / 2);
      durations[task] = duration - delta;
      if (place(start, durations, busy, day.split) <= deadline) {
        best = { task, minutes: duration - delta };
        cut = delta;
        longest = duration;
        high = delta - 1;
      } else low = delta + 1;
    }
    durations[task] = duration;
  }
  return best;
}

import { scheduleDay, type DayPlan } from "./schedule";

type Latest = { start: number; finish: number } | "impossible" | null;
const DAY = 1440;

// Reflect [a,b) to [DAY-b,DAY-a). The clock encodes both day boundaries as 00:00.
function mirror(minute: number | null): number | null {
  return minute === null || minute === 0 ? minute : DAY - minute;
}

/**
 * For a fixed task order, the earliest finish in a mirrored day is the latest
 * start in the original. Reuse the same split, overlap and validation rules.
 * Replaying forward proves feasibility and gives the actual finish, which
 * can precede the deadline when a whole task must fit before a meeting.
 */
export function latestStart(day: DayPlan): Latest {
  if (!day.date || !day.tasks.length || day.tasks.some(task => task.completedOn?.includes(day.date))) return null;
  const backward = scheduleDay({
    ...day, start: mirror(day.deadline), deadline: 0,
    tasks: [...day.tasks].reverse(),
    busy: day.busy.map(({ label, start, end }) => ({ label, start: mirror(end), end: mirror(start) })),
  });
  if (!backward.ready) return null;
  const start = DAY - backward.finish;
  if (start < 0) return "impossible";
  const forward = scheduleDay({ ...day, start });
  return forward.ready && forward.finish <= forward.deadline ? { start, finish: forward.finish } : null;
}

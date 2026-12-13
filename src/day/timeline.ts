import type { Schedule } from "./schedule";

export function visibleSlots(plan: Schedule, task: number) {
  const limit = plan.deadline;
  return plan.slots.filter((slot) => slot.task === task).flatMap(({ start, end }) => {
    if (limit === null || end <= limit) return [{ start, end, late: false }];
    if (start >= limit) return [{ start, end, late: true }];
    return [{ start, end: limit, late: false }, { start: limit, end, late: true }];
  });
}

export function dragMinutes(from: number, minutes: number, to: number, busy: Schedule["busy"]): number {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const active = busy.reduce((total, span) =>
    total - Math.max(0, Math.min(high, span.end) - Math.max(low, span.start)), high - low);
  return Math.max(1, Math.min(1440, Math.round(minutes + active * Math.sign(to - from))));
}

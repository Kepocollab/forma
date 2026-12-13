import { addDays, parseIsoDay } from "@/plan/planDates";
import { atMinute, DAY_MINUTES } from "./clock";
import { scheduleDay, type DayPlan } from "./schedule";

function escapeText(label: string): string {
  return label.replace(/[\\,;]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");
}

function fold(line: string): string {
  const encoder = new TextEncoder();
  let output = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      output += "\r\n ";
      size = 1;
    }
    output += char;
    size += bytes;
  }
  return output;
}

function calendarKey(id: string) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

/** Floating local times. Export task fragments only, leaving existing appointments untouched. */
export function dayCalendar(day: DayPlan, workspaceId: string, now = new Date()): string | null {
  const plan = scheduleDay(day);
  if (!plan.ready || !parseIsoDay(day.date) || !parseIsoDay(addDays(day.date, Math.floor(plan.finish / DAY_MINUTES))) ||
    day.tasks.every((t) => t.completedOn?.includes(day.date))) return null;
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Forma//Day Planner//EN", "CALSCALE:GREGORIAN"];
  const key = calendarKey(workspaceId);
  const fragments = new Map<number, number>();
  for (const { task, start, end } of plan.slots) {
    if (day.tasks[task]?.completedOn?.includes(day.date)) continue;
    const part = (fragments.get(task) ?? 0) + 1;
    fragments.set(task, part);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${key}-${day.date}-${task}-${part}@forma.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${atMinute(day.date, start)}`,
      `DTEND:${atMinute(day.date, end)}`,
      `SUMMARY:${escapeText(day.tasks[task]!.label)}`,
      "CLASS:PRIVATE",
      "END:VEVENT",
    );
  }
  return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}

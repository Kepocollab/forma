import { addDays, toIso } from "@/plan/planDates";

export function localToday(now = new Date()): string {
  return toIso({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}

export const DAY_MINUTES = 1440;

export function asMinutes(raw: string): number | null {
  const clean = raw.replace(/\s+/g, "").toLowerCase();
  if (clean === "midi" || clean === "noon") return 720;
  if (clean === "minuit" || clean === "midnight") return 0;
  const match = /^(\d{1,2})(?::(\d{2})|h(?:eures?)?(\d{1,2})?)?(am|pm)?$/.exec(clean);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2] || match[3] || 0);
  if (match[4]) {
    if (hours > 12 || hours < 1) return null;
    hours = hours % 12 + (match[4] === "pm" ? 12 : 0);
  }
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

export function clock(minutes: number | null): string {
  if (minutes === null) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
}

/** Existing clock strings are unchanged; +1 identifies the next calendar day explicitly. */
export function asDayMinute(raw: string): number | null {
  const tagged = raw.trim().endsWith("+1");
  const value = asMinutes(tagged ? raw.trim().slice(0, -2) : raw);
  return value === null ? null : value + (tagged ? DAY_MINUTES : 0);
}

export function dayMinuteText(minutes: number | null): string {
  return clock(minutes) + (minutes !== null && minutes >= DAY_MINUTES ? "+1" : "");
}

/** A legacy 00:00 end is the exclusive boundary, not a start at minute zero. */
export function endMinute(value: number): number {
  return value === 0 ? DAY_MINUTES : value;
}

export function atMinute(date: string, minutes: number): string {
  return `${addDays(date, Math.floor(minutes / 1440)).replaceAll("-", "")}T${clock(minutes).replace(":", "")}00`;
}

export function timeLabel(minutes: number, fr?: boolean): string {
  const days = Math.floor(minutes / DAY_MINUTES);
  if (!days) return clock(minutes);
  const rollover = fr === undefined ? `+${days}`
    : days === 1 ? fr ? "le lendemain" : "next day" : fr ? `+${days} j` : `+${days} days`;
  return `${clock(minutes)} ${rollover}`;
}

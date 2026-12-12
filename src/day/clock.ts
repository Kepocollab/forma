import { addDays, toIso } from "@/plan/planDates";

export function localToday(now = new Date()): string {
  return toIso({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}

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

export function atMinute(date: string, minutes: number): string {
  return `${addDays(date, Math.floor(minutes / 1440)).replaceAll("-", "")}T${clock(minutes).replace(":", "")}00`;
}

export function timeLabel(minutes: number): string {
  return clock(minutes) + (minutes >= 1440 ? ` +${Math.floor(minutes / 1440)}` : "");
}

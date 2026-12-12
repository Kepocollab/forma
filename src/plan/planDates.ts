import type { PlanLang } from "./planTypes";

const DAY_MS = 86_400_000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const FR_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const FR_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const EN_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EN_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

/** Parses a strict ISO calendar date (YYYY-MM-DD) and rejects impossible days such as 2027-02-30. */
export function parseIsoDay(value: string): CalendarDay | null {
  const match = ISO_RE.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}

export function toIso(day: CalendarDay): string {
  return `${String(day.year).padStart(4, "0")}-${String(day.month).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`;
}

/** Adds whole calendar days in UTC so daylight-saving changes never shift a date. */
export function addDays(iso: string, offset: number): string {
  const base = parseIsoDay(iso);
  if (!base) return iso;
  const ms = Date.UTC(base.year, base.month - 1, base.day) + offset * DAY_MS;
  const date = new Date(ms);
  return toIso({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() });
}

export function dayDiff(from: string, to: string): number {
  const a = parseIsoDay(from);
  const b = parseIsoDay(to);
  if (!a || !b) return 0;
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS);
}

/** Day number 1 is the project start date; the returned ISO date is that calendar day. */
export function isoForDay(start: string, dayNumber: number): string {
  return addDays(start, dayNumber - 1);
}

export function weekdayIndex(iso: string): number {
  const d = parseIsoDay(iso);
  if (!d) return 0;
  return (new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() + 6) % 7;
}

export function formatDay(iso: string, lang: PlanLang, long = true): string {
  const d = parseIsoDay(iso);
  if (!d) return iso;
  if (lang === "fr") return `${d.day} ${(long ? FR_LONG : FR_SHORT)[d.month - 1]}`;
  return `${(long ? EN_LONG : EN_SHORT)[d.month - 1]} ${d.day}`;
}

export function monthLabel(iso: string, lang: PlanLang): string {
  const d = parseIsoDay(iso);
  if (!d) return iso;
  const name = (lang === "fr" ? FR_LONG : EN_LONG)[d.month - 1] ?? "";
  return `${lang === "fr" ? name.charAt(0).toUpperCase() + name.slice(1) : name} ${d.year}`;
}

/** "3 – 7 mai", "30 avr. – 2 mai", "May 3 – 7", "Apr 30 – May 2". End is inclusive. */
export function formatRange(startIso: string, endIso: string, lang: PlanLang): string {
  const a = parseIsoDay(startIso);
  const b = parseIsoDay(endIso);
  if (!a || !b) return `${startIso} – ${endIso}`;
  if (startIso === endIso) return formatDay(startIso, lang, false);
  const sameMonth = a.year === b.year && a.month === b.month;
  const yearSuffix = (d: CalendarDay) => (a.year !== b.year ? ` ${d.year}` : "");
  if (lang === "fr") {
    if (sameMonth) return `${a.day} – ${b.day} ${FR_SHORT[b.month - 1]}`;
    return `${a.day} ${FR_SHORT[a.month - 1]}${yearSuffix(a)} – ${b.day} ${FR_SHORT[b.month - 1]}${yearSuffix(b)}`;
  }
  if (sameMonth) return `${EN_SHORT[a.month - 1]} ${a.day} – ${b.day}`;
  return `${EN_SHORT[a.month - 1]} ${a.day}${yearSuffix(a)} – ${EN_SHORT[b.month - 1]} ${b.day}${yearSuffix(b)}`;
}

export function formatDelta(days: number, lang: PlanLang): string {
  if (days === 0) return "";
  const sign = days > 0 ? "+" : "−";
  const unit = lang === "fr" ? "j" : "d";
  return `${sign}${Math.abs(days)} ${unit}`;
}

export function durationLabel(days: number, lang: PlanLang): string {
  if (lang === "fr") return `${days} j`;
  return `${days} d`;
}

const FR_MONTH_WORDS: Record<string, number> = {
  janvier: 1, janv: 1, fevrier: 2, février: 2, fevr: 2, févr: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6,
  juillet: 7, juil: 7, aout: 8, août: 8, septembre: 9, sept: 9, octobre: 10, oct: 10, novembre: 11, nov: 11,
  decembre: 12, décembre: 12, dec: 12, déc: 12,
};
const EN_MONTH_WORDS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11,
  nov: 11, december: 12, dec: 12,
};

export function monthFromWord(word: string): number | null {
  const key = word.toLowerCase().replace(/\.$/, "");
  return FR_MONTH_WORDS[key] ?? EN_MONTH_WORDS[key] ?? null;
}

export function todayIso(now: Date = new Date()): string {
  return toIso({ year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() });
}

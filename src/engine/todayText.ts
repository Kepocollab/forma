import { timeLabel } from "@/day/clock";
import { money } from "@/ledger/format";
import { formatDay, parseIsoDay } from "@/plan/planDates";

/** One sentence never grows past this width; both languages are written to fit. */
export const MAX_CLAUSE_CHARS = 48;
const LABEL_CHARS = 18;

export type DigestLang = "fr" | "en";

/** "Montage vidéo", "Montage…" — a workspace title that can lead a sentence. */
export function shortLabel(title: string, fallback: string): string {
  const clean = title.replace(/\s+/gu, " ").trim() || fallback;
  return clean.length <= LABEL_CHARS ? clean : `${clean.slice(0, LABEL_CHARS - 1).trimEnd()}…`;
}

/** "Label · headline", dropping the label before the headline ever overflows. */
export function fitText(label: string, headline: string): string {
  const joined = label ? `${label} · ${headline}` : headline;
  const text = joined.length <= MAX_CLAUSE_CHARS ? joined : headline;
  return text.length <= MAX_CLAUSE_CHARS ? text : `${text.slice(0, MAX_CLAUSE_CHARS - 1).trimEnd()}…`;
}

/**
 * Keeps the tail (amount, due day) intact and only trims the label first.
 * A tail that cannot fit on its own is returned whole: never cut an amount.
 */
export function fitTail(label: string, tail: string): string {
  if (tail.length > MAX_CLAUSE_CHARS) return tail;
  if (!label) return tail;
  const room = MAX_CLAUSE_CHARS - tail.length - 1;
  if (room < 2) return tail;
  const fitted = label.length <= room ? label : `${label.slice(0, room - 1).trimEnd()}…`;
  const text = `${fitted} ${tail}`;
  return text.length <= MAX_CLAUSE_CHARS ? text : tail;
}

export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours} h${rest ? ` ${String(rest).padStart(2, "0")}` : ""}` : `${minutes} min`;
}

/*
 * Snapshot values are stored as language-independent tokens:
 *   day     "d:ok:660" (finish minute), "d:late:30" (delay), "d:done"
 *   project "due:2026-12-05" (ISO release date)
 *   spend   "amt:EUR:1800" (integer cents)
 * Older builds stored display strings ("Done by 11:00", "Fin à 11:00").
 * Those still decode to the same canonical value so a real change survives the
 * upgrade and a language switch never fakes one; anything unrecognised is
 * treated as absent instead of reporting a phantom change.
 */

type DayKind = "ok" | "late" | "done";
interface DayValue { kind: DayKind; minutes: number }

const DAY_TOKEN = /^d:(ok|late|done)(?::(\d+))?$/;
const DUE_TOKEN = /^due:(\d{4})-(\d{2})-(\d{2})$/;
const SPEND_TOKEN = /^amt:([A-Za-z]{3}):(-?\d+)$/;

function readableMinutes(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= 100_000;
}

function encodedDay(value: string): DayValue | null {
  const match = DAY_TOKEN.exec(value);
  if (!match) return null;
  const kind = match[1];
  if (kind === "done") return match[2] === undefined ? { kind: "done", minutes: 0 } : null;
  if (!match[2] || (kind !== "ok" && kind !== "late")) return null;
  const minutes = Number(match[2]);
  return readableMinutes(minutes) ? { kind, minutes } : null;
}

function durationMinutes(text: string): number | null {
  const short = /^(\d+) min$/u.exec(text);
  if (short?.[1]) {
    const minutes = Number(short[1]);
    return readableMinutes(minutes) ? minutes : null;
  }
  const hours = /^(\d+) h(?: (\d{1,2}))?$/u.exec(text);
  if (!hours?.[1]) return null;
  const rest = hours[2] === undefined ? 0 : Number(hours[2]);
  if (rest > 59) return null;
  const minutes = Number(hours[1]) * 60 + rest;
  return readableMinutes(minutes) ? minutes : null;
}

function legacyDay(value: string): DayValue | null {
  if (value === "Day complete" || value === "Journée terminée") return { kind: "done", minutes: 0 };
  const doneBy = /^(?:Done by|Fin à) (\d{1,2}):(\d{2})(?: (?:next day|\+(\d+)))?$/u.exec(value);
  if (doneBy?.[1] && doneBy[2]) {
    const hours = Number(doneBy[1]);
    const minutes = Number(doneBy[2]);
    if (hours > 23 || minutes > 59) return null;
    const extra = doneBy[3] ? Number(doneBy[3]) * 1440 : 0;
    return { kind: "ok", minutes: hours * 60 + minutes + extra };
  }
  const late = /^(.+) (?:late|de retard)$/u.exec(value);
  if (late?.[1]) {
    const minutes = durationMinutes(late[1]);
    if (minutes !== null) return { kind: "late", minutes };
  }
  return null;
}

function dayText(value: DayValue, lang: DigestLang): string {
  const fr = lang === "fr";
  if (value.kind === "done") return fr ? "Journée terminée" : "Day complete";
  if (value.kind === "late") return `${durationText(value.minutes)} ${fr ? "de retard" : "late"}`;
  return `${fr ? "Fin à" : "Done by"} ${timeLabel(value.minutes)}`;
}

function encodedDue(value: string): string | null {
  const match = DUE_TOKEN.exec(value);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  return parseIsoDay(iso) ? iso : null;
}

function spendText(value: string, lang: DigestLang): string | null {
  const match = SPEND_TOKEN.exec(value);
  if (!match?.[1] || !match[2]) return null;
  const cents = Number(match[2]);
  if (!Number.isInteger(cents)) return null;
  try {
    return money(cents, { lang, currency: match[1].toUpperCase() });
  } catch {
    return null;
  }
}

/** Canonical comparison value: both dialects agree on minute, tone and date. */
export function snapshotValueKey(key: string, value: string): string | null {
  if (key === "day") {
    const day = encodedDay(value) ?? legacyDay(value);
    return day ? `day|${day.kind}|${day.minutes}` : null;
  }
  if (key === "project") {
    const due = encodedDue(value);
    return due ? `due|${due}` : null;
  }
  if (key === "spend") {
    const match = SPEND_TOKEN.exec(value);
    if (!match?.[1] || !match[2] || !Number.isInteger(Number(match[2]))) return null;
    return `amt|${match[1].toUpperCase()}|${Number(match[2])}`;
  }
  return null;
}

/** Renders a stored value in the language the interface uses right now. */
export function formatSnapshotValue(key: string, value: string, lang: DigestLang): string | null {
  if (key === "day") {
    const parsed = encodedDay(value) ?? legacyDay(value);
    return parsed ? dayText(parsed, lang) : null;
  }
  if (key === "project") {
    const due = encodedDue(value);
    return due ? `${lang === "fr" ? "Fin le" : "Ends"} ${formatDay(due, lang)}` : null;
  }
  if (key === "spend") return spendText(value, lang);
  return null;
}

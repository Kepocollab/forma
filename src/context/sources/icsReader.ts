import type { ContextLang, LocalSource, RetentionMode, SourceExcerpt } from "../types";
import { computeFingerprint, makeSourceId } from "./limits";

function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export interface IcsBusySlot { label: string; start: number; end: number }
type Stamp = { y: number; mo: number; d: number; h: number; mi: number; dateOnly: boolean; utc: boolean; tzid?: string };
type Point = { date: string; minutes: number; day: number };
type RawEvent = { props: Map<string, string>; startParams: string; endParams: string; exdates: Stamp[] };

const DAY = 86_400_000;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const zones = new Map<string, Intl.DateTimeFormat | null>();
const pad = (value: number) => String(value).padStart(2, "0");
const iso = (y: number, mo: number, d: number) => `${y}-${pad(mo)}-${pad(d)}`;
const dayOf = (y: number, mo: number, d: number) => Math.floor(Date.UTC(y, mo - 1, d) / DAY);
const clockOf = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** `YYYYMMDD`, `YYYYMMDDTHHMMSS`, optional trailing `Z`, with `TZID`/`VALUE=DATE` parameters. */
function parseStamp(value: string, params = ""): Stamp | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/i.exec(value.trim());
  if (!match) return null;
  const dateOnly = !match[4] || /VALUE=DATE(?!-TIME)/i.test(params);
  const tzid = /TZID=([^;:]+)/i.exec(params)?.[1]?.replace(/^"|"$/g, "");
  return { y: Number(match[1]), mo: Number(match[2]), d: Number(match[3]), h: dateOnly ? 0 : Number(match[4]), mi: dateOnly ? 0 : Number(match[5]), dateOnly, utc: Boolean(match[7]), ...(tzid ? { tzid } : {}) };
}

/** Converts a wall time in a real IANA zone to local time; unknown Windows names fall back to the wall clock. */
function zoneOffset(tzid: string, instant: number): number | null {
  if (!zones.has(tzid)) {
    try {
      zones.set(tzid, new Intl.DateTimeFormat("en-US", { timeZone: tzid, hourCycle: "h23", year: "numeric",
        month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } catch { zones.set(tzid, null); }
  }
  const format = zones.get(tzid);
  if (!format) return null;
  const parts: Record<string, number> = {};
  for (const part of format.formatToParts(new Date(instant))) parts[part.type] = Number(part.value);
  return Date.UTC(parts.year ?? 0, (parts.month ?? 1) - 1, parts.day ?? 1, (parts.hour ?? 0) % 24,
    parts.minute ?? 0, parts.second ?? 0) - instant;
}

function point(stamp: Stamp): Point {
  const wall = { date: iso(stamp.y, stamp.mo, stamp.d), minutes: stamp.h * 60 + stamp.mi, day: dayOf(stamp.y, stamp.mo, stamp.d) };
  if (!stamp.utc && !stamp.tzid) return wall;
  const wallMs = Date.UTC(stamp.y, stamp.mo - 1, stamp.d, stamp.h, stamp.mi, 0);
  let instant = wallMs;
  if (stamp.tzid && !stamp.utc) for (let i = 0; i < 2; i += 1) {
    const offset = zoneOffset(stamp.tzid, instant);
    if (offset === null) return wall;
    instant = wallMs - offset;
  }
  const local = new Date(instant);
  return { date: iso(local.getFullYear(), local.getMonth() + 1, local.getDate()), minutes: local.getHours() * 60 + local.getMinutes(), day: dayOf(local.getFullYear(), local.getMonth() + 1, local.getDate()) };
}

function readEvents(raw: string): RawEvent[] {
  const events: RawEvent[] = [];
  let current: RawEvent | null = null;
  for (const line of raw.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const head = line.slice(0, colon);
    const semi = head.indexOf(";");
    const name = (semi < 0 ? head : head.slice(0, semi)).trim().toUpperCase();
    const params = semi < 0 ? "" : head.slice(semi + 1);
    const value = line.slice(colon + 1).trim();
    if (name === "BEGIN" && value.toUpperCase() === "VEVENT") {
      current = { props: new Map(), startParams: "", endParams: "", exdates: [] };
    } else if (name === "END" && value.toUpperCase() === "VEVENT") {
      if (current) events.push(current);
      current = null;
    } else if (current) {
      current.props.set(name, value);
      if (name === "DTSTART") current.startParams = params;
      else if (name === "DTEND") current.endParams = params;
      else if (name === "EXDATE") current.exdates.push(...value.split(",").map((part) => parseStamp(part, params)).filter((stamp): stamp is Stamp => stamp !== null));
    }
  }
  return events;
}

function ruleFields(value: string): Record<string, string> {
  return Object.fromEntries(value.split(";").flatMap((part) => {
    const eq = part.indexOf("=");
    return eq > 0 ? [[part.slice(0, eq).toUpperCase(), part.slice(eq + 1).toUpperCase()]] : [];
  }));
}

function durationMinutes(value: string): number {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(value.trim());
  return match ? Number(match[1] ?? 0) * 1440 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0) +
    Math.round(Number(match[4] ?? 0) / 60) : 0;
}

/** Returns the event's local start for the target day, or null when the rule excludes it. */
function occurrence(event: RawEvent, target: Point): Point | null {
  const startValue = event.props.get("DTSTART");
  const stamp = startValue ? parseStamp(startValue, event.startParams) : null;
  if (!stamp || stamp.dateOnly) return null;
  const start = point(stamp);
  const delta = target.day - start.day;
  if (delta < 0) return null;
  const rrule = event.props.get("RRULE");
  if (!rrule) {
    if (start.date !== target.date) return null;
  } else {
    const rule = ruleFields(rrule);
    const interval = Math.max(1, Number.parseInt(rule.INTERVAL ?? "1", 10) || 1);
    if (rule.FREQ === "DAILY") {
      if (delta % interval) return null;
    } else if (rule.FREQ === "WEEKLY") {
      if (Math.floor(delta / 7) % interval) return null;
      const weekday = WEEKDAYS[new Date(target.day * DAY).getUTCDay()] ?? "";
      const origin = WEEKDAYS[new Date(start.day * DAY).getUTCDay()] ?? "";
      const byday = (rule.BYDAY ?? "").split(",").filter(Boolean);
      if (byday.length ? !byday.includes(weekday) : weekday !== origin) return null;
    } else return null;
    const until = rule.UNTIL ? parseStamp(rule.UNTIL) : null;
    if (until) {
      const limit = point(until);
      if (target.date > limit.date || (!until.dateOnly && target.date === limit.date && start.minutes > limit.minutes)) return null;
    }
  }
  const excluded = event.exdates.some((exdate) => point(exdate).date === target.date
    && (exdate.dateOnly || point(exdate).minutes === start.minutes));
  return excluded ? null : start;
}

function slotOf(event: RawEvent, target: Point): IcsBusySlot | null {
  const status = event.props.get("STATUS")?.toUpperCase();
  if (status === "CANCELLED" || event.props.get("TRANSP")?.toUpperCase() === "TRANSPARENT") return null;
  const start = occurrence(event, target);
  if (!start) return null;
  const startMinutes = Math.max(0, Math.min(1439, start.minutes));
  const endValue = event.props.get("DTEND");
  const endStamp = endValue ? parseStamp(endValue, event.endParams) : null;
  const end = endStamp ? point(endStamp) : null;
  const span = end ? (end.day - start.day) * 1440 + end.minutes - start.minutes : durationMinutes(event.props.get("DURATION") ?? "");
  const endMinutes = Math.min(1440, Math.max(startMinutes, startMinutes + span));
  if (endMinutes <= startMinutes) return null;
  const label = (event.props.get("SUMMARY") ?? "").replace(/\\([,;\\nN])/g, (_match, code: string) =>
    code === "n" || code === "N" ? " " : code).replace(/[|\n\r\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return { label, start: startMinutes, end: endMinutes };
}

/** Sorted, deduplicated busy slots for one local day, hard-capped at 24 like `readBusy`. */
export function parseIcsBusy(raw: string, targetDate: string, limit = 24): IcsBusySlot[] {
  const [y, mo, d] = targetDate.split("-").map(Number);
  if (!y || !mo || !d) return [];
  const target = { date: targetDate, minutes: 0, day: dayOf(y, mo, d) };
  const slots = readEvents(raw).map((event) => slotOf(event, target)).filter((slot): slot is IcsBusySlot => slot !== null);
  const unique = new Map(slots.map((slot) => [`${slot.start}-${slot.end}-${slot.label}`, slot]));
  return [...unique.values()].sort((a, b) => a.start - b.start || a.end - b.end || a.label.localeCompare(b.label))
    .slice(0, Math.max(1, Math.min(24, limit)));
}

export function readIcsSource(params: {
  ownerWorkspaceId: string; title: string; rawText: string; sizeBytes: number;
  targetDate?: string; retention?: RetentionMode; lang?: ContextLang;
}): { source: LocalSource; excerpts: SourceExcerpt[] } {
  const targetDate = params.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(params.targetDate) ? params.targetDate : localToday();
  const raw = params.rawText.startsWith("\uFEFF") ? params.rawText.slice(1) : params.rawText;
  const slots = parseIcsBusy(raw, targetDate);
  const count = slots.length;
  const plural = count > 1 ? "s" : "";
  const fr = params.lang !== "en";
  const text = slots.map((slot) => `${clockOf(slot.start)}-${clockOf(slot.end)} ${slot.label}`).join("\n");
  const source: LocalSource = { id: makeSourceId("ics"), ownerWorkspaceId: params.ownerWorkspaceId, version: 1,
    kind: "text", title: params.title, availability: "ready", retention: params.retention ?? "memory",
    fingerprint: computeFingerprint(raw), sizeBytes: params.sizeBytes, mimeType: "text/calendar",
    rowCount: count, addedAt: Date.now(), rawText: raw };
  const excerpt: SourceExcerpt = { id: makeSourceId("exc"), sourceId: source.id, version: 1,
    label: count ? fr ? `${count} créneau${count > 1 ? "x" : ""} importé${plural}` : `${count} busy slot${plural}`
      : fr ? `Aucun créneau le ${targetDate}` : `No busy slot on ${targetDate}`,
    anchor: { kind: "text", start: 0, end: text.length, quote: text.slice(0, 140) },
    text, selected: count > 0 };
  return { source, excerpts: [excerpt] };
}

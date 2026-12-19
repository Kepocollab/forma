/* Forma · Logique partagée Gmail, Drive & Calendar (live OAuth + repli démo hors connexion). */
import { DEMO_MAILBOX, type DemoMail, type MailFolder } from "@/connectors/demo/mailbox";
import { DRIVE_FILES } from "@/connectors/demo/drive";
import { CALENDAR_EVENTS } from "@/connectors/demo/calendar";
import { EN_CALENDAR_EVENTS, EN_DEMO_MAILBOX, EN_DRIVE_FILES } from "@/connectors/demo/enWorkspaceSamples";
import { safeGoogleUrl, type GoogleCalendarEvent, type GoogleDriveFile, type GoogleGmailMessage } from "@/engine/googleBridgeClient";

export type WorkspaceLang = "fr" | "en";
export type GmailFilter = "inbox" | "unread" | "archive" | "trash" | "spam" | "all";
export interface GmailItem {
  readonly id: string; readonly folder: MailFolder; readonly from: string; readonly fromEmail: string;
  readonly time: string; readonly subject: string; readonly body: string; readonly attachment: string;
  readonly unread: boolean; readonly starred: boolean;
}
export interface GmailPersistedState {
  readonly order: readonly string[]; readonly archivedIds: readonly string[]; readonly filter: GmailFilter; readonly query: string;
}

const FR_MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."] as const;
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const FR_DAYS_SHORT = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"] as const;
const EN_DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const FR_DAYS_FULL = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"] as const;
const EN_DAYS_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const RECENT_FROM_ISO = "2026-12-13T00:00:00";

const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/gi, "oe").replace(/æ/gi, "ae").toLowerCase();
const queryTokens = (q: string): string[] => fold(q).split(/[^a-z0-9]+/).filter((t) => t.length > 0);
const monthDay = (iso: string) => ({ day: Number(iso.slice(8, 10)), month: Number(iso.slice(5, 7)) - 1 });
function formatMailTime(iso: string, lang: WorkspaceLang): string {
  if (iso >= RECENT_FROM_ISO) return iso.slice(11, 16);
  const { day, month } = monthDay(iso);
  return lang === "en" ? `${EN_MONTHS[month] ?? ""} ${day}`.trim() : `${day} ${FR_MONTHS[month] ?? ""}`.trim();
}
function formatLiveDate(raw: string, lang: WorkspaceLang, includeTime = true): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 16);
  if (includeTime && d.toDateString() === new Date().toDateString()) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  const m = d.getMonth(), day = d.getDate();
  return lang === "en" ? `${EN_MONTHS[m] ?? ""} ${day}`.trim() : `${day} ${FR_MONTHS[m] ?? ""}`.trim();
}

const QUERY_EXPANSIONS: Readonly<Record<string, readonly string[]>> = {
  facture: ["echeancier"], factures: ["echeancier"], bill: ["echeancier"], bills: ["echeancier"], invoice: ["echeancier"],
  bail: ["loyer"], baux: ["loyer"], lease: ["loyer"],
};
function scoreText(haystackRaw: string, needle: string, weight: number): number {
  const hay = fold(haystackRaw);
  if (!hay) return 0;
  let best = 0;
  for (const word of hay.split(/[^a-z0-9]+/)) {
    if (!word) continue;
    if (word === needle) return weight;
    if (needle.length >= 3 && word.startsWith(needle)) best = Math.max(best, weight * 0.8);
    else if (needle.length >= 4 && word.includes(needle)) best = Math.max(best, weight * 0.55);
  }
  return best === 0 && needle.length >= 4 && hay.includes(needle) ? weight * 0.45 : best;
}
function scoreFields(fields: readonly (readonly [string, number])[], tokens: readonly string[]): number {
  let total = 0;
  for (const token of tokens) {
    let best = 0;
    for (const [text, weight] of fields) best = Math.max(best, scoreText(text, token, weight));
    if (best === 0) for (const alt of QUERY_EXPANSIONS[token] ?? []) for (const [text, weight] of fields) best = Math.max(best, scoreText(text, alt, weight * 0.75));
    if (best <= 0) return 0;
    total += best;
  }
  return total;
}

function matchesGmailFilter(mail: DemoMail, filter: GmailFilter): boolean {
  if (filter === "inbox" || filter === "unread") return mail.folder === "inbox" && (filter === "inbox" || Boolean(mail.unread));
  return filter === "all" ? mail.folder !== "spam" : mail.folder === filter;
}
function toGmailItem(mail: DemoMail, lang: WorkspaceLang): GmailItem {
  return {
    id: mail.id, folder: mail.folder, from: mail.from, fromEmail: mail.fromEmail, time: formatMailTime(mail.date, lang),
    subject: mail.subject, body: mail.body, attachment: mail.attachment ?? "", unread: Boolean(mail.unread), starred: Boolean(mail.starred),
  };
}
const newestFirst = (a: DemoMail, b: DemoMail): number => b.date.localeCompare(a.date);

export function buildGmailItems(filter: GmailFilter, query: string, lang: WorkspaceLang = "fr"): GmailItem[] {
  const source = lang === "en" ? EN_DEMO_MAILBOX : DEMO_MAILBOX;
  const tokens = queryTokens(query);
  const pool = source.filter((mail) => matchesGmailFilter(mail, filter)).slice().sort(newestFirst);
  if (tokens.length === 0) return pool.map((mail) => toGmailItem(mail, lang));
  const rank = (list: readonly DemoMail[]): DemoMail[] =>
    list.map((mail) => ({ mail, score: scoreFields([[mail.from, 42], [mail.subject, 36], [mail.attachment ?? "", 26], [mail.body, 14]], tokens) }))
      .filter((e) => e.score > 0).sort((a, b) => b.score - a.score || newestFirst(a.mail, b.mail)).map((e) => e.mail);
  let matched = rank(pool);
  if (matched.length === 0) matched = rank(source.filter((m) => m.folder !== "spam").slice().sort(newestFirst));
  if (matched.length === 0) matched = source.filter((m) => m.folder === "inbox").slice().sort((a, b) => Number(Boolean(b.unread)) - Number(Boolean(a.unread)) || newestFirst(a, b));
  return matched.map((mail) => toGmailItem(mail, lang));
}

export function buildGmailLiveQuery(filter: GmailFilter, query: string): string {
  const prefix = filter === "unread" ? "is:unread" : filter === "archive" ? "-in:inbox" : filter === "trash" ? "in:trash" : filter === "spam" ? "in:spam" : filter === "inbox" ? "in:inbox" : "";
  return `${prefix} ${query.trim()}`.trim();
}
export function mapLiveGmailMessages(messages: readonly GoogleGmailMessage[], lang: WorkspaceLang = "fr"): GmailItem[] {
  return messages.map((msg) => {
    const m = /^"?([^"<]+?)"?\s*<([^>]+)>$/.exec(msg.from.trim());
    const from = m?.[1]?.trim() || msg.from.trim() || "Gmail", fromEmail = m?.[2]?.trim() || msg.from.trim();
    const folder: MailFolder = msg.folder === "archive" || msg.folder === "trash" || msg.folder === "spam" ? msg.folder : "inbox";
    return {
      id: msg.id, folder, from, fromEmail, time: formatLiveDate(msg.date, lang, true),
      subject: msg.subject || (lang === "en" ? "(No subject)" : "(Sans objet)"), body: msg.snippet,
      attachment: msg.hasAttachment ? (lang === "en" ? "Attachment" : "Pièce jointe") : "", unread: Boolean(msg.unread), starred: false,
    };
  });
}

export function reorderGmailStack(items: readonly GmailItem[], archivedIds: readonly string[], order: readonly string[]): GmailItem[] {
  const archived = new Set(archivedIds), visible = new Map<string, GmailItem>();
  for (const item of items) if (!archived.has(item.id)) visible.set(item.id, item);
  const result: GmailItem[] = [], used = new Set<string>();
  for (const id of order) { const item = visible.get(id); if (item && !used.has(id)) { result.push(item); used.add(id); } }
  for (const item of items) if (visible.has(item.id) && !used.has(item.id)) { result.push(item); used.add(item.id); }
  return result;
}
export function formatGmailCopy(item: GmailItem | undefined, lang: WorkspaceLang = "fr"): string {
  if (!item) return "";
  const attachLbl = lang === "en" ? "Attachment:" : "Pièce jointe :";
  return `${item.subject}\n${item.from} <${item.fromEmail}> · ${item.time}\n\n${item.body}${item.attachment ? `\n${attachLbl} ${item.attachment}` : ""}`;
}

export type DriveKind = "sheet" | "doc" | "pdf" | "folder";
export interface DriveDocItem {
  readonly id: string; readonly name: string; readonly shortTitle: string; readonly folder: string;
  readonly edited: string; readonly text: string; readonly kind: DriveKind; readonly kicker: string;
  readonly accent: string; readonly sub: string; readonly url?: string;
}
export interface DrivePersistedState { readonly focusId: string | null; }
const DRIVE_KICKER: Readonly<Record<DriveKind, string>> = { sheet: "TABLEUR", doc: "DOC", pdf: "PDF", folder: "DOSSIER" };
const DRIVE_KICKER_EN: Readonly<Record<DriveKind, string>> = { sheet: "SHEET", doc: "DOC", pdf: "PDF", folder: "FOLDER" };
const driveKicker = (kind: DriveKind, lang: WorkspaceLang): string => (lang === "en" ? DRIVE_KICKER_EN[kind] : DRIVE_KICKER[kind]);
const DRIVE_ACCENT: Readonly<Record<DriveKind, string>> = { sheet: "var(--ws-forest)", doc: "var(--ws-drive)", pdf: "var(--ws-cal)", folder: "var(--ws-gmail)" };
function driveKind(name: string): DriveKind {
  const l = name.toLowerCase();
  return l.endsWith(".gsheet") || l.includes("sheet") || l.includes("excel") ? "sheet" : l.endsWith(".pdf") || l.includes("pdf") ? "pdf" : l.endsWith(".gdoc") || l.includes("doc") || l.includes("slide") ? "doc" : "folder";
}
const driveShortTitle = (name: string): string => name.replace(/\.(gsheet|gdoc|pdf)$/i, "").replace(/\s+/g, " ").trim();
const toDriveItems = (list: readonly { readonly name: string; readonly folder: string; readonly edited: string; readonly text: string }[], lang: WorkspaceLang): DriveDocItem[] => list.map((file, index) => {
  const kind = driveKind(file.name), { day, month } = monthDay(file.edited);
  return {
    id: `d${index}`, name: file.name, shortTitle: driveShortTitle(file.name), folder: file.folder, edited: file.edited,
    text: file.text, kind, kicker: driveKicker(kind, lang), accent: DRIVE_ACCENT[kind],
    sub: lang === "en" ? `${file.folder} · ${EN_MONTHS[month] ?? ""} ${day}`.trim() : `${file.folder} · ${day} ${FR_MONTHS[month] ?? ""}`.trim(),
  };
});
const DRIVE_ITEMS: readonly DriveDocItem[] = toDriveItems(DRIVE_FILES, "fr");
const DRIVE_ITEMS_EN: readonly DriveDocItem[] = toDriveItems(EN_DRIVE_FILES, "en");
export function buildDriveDocs(query: string, lang: WorkspaceLang = "fr"): DriveDocItem[] {
  const items = lang === "en" ? DRIVE_ITEMS_EN : DRIVE_ITEMS, tokens = queryTokens(query);
  if (tokens.length === 0) return items.slice(0, 4);
  return items.slice().sort((a, b) => scoreFields([[b.name, 42], [b.folder, 26], [b.text, 18]], tokens) - scoreFields([[a.name, 42], [a.folder, 26], [a.text, 18]], tokens)).slice(0, 4);
}
export function mapLiveDriveFiles(files: readonly GoogleDriveFile[], lang: WorkspaceLang = "fr"): DriveDocItem[] {
  return files.slice(0, 4).map((f) => {
    const k = f.kind.toLowerCase();
    const kind: DriveKind = k.includes("sheet") ? "sheet" : k.includes("pdf") ? "pdf" : k.includes("folder") ? "folder" : driveKind(f.name);
    const owner = f.owner || "Google Drive", dateCopy = f.modified ? formatLiveDate(f.modified, lang, false) : "";
    const url = safeGoogleUrl(f.url) ?? undefined, sub = dateCopy ? `${owner} · ${dateCopy}` : owner;
    return {
      id: f.id, name: f.name, shortTitle: driveShortTitle(f.name) || f.name, folder: owner, edited: f.modified,
      text: sub, kind, kicker: driveKicker(kind, lang), accent: DRIVE_ACCENT[kind], sub, ...(url ? { url } : {}),
    };
  });
}
export const formatDriveCopy = (doc: DriveDocItem | undefined): string => (doc ? `${doc.name}\n${doc.sub}\n\n${doc.text}` : "");

export interface CalEvent {
  readonly id: string; readonly day: string; readonly title: string; readonly start: number; readonly dur: number;
  readonly ink: "drive" | "cal" | "forest" | "gmail"; readonly meta: string; readonly note: string;
  readonly visio: boolean; readonly htmlLink?: string;
}
export interface CalDayMeta {
  readonly iso: string; readonly shortFr: string; readonly shortEn: string; readonly num: number;
  readonly labelFr: string; readonly labelEn: string; readonly isToday: boolean; readonly nowMin?: number;
}
export interface CalGap { readonly start: number; readonly end: number; }
export interface CalendarPersistedState { readonly activeDay: string; readonly events: readonly CalEvent[]; }
export const CAL_START_MIN = 9 * 60;
export const CAL_END_MIN = 21 * 60;
export const CAL_DAYS: readonly CalDayMeta[] = [
  { iso: "2026-12-15", shortFr: "Mar", shortEn: "Tue", num: 15, labelFr: "Mardi 15 déc.", labelEn: "Tuesday, Dec 15", isToday: true, nowMin: 645 },
  { iso: "2026-12-16", shortFr: "Mer", shortEn: "Wed", num: 16, labelFr: "Mercredi 16 déc.", labelEn: "Wednesday, Dec 16", isToday: false },
  { iso: "2026-12-17", shortFr: "Jeu", shortEn: "Thu", num: 17, labelFr: "Jeudi 17 déc.", labelEn: "Thursday, Dec 17", isToday: false },
  { iso: "2026-12-18", shortFr: "Ven", shortEn: "Fri", num: 18, labelFr: "Vendredi 18 déc.", labelEn: "Friday, Dec 18", isToday: false },
  { iso: "2026-12-19", shortFr: "Sam", shortEn: "Sat", num: 19, labelFr: "Samedi 19 déc.", labelEn: "Saturday, Dec 19", isToday: false },
];
export function buildLiveCalDays(now = new Date()): readonly CalDayMeta[] {
  return Array.from({ length: 5 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const wd = d.getDay(), num = d.getDate(), m = d.getMonth();
    return {
      iso, shortFr: FR_DAYS_SHORT[wd] ?? "", shortEn: EN_DAYS_SHORT[wd] ?? "", num,
      labelFr: `${FR_DAYS_FULL[wd] ?? ""} ${num} ${FR_MONTHS[m] ?? ""}`.trim(),
      labelEn: `${EN_DAYS_FULL[wd] ?? ""}, ${EN_MONTHS[m] ?? ""} ${num}`.trim(),
      isToday: i === 0, ...(i === 0 ? { nowMin: now.getHours() * 60 + now.getMinutes() } : {}),
    };
  });
}
export function mapLiveCalEvents(events: readonly GoogleCalendarEvent[], dayIso: string, lang: WorkspaceLang = "fr"): CalEvent[] {
  const fr = lang !== "en";
  return events.map((ev) => {
    const sDate = new Date(ev.start), eDate = new Date(ev.end), hasTimes = !ev.allDay && !Number.isNaN(sDate.getTime());
    const rawStart = hasTimes ? sDate.getHours() * 60 + sDate.getMinutes() : CAL_START_MIN;
    const rawEnd = hasTimes && !Number.isNaN(eDate.getTime()) ? eDate.getHours() * 60 + eDate.getMinutes() : rawStart + 45;
    const start = Math.min(Math.max(rawStart, CAL_START_MIN), CAL_END_MIN - 15);
    const dur = Math.min(Math.max(15, rawEnd - rawStart), CAL_END_MIN - start);
    const visio = /meet\.google\.com|zoom\.us|teams\.microsoft|visio|meet/i.test(`${ev.location} ${ev.htmlLink} ${ev.title}`);
    const htmlLink = safeGoogleUrl(ev.htmlLink) ?? undefined;
    const meta = ev.location || (ev.allDay ? (fr ? "Toute la journée" : "All day") : "Google Calendar");
    return {
      id: ev.id, day: dayIso, title: ev.title || (fr ? "Événement" : "Event"), start, dur,
      ink: visio ? "cal" : ev.allDay ? "forest" : "drive", meta,
      note: ev.location ? `${ev.title} · ${ev.location}` : ev.title, visio, ...(htmlLink ? { htmlLink } : {}),
    };
  });
}
const EVENT_KEY_META: Readonly<Record<string, { readonly meta: string; readonly note: string; readonly ink: CalEvent["ink"] }>> = {
  "2026-12-15T570": { meta: "Visio · Équipe Pixelle", note: "Stand-up de l’équipe Pixelle en visio.", ink: "cal" },
  "2026-12-15T1140": { meta: "Salle Bloc Est", note: "Escalade avec Camille à la Salle Bloc Est.", ink: "forest" },
  "2026-12-16T840": { meta: "12 rue des Lilas, Paris 11e", note: "Entretien final Nordis au 12 rue des Lilas, Paris 11e.", ink: "drive" },
  "2026-12-17T750": { meta: "Café Oberkampf", note: "Déjeuner avec Inès (Atelier Lumen) au Café Oberkampf.", ink: "forest" },
  "2026-12-18T600": { meta: "Salle Horizon", note: "Revue de sprint à la Salle Horizon.", ink: "drive" },
  "2026-12-19T1080": { meta: "Rappel · avant le 20/12", note: "Résilier Club Forme+ avant le 20 décembre.", ink: "gmail" },
};
const EVENT_RE = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2})(?:\s*[–-]\s*(\d{2}):(\d{2}))?/;
const CAL_DAY_ISOS = new Set(CAL_DAYS.map((day) => day.iso));
export function buildInitialCalendarEvents(lang: WorkspaceLang = "fr"): CalEvent[] {
  if (lang === "en") return EN_CALENDAR_EVENTS.map((ev) => ({ ...ev }));
  const events: CalEvent[] = [];
  CALENDAR_EVENTS.forEach((raw) => {
    const match = EVENT_RE.exec(raw.when);
    if (!match) return;
    const [, day, hh = "0", mm = "0", eh, em] = match;
    if (!day || !CAL_DAY_ISOS.has(day)) return;
    const start = Number(hh) * 60 + Number(mm), end = eh !== undefined && em !== undefined ? Number(eh) * 60 + Number(em) : start + 60;
    const saved = EVENT_KEY_META[`${day}T${start}`], visio = /visio|meet/i.test(raw.where) || /visio|meet/i.test(raw.title);
    events.push({
      id: `cal-${day}-${start}`, day, title: raw.title, start, dur: Math.max(15, end - start),
      ink: saved?.ink ?? (visio ? "cal" : "drive"), meta: saved?.meta ?? (raw.where || (visio ? "Visio" : "Agenda")),
      note: saved?.note ?? (raw.where ? `${raw.title} · ${raw.where}` : raw.title), visio,
    });
  });
  return events;
}
export function computeCalGaps(events: readonly CalEvent[], dayMeta: CalDayMeta): CalGap[] {
  const sorted = events.slice().sort((a, b) => a.start - b.start), gaps: CalGap[] = [];
  let cursor = dayMeta.isToday && dayMeta.nowMin !== undefined ? Math.ceil(dayMeta.nowMin / 15) * 15 : CAL_START_MIN;
  for (const ev of sorted) { if (ev.start - cursor >= 45) gaps.push({ start: cursor, end: ev.start }); cursor = Math.max(cursor, ev.start + ev.dur); }
  if (CAL_END_MIN - cursor >= 45) gaps.push({ start: cursor, end: CAL_END_MIN });
  return gaps;
}
export const hasEventConflict = (ev: CalEvent, dayEvents: readonly CalEvent[]): boolean =>
  dayEvents.some((o) => o.id !== ev.id && o.day === ev.day && ev.start < o.start + o.dur && o.start < ev.start + ev.dur);
export const fmtHm = (min: number): string => {
  const r = Math.max(0, Math.round(min));
  return `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`;
};
export function formatCalendarCopy(dayLabel: string, events: readonly CalEvent[], lang: WorkspaceLang = "fr"): string {
  const sorted = events.slice().sort((a, b) => a.start - b.start);
  return sorted.length === 0 ? `${dayLabel}\n${lang === "en" ? "No events." : "Aucun événement."}` : [dayLabel, ...sorted.map((ev) => `${fmtHm(ev.start)}–${fmtHm(ev.start + ev.dur)} · ${ev.title}${ev.meta ? ` · ${ev.meta}` : ""}`)].join("\n");
}
export function parseWorkspaceJson<T>(raw: string | undefined): T | null {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return null;
  try { const parsed: unknown = JSON.parse(raw.trim()); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as T) : null; } catch { return null; }
}
export function normalizeCalendarState(value: unknown): CalendarPersistedState | null {
  if (!value || typeof value !== "object") return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.activeDay !== "string" || !Array.isArray(rec.events) || !CAL_DAYS.some((d) => d.iso === rec.activeDay)) return null;
  const events = rec.events.filter((item): item is CalEvent => {
    if (!item || typeof item !== "object") return false;
    const x = item as Record<string, unknown>, ink = x.ink;
    return typeof x.id === "string" && typeof x.day === "string" && typeof x.title === "string" && typeof x.meta === "string" && typeof x.note === "string" && typeof x.visio === "boolean"
      && typeof x.start === "number" && Number.isFinite(x.start) && typeof x.dur === "number" && Number.isFinite(x.dur) && (ink === "drive" || ink === "cal" || ink === "forest" || ink === "gmail");
  });
  return { activeDay: rec.activeDay, events };
}
export const fmtCalFree = (mins: number): string => { const h = Math.floor(mins / 60), m = mins % 60; return !h ? `${m}min` : m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`; };
export const calFreeBandCopy = (start: number, dur: number, fr: boolean): string => {
  const h = Math.floor(dur / 60), m = dur % 60, len = h && m ? `${h}h${String(m).padStart(2, "0")}` : h ? `${h}h` : `${m} min`;
  return `${len} ${fr ? "libre" : "free"} · ${fmtHm(start)}–${fmtHm(start + dur)}`;
};

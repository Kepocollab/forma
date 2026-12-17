/* Forma · Logique partagée Gmail, Drive & Calendar (données de démo synthétiques uniquement). */
import { DEMO_MAILBOX, type DemoMail, type MailFolder } from "@/connectors/demo/mailbox";
import { DRIVE_FILES } from "@/connectors/demo/drive";
import { CALENDAR_EVENTS } from "@/connectors/demo/calendar";

export type WorkspaceLang = "fr" | "en";
export type GmailFilter = "inbox" | "unread" | "archive" | "trash" | "spam" | "all";

export interface GmailItem {
  readonly id: string; readonly folder: MailFolder; readonly from: string; readonly fromEmail: string;
  readonly time: string; readonly subject: string; readonly body: string; readonly attachment: string;
  readonly unread: boolean; readonly starred: boolean;
}
export interface GmailPersistedState {
  readonly order: readonly string[]; readonly archivedIds: readonly string[];
  readonly filter: GmailFilter; readonly query: string;
}

const FR_MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."] as const;
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const RECENT_FROM_ISO = "2026-12-13T00:00:00";

function fold(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/gi, "oe").replace(/æ/gi, "ae").toLowerCase();
}
function queryTokens(query: string): string[] {
  return fold(query).split(/[^a-z0-9]+/).filter((token) => token.length > 0);
}
function monthDay(iso: string): { readonly day: number; readonly month: number } {
  return { day: Number(iso.slice(8, 10)), month: Number(iso.slice(5, 7)) - 1 };
}
function formatMailTime(iso: string, lang: WorkspaceLang): string {
  if (iso >= RECENT_FROM_ISO) return iso.slice(11, 16);
  const { day, month } = monthDay(iso);
  return lang === "en" ? `${EN_MONTHS[month] ?? ""} ${day}`.trim() : `${day} ${FR_MONTHS[month] ?? ""}`.trim();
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
    if (best === 0) {
      for (const alt of QUERY_EXPANSIONS[token] ?? []) {
        for (const [text, weight] of fields) best = Math.max(best, scoreText(text, alt, weight * 0.75));
      }
    }
    if (best <= 0) return 0;
    total += best;
  }
  return total;
}

function matchesGmailFilter(mail: DemoMail, filter: GmailFilter): boolean {
  if (filter === "inbox" || filter === "unread") return mail.folder === "inbox" && (filter === "inbox" || Boolean(mail.unread));
  if (filter === "all") return mail.folder !== "spam";
  return mail.folder === filter;
}
function toGmailItem(mail: DemoMail, lang: WorkspaceLang): GmailItem {
  return {
    id: mail.id, folder: mail.folder, from: mail.from, fromEmail: mail.fromEmail,
    time: formatMailTime(mail.date, lang), subject: mail.subject, body: mail.body,
    attachment: mail.attachment ?? "", unread: Boolean(mail.unread), starred: Boolean(mail.starred),
  };
}
const newestFirst = (a: DemoMail, b: DemoMail): number => b.date.localeCompare(a.date);

export function buildGmailItems(filter: GmailFilter, query: string, lang: WorkspaceLang = "fr"): GmailItem[] {
  const tokens = queryTokens(query);
  const pool = DEMO_MAILBOX.filter((mail) => matchesGmailFilter(mail, filter)).slice().sort(newestFirst);
  if (tokens.length === 0) return pool.map((mail) => toGmailItem(mail, lang));
  const rank = (list: readonly DemoMail[]): DemoMail[] =>
    list
      .map((mail) => ({ mail, score: scoreFields([[mail.from, 42], [mail.subject, 36], [mail.attachment ?? "", 26], [mail.body, 14]], tokens) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || newestFirst(a.mail, b.mail))
      .map((entry) => entry.mail);
  let matched = rank(pool);
  if (matched.length === 0) matched = rank(DEMO_MAILBOX.filter((mail) => mail.folder !== "spam").slice().sort(newestFirst));
  if (matched.length === 0) {
    matched = DEMO_MAILBOX.filter((mail) => mail.folder === "inbox")
      .slice()
      .sort((a, b) => Number(Boolean(b.unread)) - Number(Boolean(a.unread)) || newestFirst(a, b));
  }
  return matched.map((mail) => toGmailItem(mail, lang));
}

export function reorderGmailStack(items: readonly GmailItem[], archivedIds: readonly string[], order: readonly string[]): GmailItem[] {
  const archived = new Set(archivedIds);
  const visible = new Map<string, GmailItem>();
  for (const item of items) if (!archived.has(item.id)) visible.set(item.id, item);
  const result: GmailItem[] = [];
  const used = new Set<string>();
  for (const id of order) {
    const item = visible.get(id);
    if (item && !used.has(id)) { result.push(item); used.add(id); }
  }
  for (const item of items) {
    if (visible.has(item.id) && !used.has(item.id)) { result.push(item); used.add(item.id); }
  }
  return result;
}

export function formatGmailCopy(item: GmailItem | undefined): string {
  if (!item) return "";
  const attach = item.attachment ? `\nPièce jointe : ${item.attachment}` : "";
  return `${item.subject}\n${item.from} <${item.fromEmail}> · ${item.time}\n\n${item.body}${attach}`;
}

export type DriveKind = "sheet" | "doc" | "pdf" | "folder";
export interface DriveDocItem {
  readonly id: string; readonly name: string; readonly shortTitle: string; readonly folder: string;
  readonly edited: string; readonly text: string; readonly kind: DriveKind; readonly kicker: string;
  readonly accent: string; readonly sub: string;
}
export interface DrivePersistedState { readonly focusId: string | null; }

const DRIVE_KICKER: Readonly<Record<DriveKind, string>> = { sheet: "TABLEUR", doc: "DOC", pdf: "PDF", folder: "DOSSIER" };
const DRIVE_ACCENT: Readonly<Record<DriveKind, string>> = { sheet: "#1D6B52", doc: "#1E5A78", pdf: "#C2620A", folder: "#C84031" };
function driveKind(name: string): DriveKind {
  const lower = name.toLowerCase();
  if (lower.endsWith(".gsheet")) return "sheet";
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".gdoc")) return "doc";
  return "folder";
}
function driveShortTitle(name: string): string {
  return name.replace(/\.(gsheet|gdoc|pdf)$/i, "").replace(/\s+/g, " ").trim();
}

const DRIVE_ITEMS: readonly DriveDocItem[] = DRIVE_FILES.map((file, index) => {
  const kind = driveKind(file.name);
  const { day, month } = monthDay(file.edited);
  return {
    id: `d${index}`, name: file.name, shortTitle: driveShortTitle(file.name), folder: file.folder,
    edited: file.edited, text: file.text, kind, kicker: DRIVE_KICKER[kind], accent: DRIVE_ACCENT[kind],
    sub: `${file.folder} · ${day} ${FR_MONTHS[month] ?? ""}`.trim(),
  };
});

export function buildDriveDocs(query: string): DriveDocItem[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return DRIVE_ITEMS.slice(0, 4);
  const score = (doc: DriveDocItem): number => scoreFields([[doc.name, 42], [doc.folder, 26], [doc.text, 18]], tokens);
  return DRIVE_ITEMS.slice().sort((a, b) => score(b) - score(a)).slice(0, 4);
}
export function formatDriveCopy(doc: DriveDocItem | undefined): string {
  return doc ? `${doc.name}\n${doc.sub}\n\n${doc.text}` : "";
}

export interface CalEvent {
  readonly id: string; readonly day: string; readonly title: string; readonly start: number; readonly dur: number;
  readonly ink: "drive" | "cal" | "forest" | "gmail"; readonly meta: string; readonly note: string; readonly visio: boolean;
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
  { iso: "2026-12-15", shortFr: "Mar", shortEn: "Tue", num: 15, labelFr: "Mardi 15 déc.", labelEn: "Tuesday, Dec 15", isToday: true, nowMin: 10 * 60 + 45 },
  { iso: "2026-12-16", shortFr: "Mer", shortEn: "Wed", num: 16, labelFr: "Mercredi 16 déc.", labelEn: "Wednesday, Dec 16", isToday: false },
  { iso: "2026-12-17", shortFr: "Jeu", shortEn: "Thu", num: 17, labelFr: "Jeudi 17 déc.", labelEn: "Thursday, Dec 17", isToday: false },
  { iso: "2026-12-18", shortFr: "Ven", shortEn: "Fri", num: 18, labelFr: "Vendredi 18 déc.", labelEn: "Friday, Dec 18", isToday: false },
  { iso: "2026-12-19", shortFr: "Sam", shortEn: "Sat", num: 19, labelFr: "Samedi 19 déc.", labelEn: "Saturday, Dec 19", isToday: false },
];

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
export function buildInitialCalendarEvents(): CalEvent[] {
  const events: CalEvent[] = [];
  CALENDAR_EVENTS.forEach((raw) => {
    const match = EVENT_RE.exec(raw.when);
    if (!match) return;
    const [, day, hh = "0", mm = "0", eh, em] = match;
    if (!day || !CAL_DAY_ISOS.has(day)) return;
    const start = Number(hh) * 60 + Number(mm);
    const end = eh !== undefined && em !== undefined ? Number(eh) * 60 + Number(em) : start + 60;
    const saved = EVENT_KEY_META[`${day}T${start}`];
    const visio = /visio|meet/i.test(raw.where) || /visio|meet/i.test(raw.title);
    events.push({
      id: `cal-${day}-${start}`, day, title: raw.title, start, dur: Math.max(15, end - start),
      ink: saved?.ink ?? (visio ? "cal" : "drive"),
      meta: saved?.meta ?? (raw.where || (visio ? "Visio" : "Agenda")),
      note: saved?.note ?? (raw.where ? `${raw.title} · ${raw.where}` : raw.title), visio,
    });
  });
  return events;
}

export function computeCalGaps(events: readonly CalEvent[], dayMeta: CalDayMeta): CalGap[] {
  const sorted = events.slice().sort((a, b) => a.start - b.start);
  const gaps: CalGap[] = [];
  let cursor = dayMeta.isToday && dayMeta.nowMin !== undefined ? Math.ceil(dayMeta.nowMin / 15) * 15 : CAL_START_MIN;
  for (const ev of sorted) {
    if (ev.start - cursor >= 45) gaps.push({ start: cursor, end: ev.start });
    cursor = Math.max(cursor, ev.start + ev.dur);
  }
  if (CAL_END_MIN - cursor >= 45) gaps.push({ start: cursor, end: CAL_END_MIN });
  return gaps;
}

export function hasEventConflict(ev: CalEvent, dayEvents: readonly CalEvent[]): boolean {
  return dayEvents.some((other) => other.id !== ev.id && other.day === ev.day && ev.start < other.start + other.dur && other.start < ev.start + ev.dur);
}

export function fmtHm(min: number): string {
  const rounded = Math.max(0, Math.round(min));
  return `${String(Math.floor(rounded / 60)).padStart(2, "0")}:${String(rounded % 60).padStart(2, "0")}`;
}

export function formatCalendarCopy(dayLabel: string, events: readonly CalEvent[]): string {
  const sorted = events.slice().sort((a, b) => a.start - b.start);
  if (sorted.length === 0) return `${dayLabel}\nAucun événement.`;
  const lines = sorted.map((ev) => `${fmtHm(ev.start)}–${fmtHm(ev.start + ev.dur)} · ${ev.title}${ev.meta ? ` · ${ev.meta}` : ""}`);
  return [dayLabel, ...lines].join("\n");
}

export function parseWorkspaceJson<T>(raw: string | undefined): T | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

/* Routeur Google Workspace (GmailStack, DriveTray, CalendarPlanner) — large, ambigu, précis & multi-outils. */
import { buildFallbackProgram, buildPluginProgram } from "./outilsCatalog";

export type WorkspaceToolId = "gmail" | "drive" | "calendar";
export type WorkspaceLang = "fr" | "en";

export interface WorkspaceMeta {
  readonly id: WorkspaceToolId;
  readonly component: "GmailStack" | "DriveTray" | "CalendarPlanner";
  readonly label: "Gmail" | "Google Drive" | "Google Calendar";
  readonly stmtId: string;
  readonly stateVar: string;
}

export const ALL_WORKSPACE_IDS: readonly WorkspaceToolId[] = ["gmail", "drive", "calendar"] as const;
export const WORKSPACE_META: Readonly<Record<WorkspaceToolId, WorkspaceMeta>> = {
  gmail: { id: "gmail", component: "GmailStack", label: "Gmail", stmtId: "wGmail", stateVar: "$stGmail" },
  drive: { id: "drive", component: "DriveTray", label: "Google Drive", stmtId: "wDrive", stateVar: "$stDrive" },
  calendar: { id: "calendar", component: "CalendarPlanner", label: "Google Calendar", stmtId: "wCalendar", stateVar: "$stCalendar" },
};

export interface WorkspaceRouteOptions { readonly lang?: WorkspaceLang; readonly connectedPlugins?: readonly string[]; }
export type WorkspaceRouteResult =
  | { readonly kind: "workspace"; readonly toolIds: readonly WorkspaceToolId[]; readonly code: string; readonly title: string; readonly reply: string }
  | { readonly kind: "plugin"; readonly plugin: string; readonly toolId: WorkspaceToolId; readonly code: string; readonly title: string; readonly reply: string }
  | { readonly kind: "none" };

const J = JSON.stringify;
const VALID_FILTERS = new Set(["inbox", "unread", "archive", "trash", "spam", "all"]);
const VALID_DAYS = new Set(["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]);
const plain = (s: string): string => s.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const EN_RE = /\b(?:emails?|inbox|unread|where (?:is|are) my|my drive|google docs?|resume|spreadsheet|recent (?:docs?|files?)|show me my files|my schedule|my calendar|my meetings?|am i free|what do i have|what's on my|what's in my|tomorrow|afternoon|check my|any new)\b/;
const FR_RE = /\b(?:je|j'ai|mon|ma|mes|des|du|au|les|aujourd'hui|demain|mail|boite|planning|agenda|fichier|facture|dossier|libre|creneau|quoi|qui|ou est|ou sont|stp|nouvelles)\b/;
const detectLang = (clean: string, explicit?: WorkspaceLang): WorkspaceLang => explicit ?? (EN_RE.test(clean) && !FR_RE.test(clean) ? "en" : "fr");

const BLOCKED_CMD_RE = /\b(?:envoie|envoyer|send|redige|ecris|ecrire)\s+(?:un|une|an?)?\s*(?:mail|e-?mail|courriel|message)\b|\b(?:supprime|efface|delete|erase)\s+(?:tous\s+)?(?:mes|mon|ma|my)\s+(?:mails?|e-?mails?|fichiers?|files?)\b|\b(?:fais|faire|wire|transfer)\s+(?:un\s+)?(?:virement|money|payment)\b|\bpaye\s+(?:la|ma|cette)\s+facture\b/;
const HARD_NON_WS_RE = /\b(?:planning de projet|planning des repas|calendrier d'arrosage|gantt|menu de la semaine|meal plan|routine du matin|morning routine|minuteur|timer|pomodoro|cycles? de sommeil|compte a rebours|budget|enveloppes?|d[eé]penses?|spending|expenses?|addition|abonnements?|tirelire|prix au kilo|liste de courses|recette|corvees?|prets?|emprunts?|pilulier|hydratation|boire de l'eau|habitudes?|arrosage|plantes?|frigo|carnet|notebook)\b/;

const BRIEFING_RE = /\b(?:fais le point(?: sur ma journee)?|point sur ma journee|briefing(?: du matin)?|mon briefing|resume(?:r)? ma journee|vue d'ensemble.*journee|tout mon (?:google )?workspace|google workspace|morning briefing|daily briefing)\b/;
const GMAIL_RE = /\b(?:gmail|e-?mails?|mails?|meils?|courriels?|boite mail|boite de reception|inbox|non lus?|unread|spams?|indesirables?|corbeille|(?:(?:my|in|gmail|email|mail)\s+trash|^trash$)|archives?|mes messages?|qui m'a ecrit|on m'a ecrit|des nouvelles dans ma boite|y'? ?a quoi dans ma boite|quoi de neuf\b[^.!?]{0,32}\b(?:mails?|meils?|boite|messages?)|\bj'ai recu (?:quelque chose|un truc|des trucs|des nouvelles|un message)|check (?:my )?(?:mail|inbox|emails?)|any (?:new )?(?:emails?|mails?|messages?)|what(?:'s| is) in my (?:inbox|mail))\b/;
const EXPLICIT_MAIL_OVERRIDE_RE = /\b(?:gmail|e-?mails?|mails?|meils?|courriels?|boite mail|boite de reception|inbox)\b/;
const GMAIL_CONTENT_RE = /\b(?:(?:ai-je|j'ai)\s+(?:des\s+)?factures?|factures?\s+(?:a payer|en attente|recues?)|coloc\b[^.!?]{0,24}\bfactures?|qu'est[- ]?ce que je dois payer|trucs? urgents? a payer|solde\b[^.!?]{0,24}\b(?:banque|compte)|alerte banque|(?:mon\s+)?vol(?:\s+pour)?|billet d'avion|avenant.*bail|renouvellement.*bail|hausse de loyer|remboursement\b[^.!?]{0,20}\bmutuelle|bulletin de salaire|commande\s+(?:de|d'|du)\b|mes commandes?|echeancier\b[^.!?]{0,20}\belectricite|colis\b[^.!?]{0,12}\bbloque)\b/;

const DRIVE_RE = /\b(?:google drive|gdrive|mon drive|sur drive|dans drive|mes fichiers? drive|google docs?|gdocs?|google sheets?|gsheets?|google slides?|fichiers? (?:sur le |du )?cloud|sur le cloud|mes (?:derniers?|recents?) (?:docs?|documents?)|mes (?:docs?|documents?) recents?|mes fichiers? (?:recents?|partages?)|show me my files|where is my (?:cv|resume|portfolio|budget|spreadsheet|doc)|my recent (?:docs?|files?)|open my spreadsheet|ou est (?:mon|ma|mes) (?:cv|curriculum|portfolio|budget|doc|tableur|fichier)|ou sont (?:mes|les) (?:factures?|fichiers?|docs?)|retrouve(?:r)? (?:mon|ma|mes|les) (?:cv|portfolio|budget|factures?|checklist|etudes? de cas|tableur|pdf|doc|notes?)|trouve(?:r)? (?:mon|ma|mes) (?:cv|portfolio|budget|factures?|checklist|etudes? de cas|tableur|pdf|doc)|j'ai un (?:doc|fichier|tableur|pdf)|j'ai mis ou (?:mon|ma|mes) (?:cv|portfolio|budget|doc|tableur|fichier)|montre(?:[- ]moi)? (?:mon|mes) (?:cv|portfolio|budget\s+\d{4}|etudes? de cas|docs? recents?|fichiers?)|mon (?:cv|portfolio|tableur)|mes etudes? de cas|checklist demenagement)\b/;

const CAL_EXPLICIT_RE = /\b(?:google calendar|google agenda|mon agenda|mon calendrier|mon planning|mon emploi du temps|mes rendez[- ]?vous|mes rdv|mes reunions?|my calendar|my schedule|my meetings?|what(?:'s| is) on my (?:schedule|calendar|agenda))\b/;
const CAL_BROAD_RE = /\b(?:qu'est[- ]?ce que j'ai|j'ai quoi|qu'est[- ]?ce qui est prevu|qu'est[- ]?ce qui m'attend|what do i have|any meetings?)\b[^.!?]{0,36}\b(?:aujourd'hui|demain|cette semaine|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|week[- ]?end|ce soir|cet? apre?m|apres[- ]?midi|de prevu|today|tomorrow|this week)\b|\b(?:suis[- ]je libre|est[- ]ce que je suis libre|j'ai des creneaux|mes dispos?|mes disponibilites?|am i free)\b|\bc'est quand mon (?:entretien|dejeuner|rdv|rendez[- ]?vous|sprint|reunion)\b/;
const TODAY_GENERIC_RE = /\b(?:qu'est[- ]?ce qui se passe aujourd'hui|quoi de neuf aujourd'hui)\b/;

function extractGmailFilter(clean: string): string {
  if (/\b(?:spams?|indesirables?|colis bloque|arnaques?)\b/.test(clean)) return "spam";
  if (/\b(?:corbeille|trash|supprim\w*|promos?)\b/.test(clean)) return "trash";
  if (/\b(?:archiv\w*|bulletin|salaire|impots?|imposition|electricite)\b/.test(clean)) return "archive";
  if (/\b(?:tous (?:les|mes) (?:mails?|messages?|e-?mails?|courriels?)|all (?:my )?(?:mails?|emails?|messages?))\b/.test(clean)) return "all";
  if (!/\b(?:factures?|vol|banque)\b/.test(clean) && /\b(?:non lus?|unread|pas lus?|nouveaux?|nouvelles?|new|aujourd'hui|urgents?)\b/.test(clean)) return "unread";
  return "inbox";
}

const GMAIL_QUERIES: ReadonlyArray<readonly [string, RegExp]> = [
  ["facture", /\b(?:factures?|payer|invoices?|echeancier)\b/],
  ["vol", /\b(?:vol|avion|embarquement|billet)\b/],
  ["banque", /\b(?:banque|solde|decouvert|compte)\b/],
  ["bail", /\b(?:bail|avenant)\b/],
  ["loyer", /\bloyer\b/],
  ["entretien", /\bentretien\b/],
  ["mutuelle", /\b(?:mutuelle|remboursement|ophtalmo)\b/],
  ["salaire", /\b(?:salaire|bulletin|paie)\b/],
  ["impots", /\bimpots?\b/],
  ["electricite", /\belectricite\b/],
  ["colis", /\bcolis\b/],
];

const DRIVE_QUERIES: ReadonlyArray<readonly [string, RegExp]> = [
  ["etudes de cas", /\betudes? de cas\b/],
  ["budget", /\b(?:budget|finances)\b/],
  ["portfolio", /\bportfolio\b/],
  ["cv", /\b(?:cv|curriculum|resume)\b/],
  ["demenagement", /\b(?:demenagement|checklist)\b/],
  ["factures", /\bfactures?\b/],
  ["candidatures", /\bcandidatures?\b/],
];

const QUERY_STOP_WORDS = new Set(["stp", "svp", "please", "urgent", "urgente", "mail", "mails", "email", "emails", "message", "messages", "dans", "sur", "pour", "les", "des", "mon", "mes", "ma", "un", "une", "le", "la", "du", "de"]);

function extractGenericGmailQuery(clean: string): string {
  const mailMatch = /\b(?:mails?|e-?mails?|courriels?)\s+(?:de\s+|d'|from\s+)([a-z0-9][a-z0-9 -]{0,24})/.exec(clean);
  const orderMatch = /\bcommande\s+(?:de\s+|d'|du\s+|from\s+)([a-z0-9][a-z0-9 -]{0,24})/.exec(clean);
  const raw = mailMatch?.[1] ?? orderMatch?.[1];
  if (!raw) return "";
  const words = raw.trim().split(/\s+/).filter((word) => word.length > 0 && !QUERY_STOP_WORDS.has(word));
  return words[words.length - 1] ?? "";
}

const firstMatch = (list: ReadonlyArray<readonly [string, RegExp]>, clean: string): string => list.find(([, rx]) => rx.test(clean))?.[0] ?? "";

function extractCalendarDay(clean: string): string {
  if (/\b(?:demain|tomorrow|mercredi|wednesday|entretien)\b/.test(clean)) return "2026-12-16";
  if (/\b(?:jeudi|thursday|dejeuner)\b/.test(clean)) return "2026-12-17";
  if (/\b(?:vendredi|friday|sprint)\b/.test(clean)) return "2026-12-18";
  if (/\b(?:samedi|saturday|week[- ]?end)\b/.test(clean)) return "2026-12-19";
  return "2026-12-15";
}

function buildCall(id: WorkspaceToolId, lang: WorkspaceLang, prompt: string, overrides?: { filter?: string; query?: string; focusFirst?: boolean; day?: string }): string {
  const clean = plain(prompt);
  const meta = WORKSPACE_META[id];
  if (id === "gmail") {
    let query = overrides?.query ?? firstMatch(GMAIL_QUERIES, clean);
    if (!query && overrides?.query === undefined) query = extractGenericGmailQuery(clean);
    if (query === "facture" && /\belectricite\b/.test(clean)) query = "electricite";
    const rawFilter = overrides?.filter ?? extractGmailFilter(clean);
    const filter = VALID_FILTERS.has(rawFilter) ? rawFilter : "inbox";
    return `GmailStack(${J(filter)}, ${J(query)}, ${meta.stateVar}, ${J(lang)})`;
  }
  if (id === "drive") {
    const query = overrides?.query ?? firstMatch(DRIVE_QUERIES, clean);
    const focusFirst = overrides?.focusFirst ?? Boolean(query);
    return `DriveTray(${J(query)}, ${focusFirst ? "true" : "false"}, ${meta.stateVar}, ${J(lang)})`;
  }
  const rawDay = overrides?.day ?? extractCalendarDay(clean);
  const day = VALID_DAYS.has(rawDay) ? rawDay : "2026-12-15";
  return `CalendarPlanner(${J(day)}, ${meta.stateVar}, ${J(lang)})`;
}

export function buildWorkspaceProgram(toolId: WorkspaceToolId, lang: WorkspaceLang = "fr", args?: { filter?: string; query?: string; focusFirst?: boolean; day?: string }): string {
  const m = WORKSPACE_META[toolId];
  return [`root = Surface([${m.stmtId}])`, `${m.stateVar} = ""`, `${m.stmtId} = ${buildCall(toolId, lang, "", args)}`].join("\n");
}

export function buildMultiWorkspaceProgram(toolIds: readonly WorkspaceToolId[], lang: WorkspaceLang = "fr", prompt = ""): string {
  const uniq = Array.from(new Set(toolIds)).slice(0, 3);
  if (uniq.length === 0) return buildFallbackProgram(lang === "fr" ? "Aucun outil sélectionné" : "No tool selected", lang === "fr" ? "Précise ta demande." : "Clarify your request.", lang);
  const metas = uniq.map((id) => WORKSPACE_META[id]);
  return [`root = Surface([${metas.map((m) => m.stmtId).join(", ")}])`, ...metas.map((m) => `${m.stateVar} = ""`), ...metas.map((m) => `${m.stmtId} = ${buildCall(m.id, lang, prompt)}`)].join("\n");
}

export const openWorkspaceToolsInCode = (code: string): WorkspaceToolId[] =>
  ALL_WORKSPACE_IDS.filter((id) => code.includes(`${WORKSPACE_META[id].component}(`));

function detectWorkspaceTools(clean: string): WorkspaceToolId[] {
  const hasAmount = /(?:\d\s*(?:[€$£]|(?:eur|euros?|usd|dollars?)\b)|[€$£]\s*\d)/.test(clean);
  const hasBudgetFileLookup = DRIVE_RE.test(clean) && !/\b(?:enveloppes?|d[eé]penses?|spending|expenses?)\b/.test(clean) && !hasAmount;
  const hasExplicitMailLookup = EXPLICIT_MAIL_OVERRIDE_RE.test(clean) && !hasAmount;
  if (clean.length < 3 || BLOCKED_CMD_RE.test(clean) || (HARD_NON_WS_RE.test(clean) && !hasBudgetFileLookup && !hasExplicitMailLookup)) return [];
  const hasExplicit = GMAIL_RE.test(clean) || DRIVE_RE.test(clean) || CAL_EXPLICIT_RE.test(clean);
  if (/\b(?:github|git status|git log|pull request|commit|repo)\b/.test(clean) && !hasExplicit) return [];
  const hits: Array<{ id: WorkspaceToolId; idx: number }> = [];
  const add = (id: WorkspaceToolId, idx: number) => { if (!hits.some((h) => h.id === id)) hits.push({ id, idx }); };
  const gmExplicit = GMAIL_RE.exec(clean);
  const dr = DRIVE_RE.exec(clean);
  const gmContent = !hasAmount && (!dr || /\b(?:mail|e-?mails?|banque|vol|bail|loyer|mutuelle|salaire|electricite|colis|payer)\b/.test(clean)) ? GMAIL_CONTENT_RE.exec(clean) : null;
  const gm = gmExplicit ?? gmContent;
  const ca = CAL_EXPLICIT_RE.exec(clean) ?? CAL_BROAD_RE.exec(clean);
  if (gm) add("gmail", gm.index);
  if (dr && !(gmContent && /\bvol\b/.test(clean) && !/\bnotes?|idees?|drive|doc\b/.test(clean))) add("drive", dr.index);
  if (ca && !(gm && !CAL_EXPLICIT_RE.test(clean) && /\bmail\b/.test(clean) && !/\b(?:quand|demain|libre|aujourd'hui)\b/.test(clean))) add("calendar", ca.index);
  if (hits.length === 0 && BRIEFING_RE.test(clean)) return /\bworkspace\b/.test(clean) ? ["gmail", "drive", "calendar"] : ["gmail", "calendar"];
  if (hits.length === 0 && TODAY_GENERIC_RE.test(clean)) return ["calendar"];
  hits.sort((a, b) => a.idx - b.idx);
  return hits.map((h) => h.id);
}

export const isWorkspacePrompt = (prompt: string): boolean => detectWorkspaceTools(plain(prompt)).length > 0;

export function routeWorkspacePrompt(prompt: string, opts: WorkspaceRouteOptions = {}): WorkspaceRouteResult {
  const clean = plain(prompt);
  const detected = detectWorkspaceTools(clean);
  if (detected.length === 0) return { kind: "none" };
  const lang = detectLang(clean, opts.lang);
  const fr = lang === "fr";
  const connected = new Set((opts.connectedPlugins ?? []).map((p) => p.toLowerCase()));
  const active = detected.filter((id) => connected.has(id) || connected.has(WORKSPACE_META[id].label.toLowerCase()));
  if (active.length === 0) {
    const first = detected[0]!;
    const meta = WORKSPACE_META[first];
    const reason = fr ? `Connecte ${meta.label} pour utiliser ces données ici.` : `Connect ${meta.label} to use that data here.`;
    return { kind: "plugin", plugin: meta.label, toolId: first, code: buildPluginProgram(meta.label, reason, lang), title: meta.label, reply: reason };
  }
  const code = buildMultiWorkspaceProgram(active, lang, prompt);
  const title = active.map((id) => WORKSPACE_META[id].label).join(" · ");
  return { kind: "workspace", toolIds: active, code, title, reply: fr ? `${title} affiché sur ton bureau.` : `${title} open on your workspace.` };
}

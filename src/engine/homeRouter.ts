import { spatialRefine } from "@/composition/spatialRefine";
import type { ContextLang } from "@/context/types";
import { asMinutes, dayMinuteText, localToday } from "@/day/clock";
import { readDay, tasksText } from "@/day/program";
import type { DayTask } from "@/day/schedule";
import { decodeLedger } from "@/ledger/batches";
import type { Category } from "@/ledger/classify";
import { money } from "@/ledger/format";
import { entryDay, saveExpense } from "@/ledger/manual";
import { exactCents } from "@/ledger/values";
import { readStateDecls } from "@/plan/planCode";
import { classifyPlanCommand, planRefine } from "@/plan/planRefine";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { ALL_OUTIL_IDS, OUTIL_META, routeOutilPrompt } from "./outilsIntent";
import { routeGitOutilPrompt } from "./gitOutilsIntent";
import { routeWorkspacePrompt } from "./workspaceIntent";
import { linkedConnectors } from "@/connectors/demo/registry";
import { sanitizeOpenUiLiterals } from "./openuiSanitize";
import { buildLogProgram, logReply, logTitle, readLogRequest } from "./logsIntent";

export interface HomeRoute {
  kind: "ledger" | "day" | "plan" | "spatial" | "outil" | "logs";
  workspaceId: string;
  title: string;
  label: string;
  changes: Record<string, unknown>;
  code?: string;
  scenarioId?: string;
  prompt?: string;
}

export interface HomeRouteQuery {
  prompt: string;
  workspaces: readonly SavedWorkspace[];
  lang?: ContextLang;
  now?: Date;
  /** An in-space refine, or a Home request carrying a fresh draft file, keeps its own surface. */
  refine?: boolean;
  hasDraftSources?: boolean;
}

/** The smallest session surface the router needs, so routing stays testable without React. */
export interface HomeRouteSession {
  selectWorkspace: (id: string) => void;
  commitLocalPatch: (patch: { code?: string; stateChanges: Record<string, unknown>; label?: string }) => boolean;
  openLocalSurface?: (opts: { submittedPrompt?: string; scenarioId: string; title: string; code: string; state?: Record<string, unknown>; localOnly?: boolean }) => string;
}

/** Lowercase, unaccented text for matching only; typographic apostrophes fold to a plain one. */
const plain = (text: string) => text.replace(/[’‘ʼ`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// A request that opens with a creation verb asks for a new surface, never an edit of an existing one.
const NEW_SPACE = /^(?:compare|comparer|creer|cree|create|build|construis|construire|planifie|planifier|plan|genere|generate|imagine|fais|make|design|concois|concevoir|new|nouveau|nouvelle)\b/;
// Two clock times describe a whole day to build, not one task to append.
const CLOCK_RANGE = /\b\d{1,2}\s*(?:[:h]\s*\d{0,2})\s*(?:-|–|to|a|until|jusqu)\s*\d{1,2}\s*(?:[:h]|am|pm)/;
const MOVE = /\b(?:deplace|deplacer|mets|met|mettre|bouge|bouger|place|placer|move|put|rotate|tourne|tourner|pivote|pivoter|centre|centrer|center|swap|echange|echanger|decale|decaler|nudge|glisse|glisser|slide|aligne|aligner|align|pousse|pousser)\b/;
const MAX_DAY_TASKS = 48;

const usable = (ws: SavedWorkspace) => ws.status !== "locked" && !ws.run && ws.code.trim().length > 0;
const recent = (list: readonly SavedWorkspace[]) => [...list].sort((a, b) => b.updatedAt - a.updatedAt);
const stateOf = (ws: SavedWorkspace) => ({ ...Object.fromEntries(readStateDecls(ws.code)), ...ws.state });
const matching = (list: readonly SavedWorkspace[], test: (ws: SavedWorkspace) => boolean) =>
  recent(list.filter((ws) => usable(ws) && test(ws)));
const isoMonth = (value: unknown) => (typeof value === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value) ? value : "");
const isoCurrency = (value: unknown) => (typeof value === "string" && /^[A-Z]{3}$/.test(value) ? value : "");
const defaultUnit = (lang: ContextLang) => (lang === "fr" ? "EUR" : "USD");

const SPEND_UNITS: ReadonlyArray<readonly [Category, RegExp]> = [
  ["groceries", /\b(?:courses|alimentation|epicerie|supermarche|supermarket|groceries|boulangerie)\b/],
  ["dining", /\b(?:resto|restau|restaurant|restaurants|cafe|dining|dejeuner|diner|lunch|dinner|coffee|deliveroo)\b/],
  ["transport", /\b(?:transports?|train|metro|taxi|uber|bus|essence|fuel|carburant|parking|peage|sncf|ratp)\b/],
  ["housing", /\b(?:loyer|rent|logement|housing)\b/],
  ["bills", /\b(?:factures?|assurance|electricite|electricity|bills?|internet|mobile|edf|utilities)\b/],
  ["subscriptions", /\b(?:abonnements?|subscriptions?|netflix|spotify|streaming|deezer)\b/],
  ["health", /\b(?:sante|health|pharmacie|pharmacy|medecin|doctor|medical)\b/],
  ["leisure", /\b(?:cinema|concert|loisirs|leisure|sport|gym)\b/],
  ["shopping", /\b(?:shopping|achats|vetements|clothes|clothing)\b/],
];

interface Spend { cents: number; category: Category; currency?: string }

function currencyIn(window: string): string | undefined {
  const hit = /(€|\$|£|eur(?:os?)?|usd|dollars?|gbp|pounds?)/i.exec(window)?.[1]?.toLowerCase();
  if (!hit) return undefined;
  return hit === "€" || hit.startsWith("eur") ? "EUR" : hit === "$" || hit.startsWith("usd") || hit.startsWith("dollar") ? "USD" : "GBP";
}

/** An amount the person already spent: currency plus a spending word, never a budget. */
function readSpend(text: string, lang: ContextLang): Spend | null {
  if (/\bbudget\b/.test(text)) return null;
  const cue = /\b(?:depense|depenses|spent|paye|payee|paid|achete|achetee|bought|ajoute|ajoutee|add|rajoute|rajoutee)\b/.test(text);
  const category = SPEND_UNITS.find(([, pattern]) => pattern.test(text))?.[0] ?? "other";
  for (const match of text.matchAll(/\d[\d \u00a0\u202f.,]*/g)) {
    const raw = match[0].replace(/[ \u00a0\u202f.,]+$/, "");
    const at = (match.index ?? 0) + raw.length, start = at - raw.length;
    const after = text.slice(at, at + 9);
    if (/^\s*(?:min|mn|minutes?|h\b|heures?|hrs?|jours?|days?|semaines?|weeks?|%|kg|km)/.test(after)) continue;
    const currency = currencyIn(text.slice(Math.max(0, start - 4), start) + " " + after);
    const cents = exactCents(raw, lang);
    if (!cents || cents <= 0 || (!currency && !(cue && category !== "other"))) continue;
    return { cents, category, ...(currency ? { currency } : {}) };
  }
  return null;
}

const BUDGET_SET = /\b(?:passe|passer|mets|met|mettre|fixe|fixer|regle|regler|change|changer|modifie|modifier|set|make|update|ajuste|adjust|mensuel|mensuelle|monthly|mois|month)\b/;

function readBudget(text: string, lang: ContextLang): number | null {
  if (!/\bbudget\b/.test(text) || !BUDGET_SET.test(text)) return null;
  const token = /\d[\d \u00a0\u202f.,]*/.exec(text)?.[0]?.replace(/[ \u00a0\u202f.,]+$/, "");
  const cents = token ? exactCents(token, lang) : null;
  return cents && cents >= 100 && cents <= 100_000_000_000 ? cents : null;
}

function budgetRoute(list: readonly SavedWorkspace[], cents: number, lang: ContextLang): HomeRoute | null {
  const ws = matching(list, (item) => item.code.includes("MonthlyLedger("))[0];
  if (!ws) return null; const amount = money(cents, { lang, currency: isoCurrency(stateOf(ws).$ledgerCurrency) || defaultUnit(lang) });
  return { kind: "ledger", workspaceId: ws.id, title: ws.title, changes: { $ledgerBudget: cents },
    label: lang === "fr" ? `Budget mis à jour · ${amount}` : `Budget updated · ${amount}` };
}

function spendRoute(list: readonly SavedWorkspace[], spend: Spend, lang: ContextLang, now: Date): HomeRoute | null {
  for (const ws of matching(list, (item) => item.code.includes("MonthlyLedger("))) {
    const state = stateOf(ws);
    if (!Array.isArray(state.$ledger)) continue; const kept = state.$ledger.filter((batch): batch is string => typeof batch === "string");
    let batches = kept, data = decodeLedger(batches);
    if (!data) {
      if (kept.length) continue;
      batches = [JSON.stringify({ sourceId: "manual", lang, currency: "", entries: [] })];
      data = decodeLedger(batches);
    }
    if (!data?.personal) continue;
    const unit = isoCurrency(state.$ledgerCurrency) || data.currency || spend.currency || defaultUnit(lang);
    // Never convert behind the person's back: a different currency is a different ledger.
    if (data.currency && data.currency !== unit) continue;
    if (spend.currency && spend.currency !== unit) continue;
    const month = isoMonth(state.$ledgerMonth) || localToday(now).slice(0, 7);
    const saved = saveExpense(batches, { date: entryDay(month, now), cents: spend.cents, category: spend.category, currency: unit });
    if (saved.status !== "ok") continue;
    const amount = money(spend.cents, { lang, currency: unit });
    return { kind: "ledger", workspaceId: ws.id, title: ws.title, changes: { $ledger: saved.batches, $ledgerMonth: month, $ledgerCurrency: unit },
      label: lang === "fr" ? `${amount} ajouté à ${ws.title}` : `Added ${amount} to ${ws.title}` };
  }
  return null;
}

// \b misreads an accented final letter, so the verb ends on whitespace or the end of the line.
const DAY_ADD = /^(?:ajoute|ajouter|rajoute|rajouter|ins[eè]re[rs]?|add|append|insert|schedule)(?=\s|$)\s*(.*)$/i;
const DAY_END = /^(?:finir|finis|finissez|termin[eé][rs]?|end|finish|close)(?=\s|$)\s*(.*)$/i;
const DAY_DONE = /^(?:j'ai fini|j'ai termin[eé]|fini[e]?|termin[eé][ers]?|done with|done|finished|completed)(?=\s|$)\s*(.*)$/i;

function durationOf(text: string): { minutes: number; rest: string } | null {
  const hit = /(\d{1,3})\s*(?:min(?:utes?)?|mn|m)\b|(\d{1,2})\s*(?:h|heures?|hrs?)\s*(\d{1,2})?\b/i.exec(text);
  if (!hit) return null; const minutes = hit[1] ? Number(hit[1]) : Number(hit[2] ?? 0) * 60 + Number(hit[3] ?? 0);
  if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 1440) return null;
  return { minutes, rest: text.replace(hit[0], " ").replace(/\s+/g, " ") };
}

function labelOf(text: string): string {
  const clean = text.replace(/^(?:(?:de|du|des|la|le|les|un|une|the|a|an|to|pour|for|task|t[âa]che)\b\s*)+/i, "").replace(/[\s,;:.!?\-–—]+$/g, "").trim();
  if (clean.length < 2 || clean.length > 60 || !/\p{L}/u.test(clean)) return "";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function clockOf(text: string): number | null {
  const hit = /(\d{1,2})\s*(?::\s*(\d{2})|h\s*(\d{2})?)?\s*(am|pm)?/i.exec(text); if (!hit?.[1]) return null;
  const minutes = asMinutes(`${hit[1]}:${hit[2] ?? hit[3] ?? "00"}${hit[4] ?? ""}`);
  return minutes !== null && minutes > 0 && minutes < 1440 ? minutes : null;
}

function matchTask(tasks: readonly DayTask[], query: string): DayTask | null {
  const words = plain(query).split(/[^a-z0-9]+/).filter((word) => word.length >= 3);
  if (!words.length) return null;
  const scored = tasks.map((task) => ({ task, score: plain(task.label).split(/[^a-z0-9]+/).filter((word) => words.includes(word)).length }))
    .sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  return best && best.score > 0 && best.score !== next?.score ? best.task : null;
}

function dayRoute(query: HomeRouteQuery, text: string, today: string, lang: ContextLang): HomeRoute | null {
  const add = DAY_ADD.exec(text), end = DAY_END.exec(text), done = DAY_DONE.exec(text);
  if (!add && !end && !done) return null;
  for (const ws of matching(query.workspaces, (item) => item.code.includes("DayPlanner(") && item.id !== "forma-sample-yesterday")) {
    const day = readDay(stateOf(ws));
    if (day.date !== today) continue;
    if (add) {
      const parsed = durationOf(add[1] ?? "");
      const label = parsed ? labelOf(parsed.rest) : "";
      if (!parsed || !label || day.tasks.length >= MAX_DAY_TASKS) continue;
      const task: DayTask = { label, minutes: parsed.minutes };
      return { kind: "day", workspaceId: ws.id, title: ws.title, changes: { $dayTasks: tasksText([...day.tasks, task]) },
        label: lang === "fr" ? `« ${label} » ajouté à ${ws.title}` : `“${label}” added to ${ws.title}` };
    }
    if (end) {
      const minutes = clockOf(end[1] ?? "");
      if (minutes === null) continue;
      const clock = dayMinuteText(minutes);
      return { kind: "day", workspaceId: ws.id, title: ws.title, changes: { $dayDeadline: clock },
        label: lang === "fr" ? `Fin de journée · ${clock}` : `Day ends · ${clock}` };
    }
    const task = done ? matchTask(day.tasks, done[1] ?? "") : null;
    if (!task || task.completedOn?.includes(today)) continue;
    const tasks = day.tasks.map((item) => item === task ? { ...item, completedOn: [...(item.completedOn ?? []), today] } : item);
    return { kind: "day", workspaceId: ws.id, title: ws.title, changes: { $dayTasks: tasksText(tasks) },
      label: lang === "fr" ? `Fait · ${task.label}` : `Done · ${task.label}` };
  }
  return null;
}

// The verb is read from the original text, so accented French must match here too.
const DELAY = /^(?:d[ée]cale[rsz]?|retarde[rsz]?|delay|postpone|push back|shift)\b\s*/i;

/** "Décale X de 2 jours" becomes the only duration verb the plan model supports: allonge. */
function planInstruction(text: string): string {
  return text.replace(DELAY, "allonge ");
}

function planRoute(query: HomeRouteQuery, instruction: string, lang: ContextLang): HomeRoute | null {
  const command = classifyPlanCommand(instruction);
  if (command.kind !== "duration" && command.kind !== "add-task") return null;
  for (const ws of matching(query.workspaces, (item) => item.code.includes("ProjectPlan("))) {
    const edit = planRefine(ws.code, instruction, stateOf(ws));
    if (!edit || edit.kind === "error") continue;
    return { kind: "plan", workspaceId: ws.id, title: ws.title, changes: edit.changes,
      ...(edit.kind === "code" ? { code: edit.code } : {}),
      label: lang === "fr" ? `${ws.title} mis à jour` : `${ws.title} updated` };
  }
  return null;
}

function spatialRoute(query: HomeRouteQuery, text: string, typed: string, lang: ContextLang): HomeRoute | null {
  if (!MOVE.test(text)) return null;
  // The board matches its own labels: keep the typed spelling and accents for it.
  for (const ws of matching(query.workspaces, (item) => item.code.includes("SpatialBoard("))) {
    const edit = spatialRefine(ws.code, typed, stateOf(ws));
    if (edit?.kind !== "state") continue;
    return { kind: "spatial", workspaceId: ws.id, title: ws.title, changes: edit.changes, label: lang === "fr" ? `${ws.title} mis à jour` : `${ws.title} updated` };
  }
  return null;
}

function outilPatch(ws: SavedWorkspace, typed: string, lang: ContextLang, openToolIds?: readonly [typeof ALL_OUTIL_IDS[number]]): HomeRoute | null {
  const res = routeOutilPrompt(typed, { lang, currentCode: ws.code, ...(openToolIds ? { openToolIds } : {}) });
  if (res.kind !== "tool") return null;
  return { kind: "outil", workspaceId: ws.id, title: ws.title, label: res.reply, changes: {}, code: sanitizeOpenUiLiterals(res.code).code };
}

function outilRoute(workspaces: readonly SavedWorkspace[], typed: string, text: string, lang: ContextLang): HomeRoute | null {
  const routed = routeOutilPrompt(typed, { lang });
  const fresh = NEW_SPACE.test(text);
  if (routed.kind === "tool" && routed.toolIds.length > 0) {
    const first = routed.toolIds[0]!;
    if (!fresh && routed.toolIds.length === 1) {
      const openWs = matching(workspaces, (item) => item.code.includes(`${OUTIL_META[first].component}(`))[0];
      const patched = openWs ? outilPatch(openWs, typed, lang, [first]) : null;
      if (patched) return patched;
    }
    return { kind: "outil", workspaceId: "", scenarioId: `outil-${first}`, title: routed.title, label: routed.reply, changes: {}, code: sanitizeOpenUiLiterals(routed.code).code, prompt: typed };
  }
  if (fresh) return null;
  const openAny = matching(workspaces, (item) => ALL_OUTIL_IDS.some((id) => item.code.includes(`${OUTIL_META[id].component}(`)))[0];
  return openAny ? outilPatch(openAny, typed, lang) : null;
}

/** Routes a Home request into an existing space or a 20-Outils surface; misses fall through. */
export function routeHomePrompt(query: HomeRouteQuery): HomeRoute | null {
  const typed = query.prompt.replace(/[’‘ʼ`´]/g, "'").replace(/\s+/g, " ").trim();
  const text = plain(typed);
  if (!text || text.length > 160 || query.refine || query.hasDraftSources || CLOCK_RANGE.test(text)) return null;
  const lang = query.lang ?? "fr";
  const logs = readLogRequest(typed);
  if (logs) return { kind: "logs", workspaceId: "", scenarioId: "logs", title: logTitle(logs, lang), label: logReply(logs, lang), changes: {}, code: buildLogProgram(logs, lang), prompt: typed };
  if (!NEW_SPACE.test(text)) {
    const now = query.now ?? new Date();
    const budget = readBudget(text, lang);
    if (budget !== null) return budgetRoute(query.workspaces, budget, lang);
    const spend = readSpend(text, lang);
    if (spend) return spendRoute(query.workspaces, spend, lang, now);
    const existing = dayRoute(query, typed, localToday(now), lang) ?? planRoute(query, planInstruction(typed), lang) ?? spatialRoute(query, text, typed, lang);
    if (existing) return existing;
  }
  const wsHit = routeWorkspacePrompt(typed, { lang, connectedPlugins: linkedConnectors().map((c) => c.id) });
  if (wsHit.kind === "workspace") return { kind: "outil", workspaceId: "", scenarioId: `outil-${wsHit.toolIds[0]}`, title: wsHit.title, label: wsHit.reply, changes: {}, code: sanitizeOpenUiLiterals(wsHit.code).code, prompt: typed };
  const gitHit = routeGitOutilPrompt(typed, lang);
  if (gitHit?.confidence === "explicit") return { kind: "outil", workspaceId: "", scenarioId: `outil-${gitHit.toolIds[0]}`, title: gitHit.title, label: gitHit.reply, changes: {}, code: sanitizeOpenUiLiterals(gitHit.code).code, prompt: typed };
  return outilRoute(query.workspaces, typed, text, lang);
}

/** Selects the target space, then commits into it, so the toast Undo reverts in that same space. */
export function applyHomeRoute(session: HomeRouteSession, route: HomeRoute): boolean {
  if ((route.kind === "outil" || route.kind === "logs") && !route.workspaceId) {
    if (!session.openLocalSurface) return false;
    session.openLocalSurface({ scenarioId: route.scenarioId ?? "outil", title: route.title, code: route.code ?? "", state: route.changes, localOnly: true, submittedPrompt: route.prompt });
    return true;
  }
  session.selectWorkspace(route.workspaceId);
  return route.code === undefined
    ? session.commitLocalPatch({ stateChanges: route.changes, label: route.label })
    : session.commitLocalPatch({ code: route.code, stateChanges: route.changes, label: route.label });
}

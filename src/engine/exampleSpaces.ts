import type { ContextLang } from "@/context/types";
import { buildEmptyDay, tasksText } from "@/day/program";
import { clock, localToday } from "@/day/clock";
import { decodeLedger, mergeRows } from "@/ledger/batches";
import { merchantKeyForLabel } from "@/ledger/classify";
import { changeMonth, saveExpense, type Expense } from "@/ledger/manual";
import { buildEmptyLedger } from "@/ledger/program";
import type { Entry } from "@/ledger/statement";
import { buildEmptyProject, editManualProject, type ManualPlan } from "@/plan/manualProject";
import { addDays } from "@/plan/planDates";

/** Exactly what `session.openLocalSurface` accepts, id included. */
export interface ExampleSurface {
  id: string;
  scenarioId: "day" | "ledger" | "manual-project";
  title: string;
  code: string;
  state: Record<string, unknown>;
  localOnly: true;
}

/** Stable ids: a reload finds the same four spaces instead of piling new ones up. */
export const SAMPLE_IDS = {
  today: "forma-sample-today",
  yesterday: "forma-sample-yesterday",
  ledger: "forma-sample-ledger",
  project: "forma-sample-project",
} as const;

export const SAMPLE_ID_PREFIX = "forma-sample-";
export const SAMPLE_YESTERDAY_ID = SAMPLE_IDS.yesterday;
export const SAMPLE_DISMISSED_KEY = "forma-sample-dismissed";

/** A space seeded by the sample morning, editable like any other. */
export function isSampleWorkspaceId(id: string): boolean {
  return id.startsWith(SAMPLE_ID_PREFIX);
}

/** Yesterday powers the carry loops; it is never a card of its own. */
export function isHiddenSampleHelperId(id: string): boolean {
  return id === SAMPLE_YESTERDAY_ID;
}

/**
 * True when only hidden helpers remain: the grid is visually empty, so Home
 * must retire them instead of counting a card the person cannot see.
 */
export function onlyHiddenSamplesRemain(workspaces: readonly { id: string }[]): boolean {
  return workspaces.length > 0 && workspaces.every((workspace) => isHiddenSampleHelperId(workspace.id));
}

/** A dismissed sample morning never comes back on reload, even with an empty mirror. */
export function isSampleDismissed(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(SAMPLE_DISMISSED_KEY) === "1";
  } catch { return false; }
}

export function markSampleDismissed(dismissed: boolean): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (dismissed) localStorage.setItem(SAMPLE_DISMISSED_KEY, "1");
    else localStorage.removeItem(SAMPLE_DISMISSED_KEY);
  } catch { /* Blocked storage: the session keeps working in memory. */ }
}

function isoDay(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, "0")}`;
}

function monthDays(count: number, dayOfMonth: number): number[] {
  const last = Math.max(1, Math.min(27, dayOfMonth));
  return Array.from({ length: count }, (_, index) => 1 + (index * 2) % last);
}

/** A day dated yesterday: two concrete tasks still open, one checked on that same day. */
function exampleDay(lang: ContextLang, now: Date): ExampleSurface {
  const fr = lang === "fr";
  const yesterday = addDays(localToday(now), -1);
  const template = buildEmptyDay(lang, now);
  // Started late, ran to the end: two real errands really did not fit, which is
  // why the carry is offered — and why moving them is worth one click.
  const tasks = [
    { label: fr ? "Envoyer le devis final" : "Send final quote", minutes: 15 },
    { label: fr ? "Confirmer la salle" : "Confirm venue", minutes: 10 },
    { label: fr ? "Arroser les plantes" : "Water the plants", minutes: 10, completedOn: [yesterday] },
  ];
  return {
    id: SAMPLE_IDS.yesterday,
    scenarioId: "day",
    title: fr ? "Hier" : "Yesterday",
    code: template.code,
    state: {
      ...template.initialState,
      $dayDate: yesterday,
      $dayStart: "17:40",
      $dayDeadline: "18:30",
      $dayTasks: tasksText(tasks),
    },
    localOnly: true,
  };
}

/**
 * A day dated today: starts a quarter of an hour ago, ends at 18:00 (or four
 * hours from now, whichever is later) with about twenty minutes to spare.
 * One task is already done; after 20:00 the whole day reads as done.
 */
function todayDay(lang: ContextLang, now: Date): ExampleSurface {
  const fr = lang === "fr";
  const today = localToday(now);
  const template = buildEmptyDay(lang, now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const finished = minute >= 20 * 60;
  // Before 07:55 (night sessions), keep a realistic afternoon schedule rather than 300+ min blocks.
  const start = minute < 475 ? 13 * 60 + 30 : Math.max(0, Math.floor((minute - 15) / 5) * 5);
  const deadline = Math.min(23 * 60 + 55, Math.max(18 * 60, minute + 240));
  const total = Math.max(30, deadline - start - 20);
  const first = Math.round(total * 0.4);
  const second = Math.round(total * 0.3);
  const third = total - first - second;
  const late = finished ? { completedOn: [today] } : {};
  const tasks = [
    { label: fr ? "Relire le dossier" : "Review the brief", minutes: first, completedOn: [today] },
    { label: fr ? "Préparer la démo" : "Prepare the demo", minutes: second, ...late },
    { label: fr ? "Répondre aux messages" : "Answer the messages", minutes: third, ...late },
  ];
  return {
    id: SAMPLE_IDS.today,
    scenarioId: "day",
    title: fr ? "Ma journée" : "Today",
    code: template.code,
    state: {
      ...template.initialState,
      $dayDate: today,
      $dayStart: clock(start),
      $dayDeadline: clock(deadline),
      $dayTasks: tasksText(tasks),
    },
    localOnly: true,
  };
}

/** A real manual ledger: budget, twelve expenses this month, two bills seen last month. */
function exampleLedger(lang: ContextLang, now: Date): ExampleSurface {
  const fr = lang === "fr";
  const currency = fr ? "EUR" : "USD";
  const template = buildEmptyLedger(lang, now);
  const month = localToday(now).slice(0, 7);
  const lastMonth = changeMonth(month, -1);
  const days = monthDays(12, now.getDate());
  const current: Expense[] = [
    { date: isoDay(month, days[0]!), cents: 4230, category: "groceries", currency },
    { date: isoDay(month, days[1]!), cents: 1850, category: "transport", currency },
    { date: isoDay(month, days[2]!), cents: 2640, category: "dining", currency },
    { date: isoDay(month, days[3]!), cents: 3175, category: "groceries", currency },
    { date: isoDay(month, days[4]!), cents: 1590, category: "leisure", currency },
    { date: isoDay(month, days[5]!), cents: 4890, category: "shopping", currency },
    { date: isoDay(month, days[6]!), cents: 1240, category: "health", currency },
    { date: isoDay(month, days[7]!), cents: 64000, category: "housing", currency },
    { date: isoDay(month, days[8]!), cents: 2880, category: "groceries", currency },
    { date: isoDay(month, days[9]!), cents: 2100, category: "transport", currency },
    { date: isoDay(month, days[10]!), cents: 3490, category: "dining", currency },
    { date: isoDay(month, days[11]!), cents: 5200, category: "shopping", currency },
  ];
  let batches = template.initialState.$ledger as string[];
  for (const draft of current) {
    const saved = saveExpense(batches, draft);
    if (saved.status === "ok") batches = saved.batches;
  }
  // Two bill-like rows with a real merchant key, so the recurring detector sees them.
  const billRows: Entry[] = [
    { row: 0, date: isoDay(lastMonth, 20), amount: -1299, kind: "debit", merchant: merchantKeyForLabel("Streaming"), category: "subscriptions", reference: "" },
    { row: 1, date: isoDay(lastMonth, 25), amount: -3500, kind: "debit", merchant: merchantKeyForLabel("Mobile plan"), category: "bills", reference: "" },
  ];
  const existing = decodeLedger(batches);
  if (existing) {
    const merged = mergeRows(existing.rows, { lang, currency, rows: billRows }, "example-bills");
    if (!("error" in merged)) batches = [...batches, merged.batch];
  }
  return {
    id: SAMPLE_IDS.ledger,
    scenarioId: "ledger",
    title: fr ? "Dépenses du mois" : "Monthly spending",
    code: template.code,
    state: {
      ...template.initialState,
      $ledger: batches,
      $ledgerMonth: month,
      $ledgerBudget: 180000,
      $ledgerCurrency: currency,
    },
    localOnly: true,
  };
}

/** A manual project with a fixed launch milestone, opened on the planning view. */
function exampleProject(lang: ContextLang, now: Date): ExampleSurface {
  const fr = lang === "fr";
  const start = addDays(localToday(now), 12);
  const plan: ManualPlan = {
    title: fr ? "Lancement du site" : "Website launch",
    start, lang, view: "planning", selected: "", order: [],
    tasks: [
      { id: "brief", name: fr ? "Brief" : "Brief", days: 3, after: [], status: "done", icon: "scan", fixed: false },
      { id: "design", name: fr ? "Maquettes" : "Design", days: 5, after: ["brief"], status: "doing", icon: "box", fixed: false },
      { id: "build", name: fr ? "Intégration" : "Build", days: 8, after: ["design"], status: "todo", icon: "box", fixed: false },
      { id: "launch", name: fr ? "Lancement" : "Launch", days: 1, after: ["build"], status: "todo", icon: "flag", fixed: true },
    ],
  };
  const project = editManualProject(plan) ?? buildEmptyProject(lang, now);
  return {
    id: SAMPLE_IDS.project,
    scenarioId: "manual-project",
    title: fr ? "Lancement produit" : "Product launch",
    code: project.code,
    state: project.initialState,
    localOnly: true,
  };
}

/**
 * Four synthetic local spaces for a first visit: today's plan, yesterday's
 * unfinished work, a real ledger and a launch plan. Zero personal data, zero
 * network, stable sample ids so the morning desk survives a reload.
 */
export function exampleMorning(lang: ContextLang, now = new Date()): ExampleSurface[] {
  return [todayDay(lang, now), exampleDay(lang, now), exampleLedger(lang, now), exampleProject(lang, now)];
}

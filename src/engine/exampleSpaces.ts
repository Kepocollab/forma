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

/** Exactly what `session.openLocalSurface` accepts, minus the generated id. */
export interface ExampleSurface {
  scenarioId: "day" | "ledger" | "manual-project";
  title: string;
  code: string;
  state: Record<string, unknown>;
  localOnly: true;
}

const CURRENCY = "EUR";

function isoDay(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, "0")}`;
}

function monthDays(count: number, dayOfMonth: number): number[] {
  const last = Math.max(1, Math.min(27, dayOfMonth));
  return Array.from({ length: count }, (_, index) => 1 + (index * 2) % last);
}

/** A day dated yesterday: two tasks still open, one checked on that same day. */
function exampleDay(lang: ContextLang, now: Date): ExampleSurface {
  const fr = lang === "fr";
  const yesterday = addDays(localToday(now), -1);
  const template = buildEmptyDay(lang, now);
  // Started late, ran to the end: two tasks really did not fit, which is why the
  // carry is offered — and why moving them lands today's plan right on 18:00.
  const tasks = [
    { label: fr ? "Préparer le sac" : "Pack the charger", minutes: 12 },
    { label: fr ? "Passer à la banque" : "Call the bank", minutes: 8 },
    { label: fr ? "Arroser les plantes" : "Water the plants", minutes: 10, completedOn: [yesterday] },
  ];
  return {
    scenarioId: "day",
    title: fr ? "Exemple · hier" : "Example · yesterday",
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
  const start = Math.max(0, Math.floor((minute - 15) / 5) * 5);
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
    scenarioId: "day",
    title: fr ? "Exemple · aujourd’hui" : "Example · today",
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
  const template = buildEmptyLedger(lang, now);
  const month = localToday(now).slice(0, 7);
  const lastMonth = changeMonth(month, -1);
  const days = monthDays(12, now.getDate());
  const current: Expense[] = [
    { date: isoDay(month, days[0]!), cents: 4230, category: "groceries", currency: CURRENCY },
    { date: isoDay(month, days[1]!), cents: 1850, category: "transport", currency: CURRENCY },
    { date: isoDay(month, days[2]!), cents: 2640, category: "dining", currency: CURRENCY },
    { date: isoDay(month, days[3]!), cents: 3175, category: "groceries", currency: CURRENCY },
    { date: isoDay(month, days[4]!), cents: 1590, category: "leisure", currency: CURRENCY },
    { date: isoDay(month, days[5]!), cents: 4890, category: "shopping", currency: CURRENCY },
    { date: isoDay(month, days[6]!), cents: 1240, category: "health", currency: CURRENCY },
    { date: isoDay(month, days[7]!), cents: 64000, category: "housing", currency: CURRENCY },
    { date: isoDay(month, days[8]!), cents: 2880, category: "groceries", currency: CURRENCY },
    { date: isoDay(month, days[9]!), cents: 2100, category: "transport", currency: CURRENCY },
    { date: isoDay(month, days[10]!), cents: 3490, category: "dining", currency: CURRENCY },
    { date: isoDay(month, days[11]!), cents: 5200, category: "shopping", currency: CURRENCY },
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
    const merged = mergeRows(existing.rows, { lang, currency: CURRENCY, rows: billRows }, "example-bills");
    if (!("error" in merged)) batches = [...batches, merged.batch];
  }
  return {
    scenarioId: "ledger",
    title: fr ? "Exemple · dépenses" : "Example · spending",
    code: template.code,
    state: {
      ...template.initialState,
      $ledger: batches,
      $ledgerMonth: month,
      $ledgerBudget: 180000,
      $ledgerCurrency: CURRENCY,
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
    scenarioId: "manual-project",
    title: fr ? "Exemple · lancement" : "Example · launch",
    code: project.code,
    state: project.initialState,
    localOnly: true,
  };
}

/**
 * Four synthetic local spaces for a first visit: today's plan, yesterday's
 * unfinished work, a real ledger and a launch plan. Zero personal data, zero
 * network, deterministic titles so the digest can name each one.
 */
export function exampleMorning(lang: ContextLang, now = new Date()): ExampleSurface[] {
  return [todayDay(lang, now), exampleDay(lang, now), exampleLedger(lang, now), exampleProject(lang, now)];
}

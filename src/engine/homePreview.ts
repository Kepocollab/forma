import type { SavedWorkspace } from "./workspaceStore";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";
import { resumeHint } from "./utilitySummary";
import { readQuotes } from "@/context/impact/quoteModel";
import { decideQuote } from "@/context/impact/quoteReply";
import { formatCentsValue } from "@/openui/contextFunctions";
import { dayProgress, readDay, verdict } from "@/day/program";
import { localToday, timeLabel } from "@/day/clock";
import { scheduleDay } from "@/day/schedule";
import { ledgerView } from "@/ledger/model";
import { money, monthLabel } from "@/ledger/format";
import { readPlanFromCode } from "@/plan/planCode";
import { addDays, formatDay, parseIsoDay } from "@/plan/planDates";
import { schedulePlan } from "@/plan/planSchedule";
import type { ContextLang } from "@/context/types";
import type { TabRun } from "@/components/TabRunIndicator";

export type EverydayTool = "day" | "ledger" | "project" | "quotes";
export interface HomePreview {
  id: string;
  title: string;
  primary?: string;
  secondary?: string;
  kind?: EverydayTool | "other" | "evidence";
  chart?: { type: "day"; used: number } | { type: "slots"; slots: [number, number, boolean][] } | { type: "line"; data: number[] }
    | { type: "quotes"; points: [number, boolean][] };
  run?: TabRun;
  locked?: boolean;
  failed?: boolean;
}

export function previewOf(ws: SavedWorkspace, lang: ContextLang, now = new Date()): HomePreview {
  const { code, state, title, id } = ws;
  const base = { id, title, locked: ws.status === "locked" };
  const fr = lang === "fr";
  if (code.includes("DayPlanner(")) {
    const day = readDay(state);
    const plan = scheduleDay(day);
    const progress = dayProgress(day);
    const today = localToday(now);
    const date = day.date === today ? fr ? "Aujourd’hui" : "Today"
      : day.date === addDays(today, -1) ? fr ? "Hier" : "Yesterday"
      : day.date === addDays(today, 1) ? fr ? "Demain" : "Tomorrow"
      : parseIsoDay(day.date) ? formatDay(day.date, lang) + (day.date.slice(0, 4) === today.slice(0, 4) ? "" : " " + day.date.slice(0, 4)) : "";
    const primary = progress.count ? progress.summary : verdict(plan, fr);
    const detail = !plan.ready || !day.tasks.length ? fr ? "Ajouter une tâche" : "Add a task" : progress.count
      ? `${progress.count}/${day.tasks.length} ${fr ? day.tasks.length > 1 ? "terminées" : "terminée" : "done"}`
      : `${fr ? "Fin" : "Finish"} ${timeLabel(plan.finish)}`;
    return { ...base, kind: "day", primary, secondary: [date, detail].filter(Boolean).join(" · "),
      ...(plan.ready && plan.required ? { chart: { type: "day", used: Math.min(1, plan.required / Math.max(1, plan.available)) } } : {}) };
  }
  if (code.includes("MonthlyLedger(")) {
    const v = ledgerView(state);
    if (v) {
      const primary = v.pending ? fr ? "Doublon possible" : "Possible duplicate" : v.net === null
        ? fr ? "Sens à préciser" : "Confirm signs" : money(v.net, v);
      const left = v.left == null ? "" : v.left < 0 ? fr ? "Hors budget" : "Over budget"
        : fr ? `${money(v.left, v)} restants` : `${money(v.left, v)} left`;
      return { ...base, kind: "ledger", primary,
        secondary: [monthLabel(v.month, lang, true), left].filter(Boolean).join(" · "),
        ...(v.net !== null && v.daily.length > 1 ? { chart: { type: "line", data: v.daily } } : {}) };
    }
  }
  const model = readQuotes(code, state);
  if (model) {
    const { winner, tied } = decideQuote(model);
    const primary = winner ? `${winner.name} · ${formatCentsValue(winner.totalCents!, model.book.currency)}` :
      tied.length ? fr ? "À égalité" : "Tied" : fr ? "Aucune offre retenue" : "No match";
    const count = model.table.offers.length;
    const arrival = winner?.deliveryDays;
    const delivery = arrival == null ? "" : fr ? `Réception en ${arrival} j` : `Arrival in ${arrival} d`;
    const points = model.table.offers.filter(o => o.deliveryDays !== null).slice(0, 5);
    const max = Math.max(1, ...points.map(o => o.deliveryDays!));
    return { ...base, kind: "quotes", primary, secondary: resumeHint(ws) ||
      [`${count} ${fr ? "offres" : "offers"}`, delivery].filter(Boolean).join(" · "),
      ...(points.length ? { chart: { type: "quotes", points: points.map(o => [o.deliveryDays! / max, o === winner]) } } : {}) };
  }
  if (code.includes("ProjectPlan(")) {
    const plan = readPlanFromCode(code, state);
    if (plan) {
      const result = schedulePlan(plan.start, plan.tasks);
      const count = plan.tasks.filter(t => t.status === "done").length;
      const primary = result.ok && plan.tasks.length ? `${fr ? "Fin le" : "Ends"} ${formatDay(result.schedule.release, lang)}`
        : fr ? "Ajouter une tâche" : "Add a task";
      const secondary = plan.tasks.length ? `${count}/${plan.tasks.length} ${fr ? "tâches terminées" : "tasks complete"}` : "";
      return { ...base, kind: "project", primary, secondary,
        ...(result.ok ? { chart: { type: "slots", slots: result.schedule.tasks.slice(0, 5).map(task => [
          (task.startDay - 1) / result.schedule.releaseDay, task.days / result.schedule.releaseDay, task.status === "done",
        ]) } } : {}) };
    }
  }
  const value = deriveWorkspaceVerdict(ws);
  const wantsData = code.includes("EvidenceGrid(");
  const primary = value.pill || ws.note || (fr ? "Reprendre" : "Continue");
  const secondary = ws.note && primary !== ws.note ? ws.note : value.headline === title || value.headline === primary ? "" : value.headline;
  return { ...base, kind: wantsData ? "evidence" : "other", primary, secondary };
}

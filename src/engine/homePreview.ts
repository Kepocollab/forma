import type { Progress } from "./boardProgress";
import type { SavedWorkspace } from "./workspaceStore";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";
import { resumeHint } from "./utilitySummary";
import { quotePlot, type QuotePlot } from "./quotePlot";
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
import { composedPreview, hasNamedSection, type DayEdit, type ToolPlot, type ReviewTarget, type IndexTool } from "./homePreviewInstruments";
import type { TabRun } from "@/components/TabRunIndicator";
import { dayRuler, type DayRulerChart } from "./dayRuler";

export type EverydayTool = "day" | "ledger" | "project" | "quotes";
export interface HomePreview {
  id: string;
  title: string;
  primary?: string;
  secondary?: string;
  kind?: EverydayTool | "other" | "evidence";
  tool?: IndexTool;
  progress?: Progress;
  pin?: string;
  dayEdit?: DayEdit;
  onDayChange?: (value: number) => boolean;
  review?: { front: string; back: string };
  reviewTarget?: ReviewTarget;
  onReview?: (known: boolean) => boolean;
  onUndoHome?: () => boolean;
  chart?: ToolPlot | DayRulerChart | { type: "slots"; slots: [number, number, boolean][] } | { type: "line"; data: number[] }
    | { type: "column"; ratio: number } | { type: "structure"; count: number; style: "cards" | "points" | "lanes" }
    | QuotePlot;
  run?: TabRun;
  locked?: boolean;
  failed?: boolean;
  recovering?: boolean;
}

export function previewOf(ws: SavedWorkspace, lang: ContextLang, now = new Date(), pin = ""): HomePreview {
  const { code, state, title, id } = ws;
  const displayTitle = title === "Daily planner" && !ws.localOnly && ws.prompt?.trim()
    ? ws.prompt.trim().replace(/\s+/gu," ").slice(0,72) : title;
  const base = { id, title:displayTitle, locked: ws.status === "locked", ...(hasNamedSection(ws,pin) ? { pin } : {}) };
  const fr = lang === "fr";
  const instrument = composedPreview(ws, fr, pin); if (instrument) return { ...base, ...instrument };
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
    const chart = dayRuler(plan, fr, [date, progress.count ? detail : ""].filter(Boolean).join(" · "));
    return { ...base, kind: "day", primary, secondary: [date, detail].filter(Boolean).join(" · "), ...(chart ? { chart } : {}) };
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
    const chart = quotePlot(model.table.offers, winner, model.limits, fr);
    const noun = fr ? count > 1 ? "offres" : "offre" : count === 1 ? "offer" : "offers";
    return { ...base, kind: "quotes", primary, secondary: resumeHint(ws) ||
      [`${count} ${noun}`, delivery].filter(Boolean).join(" · "), ...(chart ? { chart } : {}) };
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
  const primary = value.pill || "";
  const secondary = value.headline === title || value.headline === primary ? "" : value.headline;
  const controls = (code.match(/^\w+\s*=\s*(?:SliderControl|ChoiceBar|SelectControl|ToggleSwitch)\(/gm) ?? []).length;
  return { ...base, kind: wantsData ? "evidence" : "other", primary, secondary,
    ...(controls > 0 ? { chart:{ type:"structure",count:controls,style:"lanes" } as const } : {}) };
}

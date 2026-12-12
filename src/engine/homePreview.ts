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
import { readRefineProgram } from "./refineLists";
import type { TabRun } from "@/components/TabRunIndicator";

export type EverydayTool = "day" | "ledger" | "project" | "quotes";
export interface HomePreview {
  id: string;
  title: string;
  primary?: string;
  secondary?: string;
  kind?: EverydayTool | "other" | "evidence";
  chart?: { type: "day"; used: number } | { type: "slots"; slots: [number, number, boolean][] } | { type: "line"; data: number[] }
    | { type: "column"; ratio: number } | { type: "structure"; count: number; style: "cards" | "points" | "lanes" }
    | { type: "quotes"; points: [number, boolean][] };
  run?: TabRun;
  locked?: boolean;
  failed?: boolean;
}

function composedPreview(ws: SavedWorkspace, lang: ContextLang): Pick<HomePreview, "primary" | "kind" | "chart"> | null {
  const match = /^\w+\s*=\s*(DayMeasure|EnvelopeBoard|ReviewDeck|MarkupBoard|PlaceBoard)\(/m.exec(ws.code);
  if (!match) return null;
  try {
    const found = readRefineProgram(ws.code).get(match[0].split("=")[0]!.trim())?.node;
    if (!found || found.k !== "Comp") return null;
    const fr = lang === "fr", args = found.args;
    if (found.name === "DayMeasure") {
      const varName = args[1]?.k === "StateRef" ? args[1].n : "$days";
      const field = varName.startsWith("$") ? varName : "$" + varName;
      const defaultValue = readRefineProgram(ws.code).get(field)?.node;
      const value = Number(ws.state[field] ?? (defaultValue?.k === "Num" ? defaultValue.v : 0));
      const max = args[2]?.k === "Num" ? Math.min(365,Math.max(1,args[2].v)) : 30;
      const days = Number.isFinite(value) ? Math.round(Math.max(0,Math.min(max,value))) : 0;
      return { kind: "day", primary: days + (fr ? " j" : " d"), chart: { type:"column",ratio:days/max } };
    }
    const items = found.name === "PlaceBoard" ? args[0] : args[1];
    let count = items?.k === "Arr" ? items.els.length : 0;
    if (found.name === "MarkupBoard" && args[1]?.k==="StateRef") {
      const target = args[1].n.startsWith("$") ? args[1].n : "$" + args[1].n;
      const marks = JSON.parse(String(ws.state[target] ?? "[]"));
      count = Array.isArray(marks) ? Math.min(24,marks.length) : 0;
    }
    if (found.name === "PlaceBoard" && typeof ws.state.$locations === "string" && ws.state.$locations.length) {
      const saved = JSON.parse(ws.state.$locations);
      if (Array.isArray(saved?.rows)) count = saved.rows.length;
    }
    const [label,style] = found.name === "ReviewDeck" ? [fr ? "cartes" : "cards","cards"] as const
      : found.name === "EnvelopeBoard" ? [fr ? "enveloppes" : "envelopes","lanes"] as const
      : [found.name === "MarkupBoard" ? fr ? "repères" : "marks" : fr ? "lieux" : "places","points"] as const;
    return { kind: found.name === "EnvelopeBoard" ? "ledger" : found.name === "PlaceBoard" ? "evidence" : "other",
      primary: count + " " + label, chart: { type:"structure",count,style } };
  } catch { return null; }
}

export function previewOf(ws: SavedWorkspace, lang: ContextLang, now = new Date()): HomePreview {
  const { code, state, title, id } = ws;
  const displayTitle = title === "Daily planner" && !ws.localOnly && ws.prompt?.trim()
    ? ws.prompt.trim().replace(/\s+/gu," ").slice(0,72) : title;
  const base = { id, title:displayTitle, locked: ws.status === "locked" };
  const fr = lang === "fr";
  const instrument = composedPreview(ws, lang); if (instrument) return { ...base, ...instrument };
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
  const primary = value.pill || ws.note || "";
  const secondary = ws.note && primary !== ws.note ? ws.note : value.headline === title || value.headline === primary ? "" : value.headline;
  const controls = (code.match(/^\w+\s*=\s*(?:SliderControl|ChoiceBar|SelectControl|ToggleSwitch|CheckItem)\(/gm) ?? []).length;
  return { ...base, kind: wantsData ? "evidence" : "other", primary, secondary,
    ...(controls > 0 ? { chart:{ type:"structure",count:controls,style:"lanes" } as const } : {}) };
}

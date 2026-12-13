import { walkAST, type ASTNode } from "@openuidev/lang-core";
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
import { readRefineProgram } from "./refineLists";
import type { TabRun } from "@/components/TabRunIndicator";
import { dayRuler, type DayRulerChart } from "./dayRuler";
import { isRentScenario, readRentBuyHorizonYears } from "./rentHorizon";

export type EverydayTool =
  | "day" | "ledger" | "project" | "quotes"
  | "map" | "room" | "review" | "budget" | "matrix" | "projection";

export type LivePreviewChart =
  | ToolPlot
  | DayRulerChart
  | QuotePlot
  | { type: "slots"; slots: [number, number, boolean][] }
  | { type: "line"; data: number[] }
  | { type: "curve"; data: number[]; baseline?: number[] }
  | { type: "stacked"; slices: { label: string; value: number }[] }
  | { type: "matrix"; bars: { name: string; score: number; chosen?: boolean }[]; radar?: number[] }
  | { type: "grid"; cols: number; rows: number }
  | { type: "wireframe"; hasKpi: boolean; hasCurve: boolean; hasBars: boolean; controls: number }
  | { type: "column"; ratio: number }
  | { type: "structure"; count: number; style: "cards" | "points" | "lanes" };

export interface HomePreview {
  id: string;
  title: string;
  note?: string;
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
  snapshot?: { code: string; state: Record<string, unknown> };
  chart?: LivePreviewChart;
  run?: TabRun;
  updatedAt?: number;
  locked?: boolean;
  failed?: boolean;
  recovering?: boolean;
}

function readNum(ws: SavedWorkspace, names: string[], fallback: number): number {
  for (const name of names) {
    const raw = ws.state[`$${name}`] ?? ws.state[name];
    const parsed = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.replace(/,/g, "")) : Number.NaN;
    if (Number.isFinite(parsed)) return parsed;
  }
  for (const name of names) {
    const match = new RegExp(`\\$${name}\\s*=(?!=)\\s*(-?\\d[\\d,]*(?:\\.\\d+)?)`, "g").exec(ws.code);
    if (match?.[1]) {
      const parsed = Number(match[1].replace(/,/g, ""));
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function readStr(ws: SavedWorkspace, names: string[], fallback: string): string {
  for (const name of names) {
    const raw = ws.state[`$${name}`] ?? ws.state[name];
    if (typeof raw === "string" && raw.trim()) return raw.trim();
  }
  for (const name of names) {
    const match = new RegExp(`\\$${name}\\s*=(?!=)\\s*"((?:[^"\\\\]|\\\\.)*)"`, "g").exec(ws.code);
    if (match?.[1]) return match[1].trim();
  }
  return fallback;
}

function compoundStep(monthly: number, annualPct: number, months: number): number {
  const count = Math.max(0, Math.floor(months));
  if (count === 0) return 0;
  const r = annualPct / 100 / 12;
  return r === 0 ? monthly * count : monthly * ((Math.pow(1 + r, count) - 1) / r);
}

function reachableFromRoot(code: string): { names: Set<string>; source: string } {
  const names = new Set<string>();
  const sources: string[] = [];
  try {
    const program = readRefineProgram(code);
    const seen = new Set<string>();
    const queue = ["root"];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const stmt = program.get(id);
      if (!stmt) continue;
      sources.push(stmt.source);
      if (stmt.node.k === "Comp") names.add(stmt.node.name);
      walkAST(stmt.node, (node: ASTNode) => {
        if (node.k === "Ref" && !seen.has(node.n)) queue.push(node.n);
      });
    }
  } catch {
    return { names, source: "" };
  }
  return { names, source: sources.join("\n") };
}

function liveVisualChart(ws: SavedWorkspace): LivePreviewChart | undefined {
  const id = ws.scenarioId.trim().toLowerCase();
  if (id === "savings") {
    const monthly = Math.round(readNum(ws, ["income"], 5200) * readNum(ws, ["rate"], 24) / 100);
    const risk = readStr(ws, ["risk"], "Balanced").toLowerCase();
    const rate = risk === "conservative" ? 4.5 : risk === "aggressive" ? 8.5 : 6.5;
    const months = Math.max(6, Math.trunc(readNum(ws, ["months"], 36)));
    const pts = Array.from({ length: 8 }, (_, i) => Math.round(compoundStep(monthly, rate, Math.round((months * i) / 7))));
    return { type: "curve", data: pts, baseline: pts.map((_, i) => Math.round((monthly * months * i) / 7)) };
  }
  if (isRentScenario(id)) {
    const rent = readNum(ws, ["rent"], 2400);
    const price = readNum(ws, ["price"], 480000);
    const years = Math.max(2, readRentBuyHorizonYears(ws));
    const rateMode = readStr(ws, ["rateMode"], "6.5%");
    const buyRate = rateMode === "8.0%" ? 3.0 : rateMode === "5.5%" ? 6.0 : rateMode === "7.5%" ? 3.2 : 4.8;
    const buyPts = Array.from({ length: 8 }, (_, i) => {
      const m = Math.round((years * 12 * i) / 7);
      return Math.round(compoundStep(Math.round(rent * 0.56), buyRate, m) - Math.round(price * 0.05));
    });
    const rentPts = Array.from({ length: 8 }, (_, i) =>
      Math.round(compoundStep(Math.round(rent * 0.42), 6.5, Math.round((years * 12 * i) / 7))),
    );
    return { type: "curve", data: buyPts, baseline: rentPts };
  }

  const { names, source } = reachableFromRoot(ws.code);
  if (!source) return undefined;

  if (names.has("BudgetSplit") || names.has("BudgetSlice")) {
    const slices: { label: string; value: number }[] = [];
    for (const m of source.matchAll(/BudgetSlice\(\s*"([^"]+)"\s*,\s*(\$[A-Za-z_]\w*|-?\d+(?:\.\d+)?)/g)) {
      const raw = m[2] ?? "0";
      const val = raw.startsWith("$") ? readNum(ws, [raw.slice(1)], 25) : Number(raw);
      if (Number.isFinite(val) && val > 0) slices.push({ label: m[1] ?? "", value: val });
    }
    if (slices.length >= 2) return { type: "stacked", slices: slices.slice(0, 5) };
  }

  if (names.has("WeightedMatrix") || names.has("ComparisonBoard")) {
    const weights: number[] = [];
    for (const m of source.matchAll(/MatrixCriterion\([^,]+,\s*"[^"]+"\s*,\s*(\$[A-Za-z_]\w*|\d+(?:\.\d+)?)/g)) {
      const raw = m[1] ?? "1";
      weights.push(raw.startsWith("$") ? readNum(ws, [raw.slice(1)], 5) : Number(raw));
    }
    const bars: { name: string; score: number; chosen?: boolean }[] = [];
    let bestRadar: number[] | undefined;
    let bestScore = -1;
    for (const m of source.matchAll(/MatrixCandidate\([^,]+,\s*"([^"]+)"\s*,\s*\[([^\]]+)\]/g)) {
      const scores = (m[2] ?? "").split(",").map((v) => Number(v.trim())).filter((n) => Number.isFinite(n));
      if (!scores.length) continue;
      const wSum = weights.length === scores.length ? weights.reduce((a, b) => a + b, 0) : scores.length;
      const total = scores.reduce((acc, s, i) => acc + s * (weights[i] ?? 1), 0) / Math.max(1, wSum);
      bars.push({ name: m[1] ?? "", score: total });
      if (total > bestScore) { bestScore = total; bestRadar = scores.slice(0, 6).map((s) => Math.max(0.15, Math.min(1, s / 10))); }
    }
    if (bars.length >= 2) {
      bars.sort((a, b) => b.score - a.score);
      bars[0]!.chosen = true;
      return { type: "matrix", bars: bars.slice(0, 4), radar: bestRadar };
    }
    const opts = [...source.matchAll(/OptionRow\(\s*"([^"]+)"/g)].map((m, i) => ({ name: m[1] ?? "", score: Math.max(2, 10 - i * 2), chosen: i === 0 }));
    if (opts.length >= 2) return { type: "matrix", bars: opts.slice(0, 4) };
  }

  if (names.has("ProjectionChart") || names.has("SparkBar")) {
    return { type: "curve", data: [18, 28, 36, 48, 64, 80, 96] };
  }

  // Never synthesize a fallback grid/wireframe when composedPreview rejected an invalid instrument.
  if (names.has("DataTable") || names.has("ChecklistBoard") || names.has("TimelineBoard") || names.has("EvidenceGrid")) {
    return undefined;
  }

  const controls = ["SliderControl", "ChoiceBar", "SelectControl", "ToggleSwitch"].filter((k) => names.has(k)).length;
  const hasKpi = names.has("MetricTile") || names.has("MetricStrip");
  if (controls > 0 || hasKpi) {
    return { type: "wireframe", hasKpi, hasCurve: false, hasBars: false, controls: Math.max(1, controls) };
  }
  return undefined;
}

export function previewOf(ws: SavedWorkspace, lang: ContextLang, now = new Date(), pin = ""): HomePreview {
  const { code, state, title, id } = ws;
  const displayTitle = title === "Daily planner" && !ws.localOnly && ws.prompt?.trim()
    ? ws.prompt.trim().replace(/\s+/gu, " ").slice(0, 72)
    : title;
  const rawNote = ws.note?.trim().replace(/\s+/gu, " ");
  const note = rawNote ? (rawNote.length > 72 ? `${rawNote.slice(0, 71).trimEnd()}…` : rawNote) : undefined;
  const base = { id, title: displayTitle, locked: ws.status === "locked", ...(note ? { note } : {}), ...(hasNamedSection(ws, pin) ? { pin } : {}) };
  const fr = lang === "fr";
  const instrument = composedPreview(ws, fr, pin);
  if (instrument) return { ...base, ...instrument };

  if (code.includes("DayPlanner(")) {
    const day = readDay(state);
    const plan = scheduleDay(day);
    const progress = dayProgress(day);
    const today = localToday(now);
    const date = day.date === today ? (fr ? "Aujourd’hui" : "Today")
      : day.date === addDays(today, -1) ? (fr ? "Hier" : "Yesterday")
        : day.date === addDays(today, 1) ? (fr ? "Demain" : "Tomorrow")
          : parseIsoDay(day.date) ? formatDay(day.date, lang) + (day.date.slice(0, 4) === today.slice(0, 4) ? "" : " " + day.date.slice(0, 4)) : "";
    const primary = progress.count ? progress.summary : verdict(plan, fr);
    const detail = !plan.ready || !day.tasks.length ? (fr ? "Ajouter une tâche" : "Add a task")
      : progress.count ? `${progress.count}/${day.tasks.length} ${fr ? (day.tasks.length > 1 ? "terminées" : "terminée") : "done"}`
        : `${fr ? "Fin" : "Finish"} ${timeLabel(plan.finish)}`;
    const chart = dayRuler(plan, fr, [date, progress.count ? detail : ""].filter(Boolean).join(" · "));
    return { ...base, kind: "day", primary, secondary: [date, detail].filter(Boolean).join(" · "), ...(chart ? { chart } : {}) };
  }

  if (code.includes("MonthlyLedger(")) {
    const v = ledgerView(state);
    if (v) {
      const primary = v.pending ? (fr ? "Doublon possible" : "Possible duplicate")
        : v.net === null ? (fr ? "Sens à préciser" : "Confirm signs") : money(v.net, v);
      const left = v.left == null ? "" : v.left < 0 ? (fr ? "Hors budget" : "Over budget")
        : fr ? `${money(v.left, v)} restants` : `${money(v.left, v)} left`;
      return {
        ...base, kind: "ledger", primary,
        secondary: [monthLabel(v.month, lang, true), left].filter(Boolean).join(" · "),
        ...(v.net !== null && v.daily.length > 1 ? { chart: { type: "curve", data: v.daily } } : {}),
      };
    }
  }

  const model = readQuotes(code, state);
  if (model) {
    const { winner, tied } = decideQuote(model);
    const primary = winner ? `${winner.name} · ${formatCentsValue(winner.totalCents!, model.book.currency)}`
      : tied.length ? (fr ? "À égalité" : "Tied") : (fr ? "Aucune offre retenue" : "No match");
    const count = model.table.offers.length;
    const arrival = winner?.deliveryDays;
    const delivery = arrival == null ? "" : fr ? `Réception en ${arrival} j` : `Arrival in ${arrival} d`;
    const chart = quotePlot(model.table.offers, winner, model.limits, fr);
    const noun = fr ? (count > 1 ? "offres" : "offre") : count === 1 ? "offer" : "offers";
    return { ...base, kind: "quotes", primary, secondary: resumeHint(ws) || [`${count} ${noun}`, delivery].filter(Boolean).join(" · "), ...(chart ? { chart } : {}) };
  }

  if (code.includes("ProjectPlan(")) {
    const plan = readPlanFromCode(code, state);
    if (plan) {
      const result = schedulePlan(plan.start, plan.tasks);
      const count = plan.tasks.filter((t) => t.status === "done").length;
      const primary = result.ok && plan.tasks.length ? `${fr ? "Fin le" : "Ends"} ${formatDay(result.schedule.release, lang)}`
        : (fr ? "Ajouter une tâche" : "Add a task");
      const secondary = plan.tasks.length ? `${count}/${plan.tasks.length} ${fr ? "tâches terminées" : "tasks complete"}` : "";
      return {
        ...base, kind: "project", primary, secondary,
        ...(result.ok ? {
          chart: {
            type: "slots",
            slots: result.schedule.tasks.slice(0, 5).map((task) => [
              (task.startDay - 1) / result.schedule.releaseDay, task.days / result.schedule.releaseDay, task.status === "done",
            ]),
          },
        } : {}),
      };
    }
  }

  const value = deriveWorkspaceVerdict(ws, lang);
  const wantsData = code.includes("EvidenceGrid(");
  const primary = value.pill || "";
  const secondary = value.headline === title || value.headline === primary ? "" : value.headline;
  const chart = liveVisualChart(ws);
  return { ...base, kind: wantsData ? "evidence" : "other", primary, secondary, ...(chart ? { chart } : {}) };
}

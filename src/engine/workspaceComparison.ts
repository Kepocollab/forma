import type { ContextLang } from "@/context/types";
import { utilityDetails } from "./utilitySummary";
import { evaluateRoot, isElementNode, isReactiveAssign, type EvaluationContext, type ParseResult } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { parseFormaProgram } from "./openuiParser";
import type { SavedWorkspace } from "./workspaceStore";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";

interface CompareRow { label: string; left: string; right: string; differs: boolean; }

function resolveFr(lang?: ContextLang): boolean {
  if (lang) return lang === "fr";
  return typeof document !== "undefined" && /^fr(?:-|$)/i.test(document.documentElement.lang);
}

function formatValue(value: unknown, fr: boolean): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return Number.isInteger(value) ? value.toLocaleString(fr ? "fr-FR" : "en-US") : value.toLocaleString(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 2 });
  if (typeof value === "boolean") return fr ? (value ? "Oui" : "Non") : (value ? "On" : "Off");
  if (typeof value === "string") return value.length > 28 ? `${value.slice(0, 27)}…` : value;
  if (Array.isArray(value)) return fr ? `${value.length} éléments` : `${value.length} items`;
  return fr ? `${Object.keys(value).length} champs` : `${Object.keys(value).length} fields`;
}

function flattenState(state: Record<string, unknown>, fr: boolean, prefix = "", out = new Map<string, string>()): Map<string, string> {
  for (const [key, value] of Object.entries(state)) {
    if (key.startsWith("__openui_") || /^\$?__pinnedBaseline/.test(key)) continue;
    const label = `${prefix}${key.replace(/^\$/, "")}`;
    const nested = value !== null && typeof value === "object" && !Array.isArray(value);
    if (nested && prefix.length === 0) flattenState(value as Record<string, unknown>, fr, `${label}.`, out);
    else out.set(label, formatValue(value, fr));
  }
  return out;
}

const TOOL_FAMILIES = [
  "SpatialBoard", "ReviewDeck", "ProjectPlan", "DayPlanner", "MonthlyLedger",
  "QuoteDecision", "BudgetSplit", "WeightedMatrix", "ComparisonBoard", "EnvelopeBoard",
  "PlaceBoard", "AssignmentBoard", "EvidenceGrid", "StoryBoard", "MarkupBoard",
  "DataTable", "TimelineBoard", "ChecklistBoard", "ProjectionChart",
] as const;

function baseTitle(title: string): string {
  return title.trim().replace(/(?:\s*\((?:Plan\s+[A-Za-z0-9]+|Copy)\)|\s*·\s*\d+)+$/i, "").trim();
}

function stateKeySet(workspace: SavedWorkspace): Set<string> {
  const keys = new Set<string>();
  for (const key of Object.keys(workspace.state)) {
    if (!key.startsWith("__openui_") && !/^\$?__pinnedBaseline/.test(key)) keys.add(key.replace(/^\$/, ""));
  }
  for (const match of workspace.code.matchAll(/^\$([A-Za-z_]\w*)\s*=/gm)) {
    if (match[1]) keys.add(match[1]);
  }
  return keys;
}

/** Classifies a workspace by its primary OpenUI instrument family. */
export function workspaceToolSignature(workspace: SavedWorkspace): string {
  const stripped = workspace.code.replace(/"(?:\\.|[^"\\])*"/g, '""');
  for (const family of TOOL_FAMILIES) {
    if (new RegExp(`(?:^|[=\\s,\\[(])${family}\\s*\\(`, "m").test(stripped)) return family;
  }
  return "general";
}

/** True only when two workspaces belong to the same compatible tool family. */
export function areComparableWorkspaces(a: SavedWorkspace, b: SavedWorkspace): boolean {
  if (a.id === b.id) return false;
  const sigA = workspaceToolSignature(a);
  if (sigA !== workspaceToolSignature(b)) return false;
  if (a.scenarioId !== "live" || b.scenarioId !== "live") {
    return a.scenarioId === b.scenarioId || baseTitle(a.title) === baseTitle(b.title);
  }
  if (sigA !== "general") return true;
  if (baseTitle(a.title) === baseTitle(b.title)) return true;
  const keysA = stateKeySet(a);
  for (const key of stateKeySet(b)) {
    if (keysA.has(key)) return true;
  }
  return false;
}

/** Lists all saved workspaces directly comparable to `baseline`. */
export function comparableWorkspaces(items: SavedWorkspace[], baseline?: SavedWorkspace): SavedWorkspace[] {
  if (!baseline) return [];
  return items.filter((item) => areComparableWorkspaces(baseline, item));
}

/** Prefer the sibling of this fork; never pair incompatible tool families. */
export function comparisonPair(items: SavedWorkspace[], activeId?: string) {
  const sorted = [...items].sort((a, b) => b.updatedAt - a.updatedAt);
  const active = sorted.find(w => w.id === activeId) ?? sorted[0];
  if (!active) return [];
  const peers = comparableWorkspaces(sorted, active);
  const title = baseTitle(active.title);
  const fork = title !== active.title.trim();
  const peer = peers.find(w => fork ? w.title.trim() === title : w.title.trim() === `${title} (Plan B)`)
    ?? peers.find(w => baseTitle(w.title) === title) ?? peers[0];
  if (!peer) return [active, undefined] as const;
  return fork ? [peer, active] : [active, peer];
}

const PARAM_LABELS: Record<string, readonly [string, string]> = {
  weeklyKm: ["Weekly distance", "Distance par semaine"], longDay: ["Long run day", "Jour de sortie longue"],
  billable: ["Billable hours", "Heures facturables"], taxReserve: ["Tax reserve", "Réserve fiscale"],
  monthlyBurn: ["Monthly burn", "Dépenses mensuelles"], cutPct: ["Simulated reduction", "Réduction simulée"],
  cutScope: ["Apply reduction to", "Appliquer la réduction à"], sCloud: ["Cloud share", "Part cloud"],
  sTools: ["Work tools share", "Part outils pro"], sMedia: ["Media share", "Part médias"],
  sOther: ["Other share", "Autre part"], rateMode: ["Mortgage rate", "Taux d’emprunt"],
  downPct: ["Down payment", "Apport"], wBattery: ["Battery weight", "Poids batterie"],
  wValue: ["Value weight", "Poids rapport qualité-prix"], wPortability: ["Portability weight", "Poids portabilité"],
  rate: ["Savings rate", "Taux d’épargne"], income: ["Monthly income", "Revenu mensuel"],
  months: ["Horizon", "Horizon"], horizon: ["Horizon", "Horizon"],
  rent: ["Monthly rent", "Loyer mensuel"], price: ["Home price", "Prix du logement"],
  monthlyRent: ["Monthly rent", "Loyer mensuel"], homePrice: ["Home price", "Prix du logement"],
  cap: ["Monthly cap", "Plafond mensuel"], budget: ["Trip budget", "Budget du voyage"],
  days: ["Trip length", "Durée"], travelers: ["Travelers", "Voyageurs"], hours: ["Deep-work hours", "Heures de concentration"],
};
const PERCENT_PARAMS = new Set(["rate", "downPct", "cutPct", "sCloud", "sTools", "sMedia", "sOther", "stocks", "bonds", "cash", "pFlights", "pStay", "pFood", "pAct", "wBattery", "wValue", "wPortability"]);
const CURRENCY_PARAMS = new Set(["income", "monthlyRent", "homePrice", "monthlyBurn", "cap", "contribution", "tradeIn", "rent", "price", "budget"]);
function withUnit(raw: string, leaf: string, { code, symbol }: ComparisonPlan, fr: boolean): string {
  if (!/^-?[\d,\s\u00a0\u202f]+(?:\.\d+|,\d+)?$/.test(raw)) return raw;
  if (leaf === "weeklyKm") return `${raw} km`;
  if (leaf === "rate" && code.includes("$billable")) return fr ? `${raw} ${symbol}/h` : `${symbol}${raw}/hr`;
  if (leaf === "billable") return fr ? `${raw} h/sem.` : `${raw} h/wk`;
  if (leaf === "taxReserve" || PERCENT_PARAMS.has(leaf)) return `${raw}%`;
  if (CURRENCY_PARAMS.has(leaf)) return fr ? `${raw} ${symbol}` : `${symbol}${raw}`;
  if (leaf === "months") return fr ? `${raw} mois` : `${raw} mo`;
  if (leaf === "horizon") return fr ? `${raw} ans` : `${raw} yrs`;
  if (leaf === "days") return fr ? `${raw} j` : `${raw} days`;
  if (leaf === "hours") return `${raw} h`;
  return raw;
}

function humanizeParamLabel(label: string, fr: boolean): string {
  if (label.includes(".")) return label.split(".").map((part) => humanizeParamLabel(part, fr)).join(" · ");
  const mapped = PARAM_LABELS[label]; if (mapped) return mapped[fr ? 1 : 0];
  const planDur = /^d([A-Z][a-zA-Z0-9]*)$/.exec(label);
  if (planDur?.[1]) return fr ? `${planDur[1]} (j)` : `${planDur[1]} (days)`;
  const planStatus = /^s([A-Z][a-zA-Z0-9]*)$/.exec(label);
  if (planStatus?.[1]) return fr ? `${planStatus[1]} · statut` : `${planStatus[1]} · status`;
  const planOverlap = /^o([A-Z][a-zA-Z0-9]*)$/.exec(label);
  if (planOverlap?.[1]) return fr ? `${planOverlap[1]} · chevauchement` : `${planOverlap[1]} · overlap`;
  const spaced = label.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return spaced ? `${spaced.charAt(0).toUpperCase()}${spaced.slice(1)}` : label;
}

let functions: EvaluationContext["functions"];

/** Match bindings to the same evaluated titles users see, including inline items. */
function extractFlagLabels(parsed: ParseResult, state: SavedWorkspace["state"]): Map<string, string> {
  const labels = new Map<string, string>();
  functions ??= Object.fromEntries(Object.entries(formaLibrary.toJSONSchema().functions ?? {}).flatMap(([name, spec]) => {
    const fn = formaLibrary.functions?.[name]?.fn;
    return fn ? [[name, { ...spec, fn }]] : [];
  }));
  const ctx: EvaluationContext = { getState: name => state[name], resolveRef: () => undefined, functions };
  function visit(node: unknown): void {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!isElementNode(node)) return;
    const timeline = node.typeName === "TimelineItem";
    if (timeline || node.typeName === "CheckItem") {
      const binding = timeline ? node.props.done : node.props.checked;
      const title = timeline ? node.props.title : node.props.label;
      if (isReactiveAssign(binding) && typeof title === "string" && title.trim()) {
        labels.set(binding.target.replace(/^\$/, ""), title.trim());
      }
    } else Object.values(node.props).forEach(visit);
  }
  visit(evaluateRoot(parsed, { ctx, library: formaLibrary, store: null }));
  return labels;
}

function preparePlan(workspace: SavedWorkspace, fr: boolean) {
  const parsed = parseFormaProgram(workspace.code);
  const state = { ...parsed.stateDeclarations, ...workspace.state };
  const flags = /(?:TimelineItem|CheckItem)\s*\(/.test(workspace.code) ? extractFlagLabels(parsed, state) : new Map<string, string>();
  const verdict = deriveWorkspaceVerdict({ ...workspace, state }, fr ? "fr" : "en");
  const symbol = /[$€£]/.exec(verdict.unit)?.[0] ?? "$";
  return { ...workspace, state, flags, verdict, symbol };
}
type ComparisonPlan = ReturnType<typeof preparePlan>;

function buildRows(left: ComparisonPlan, right: ComparisonPlan, fr: boolean): CompareRow[] {
  const rows: CompareRow[] = [];
  const push = (label: string, l: string, r: string) => rows.push({ label, left: l, right: r, differs: l !== r });

  const leftNote = left.note?.trim() ?? ""; const rightNote = right.note?.trim() ?? "";
  if (leftNote || rightNote) push(fr ? "Note de décision" : "Decision note", leftNote || "—", rightNote || "—");
  const flagLabels = new Map([...right.flags, ...left.flags]);
  const leftFacts = utilityDetails(left), rightFacts = utilityDetails(right);
  const leftParams = leftFacts ?? flattenState(left.state, fr);
  const rightParams = rightFacts ?? flattenState(right.state, fr);
  const labels = [...new Set([...leftParams.keys(), ...rightParams.keys()])].sort((a, b) => a.localeCompare(b));
  for (const label of labels) {
    if (leftFacts?.has(label) || rightFacts?.has(label)) {
      push(label, leftParams.get(label) ?? "—", rightParams.get(label) ?? "—");
      continue;
    }
    const before = left.flags.get(label), after = right.flags.get(label);
    if (before && after && before !== after) {
      push(fr ? "Jalon" : "Milestone", before, after);
      if (leftParams.get(label) === rightParams.get(label)) continue;
    }
    const parts: string[] = [];
    let skip = false;
    for (const part of label.split(".")) {
      const human = flagLabels.get(part);
      if (human) parts.push(human);
      else if (/^[a-z]\d+$/i.test(part)) { skip = true; break; }
      else if (part === "days" && left.code.includes("$weeklyKm")) parts.push(fr ? "Séances par semaine" : "Run days per week");
      else if (part === "rate" && left.code.includes("$billable")) parts.push(fr ? "Taux horaire" : "Hourly rate");
      else parts.push(humanizeParamLabel(part, fr));
    }
    if (skip) continue;
    const leaf = label.split(".").pop() ?? label;
    push(parts.join(" · "), withUnit(leftParams.get(label) ?? "—", leaf, left, fr), withUnit(rightParams.get(label) ?? "—", leaf, right, fr));
  }
  // A stress test can change the projection while every input stays the same.
  if (!rows.some(row => row.differs) && (left.verdict.pill || right.verdict.pill) && left.verdict.headline !== right.verdict.headline) {
    push(fr ? "Résultat" : "Outcome", left.verdict.headline, right.verdict.headline);
  }
  return rows;
}

export function compareWorkspaces(a: SavedWorkspace, b: SavedWorkspace, lang?: ContextLang) {
  const fr = resolveFr(lang);
  const left = preparePlan(a, fr);
  const right = preparePlan(b, fr);
  const leftVerdict = left.verdict;
  const rightVerdict = right.verdict;
  const sameMetric = (code: string) => /MetricTile\(\s*"([^"]+)"/.exec(code)?.[1];
  const comparable = left.scenarioId === right.scenarioId && leftVerdict.unit === rightVerdict.unit
    && (left.scenarioId !== "live" || sameMetric(left.code) === sameMetric(right.code));
  const delta = comparable && leftVerdict.numericValue !== null && rightVerdict.numericValue !== null
    ? rightVerdict.numericValue - leftVerdict.numericValue
    : null;
  return { rows: buildRows(left, right, fr), leftVerdict, rightVerdict, delta };
}

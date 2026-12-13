import { utilityDetails } from "./utilitySummary";
import { evaluateRoot, isElementNode, isReactiveAssign, type EvaluationContext, type ParseResult } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { parseFormaProgram } from "./openuiParser";
import type { SavedWorkspace } from "./workspaceStore";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";

interface CompareRow { label: string; left: string; right: string; differs: boolean; }

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return Number.isInteger(value) ? value.toLocaleString("en-US") : value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "string") return value.length > 28 ? `${value.slice(0, 27)}…` : value;
  if (Array.isArray(value)) return `${value.length} items`;
  return `${Object.keys(value).length} fields`;
}

function flattenState(state: Record<string, unknown>, prefix = "", out = new Map<string, string>()): Map<string, string> {
  for (const [key, value] of Object.entries(state)) {
    if (key.startsWith("__openui_")) continue;
    const label = `${prefix}${key.replace(/^\$/, "")}`;
    const nested = value !== null && typeof value === "object" && !Array.isArray(value);
    if (nested && prefix.length === 0) flattenState(value as Record<string, unknown>, `${label}.`, out);
    else out.set(label, formatValue(value));
  }
  return out;
}

/** Prefer the sibling of this fork even if another live answer was opened later. */
export function comparisonPair(items: SavedWorkspace[], activeId?: string) {
  const sorted = [...items].sort((a, b) => b.updatedAt - a.updatedAt);
  const active = sorted.find(w => w.id === activeId) ?? sorted[0];
  if (!active) return [];
  const others = sorted.filter(w => w.id !== active.id);
  const base = (title: string) => title.trim().replace(/(?:\s*\((?:Plan\s+[A-Za-z0-9]+|Copy)\)|\s*·\s*\d+)+$/i, "").trim();
  const peers = others.filter(w => w.scenarioId === active.scenarioId);
  const title = base(active.title);
  const fork = title !== active.title.trim();
  const peer = peers.find(w => fork ? w.title.trim() === title : w.title.trim() === `${title} (Plan B)`)
    ?? peers.find(w => base(w.title) === title) ?? peers[0] ?? others[0];
  return fork && peer ? [peer, active] : [active, peer];
}

const PARAM_LABELS: Record<string, string> = { weeklyKm: "Weekly distance", longDay: "Long run day", billable: "Billable hours", taxReserve: "Tax reserve", monthlyBurn: "Monthly burn",
  cutPct: "Simulated reduction", cutScope: "Apply reduction to", sCloud: "Cloud share", sTools: "Work tools share",
  sMedia: "Media share", sOther: "Other share", rateMode: "Mortgage rate", downPct: "Down payment", wBattery: "Battery weight", wValue: "Value weight", wPortability: "Portability weight", rate: "Savings rate", income: "Monthly income", months: "Horizon", horizon: "Horizon", rent: "Monthly rent", price: "Home price", monthlyRent: "Monthly rent", homePrice: "Home price", cap: "Monthly cap", budget: "Trip budget", days: "Trip length", travelers: "Travelers", hours: "Deep-work hours" };
const PERCENT_PARAMS = new Set(["rate", "downPct", "cutPct", "sCloud", "sTools", "sMedia", "sOther", "stocks", "bonds", "cash", "pFlights", "pStay", "pFood", "pAct", "wBattery", "wValue", "wPortability"]);
const CURRENCY_PARAMS = new Set(["income", "monthlyRent", "homePrice", "monthlyBurn", "cap", "contribution", "tradeIn", "rent", "price", "budget"]);
function withUnit(raw: string, leaf: string, { code, symbol }: ComparisonPlan): string {
  if (!/^-?[\d,]+(?:\.\d+)?$/.test(raw)) return raw;
  if (leaf === "weeklyKm") return `${raw} km`;
  if (leaf === "rate" && code.includes("$billable")) return `${symbol}${raw}/hr`;
  if (leaf === "billable") return `${raw} h/wk`;
  if (leaf === "taxReserve") return `${raw}%`;
  if (PERCENT_PARAMS.has(leaf)) return `${raw}%`;
  if (CURRENCY_PARAMS.has(leaf)) return `${symbol}${raw}`;
  if (leaf === "months") return `${raw} mo`;
  if (leaf === "horizon") return `${raw} yrs`;
  if (leaf === "days") return `${raw} days`;
  if (leaf === "hours") return `${raw} h`;
  return raw;
}

function humanizeParamLabel(label: string): string {
  if (label.includes(".")) return label.split(".").map(humanizeParamLabel).join(" · ");
  const mapped = PARAM_LABELS[label]; if (mapped) return mapped;
  const planDur = /^d([A-Z][a-zA-Z0-9]*)$/.exec(label);
  if (planDur?.[1]) return `${planDur[1]} (days)`;
  const planStatus = /^s([A-Z][a-zA-Z0-9]*)$/.exec(label);
  if (planStatus?.[1]) return `${planStatus[1]} · status`;
  const planOverlap = /^o([A-Z][a-zA-Z0-9]*)$/.exec(label);
  if (planOverlap?.[1]) return `${planOverlap[1]} · overlap`;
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

function preparePlan(workspace: SavedWorkspace) {
  const parsed = parseFormaProgram(workspace.code);
  const state = { ...parsed.stateDeclarations, ...workspace.state };
  const flags = /(?:TimelineItem|CheckItem)\s*\(/.test(workspace.code) ? extractFlagLabels(parsed, state) : new Map<string, string>();
  const verdict = deriveWorkspaceVerdict({ ...workspace, state });
  const symbol = /[$€£]/.exec(verdict.unit)?.[0] ?? "$";
  return { ...workspace, state, flags, verdict, symbol };
}
type ComparisonPlan = ReturnType<typeof preparePlan>;

function buildRows(left: ComparisonPlan, right: ComparisonPlan): CompareRow[] {
  const rows: CompareRow[] = [];
  const push = (label: string, l: string, r: string) => rows.push({ label, left: l, right: r, differs: l !== r });

  const leftNote = left.note?.trim() ?? ""; const rightNote = right.note?.trim() ?? "";
  if (leftNote || rightNote) push("Decision note", leftNote || "—", rightNote || "—");
  const flagLabels = new Map([...right.flags, ...left.flags]);
  const leftFacts = utilityDetails(left), rightFacts = utilityDetails(right);
  const leftParams = leftFacts ?? flattenState(left.state);
  const rightParams = rightFacts ?? flattenState(right.state);
  const labels = [...new Set([...leftParams.keys(), ...rightParams.keys()])].sort((a, b) => a.localeCompare(b));
  for (const label of labels) {
    if (leftFacts?.has(label) || rightFacts?.has(label)) {
      push(label, leftParams.get(label) ?? "—", rightParams.get(label) ?? "—");
      continue;
    }
    const before = left.flags.get(label), after = right.flags.get(label);
    if (before && after && before !== after) {
      push("Milestone", before, after);
      if (leftParams.get(label) === rightParams.get(label)) continue;
    }
    const parts: string[] = [];
    let skip = false;
    for (const part of label.split(".")) {
      const human = flagLabels.get(part);
      if (human) parts.push(human);
      else if (/^[a-z]\d+$/i.test(part)) { skip = true; break; }
      else if (part === "days" && left.code.includes("$weeklyKm")) parts.push("Run days per week");
      else if (part === "rate" && left.code.includes("$billable")) parts.push("Hourly rate");
      else parts.push(humanizeParamLabel(part));
    }
    if (skip) continue;
    const leaf = label.split(".").pop() ?? label;
    push(parts.join(" · "), withUnit(leftParams.get(label) ?? "—", leaf, left), withUnit(rightParams.get(label) ?? "—", leaf, right));
  }
  // A stress test can change the projection while every input stays the same.
  if (!rows.some(row => row.differs) && (left.verdict.pill || right.verdict.pill) && left.verdict.headline !== right.verdict.headline) {
    push("Outcome", left.verdict.headline, right.verdict.headline);
  }
  return rows;
}

export function compareWorkspaces(a: SavedWorkspace, b: SavedWorkspace) {
  const left = preparePlan(a);
  const right = preparePlan(b);
  const leftVerdict = left.verdict;
  const rightVerdict = right.verdict;
  const sameMetric = (code: string) => /MetricTile\(\s*"([^"]+)"/.exec(code)?.[1];
  const comparable = left.scenarioId === right.scenarioId && leftVerdict.unit === rightVerdict.unit
    && (left.scenarioId !== "live" || sameMetric(left.code) === sameMetric(right.code));
  const delta = comparable && leftVerdict.numericValue !== null && rightVerdict.numericValue !== null
    ? rightVerdict.numericValue - leftVerdict.numericValue
    : null;
  return { rows: buildRows(left, right), leftVerdict, rightVerdict, delta };
}

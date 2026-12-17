import { instrumentRequest } from "@/composition/instruments";
import incomeCode from "./programs/income.openui?raw";
import citiesCode from "./programs/cities.openui?raw";
import runningCode from "./programs/running.openui?raw";
import { customizeProgramWithPrompt } from "./paramParser";
import { allocationProgram } from "./programs/allocation";
import { buildNotebookProgram, isNotebookIntent } from "./notebookIntent";
import { laptopChecklistProgram, laptopProgram } from "./programs/laptop";
import {
  laptopBudgetPatch,
  rentStressPatch,
  savingsStressPatch,
  sprintProtectPatch,
  subTrimPatch,
  travelCutPatch,
} from "./programs/patches";
import { plannerProgram } from "./programs/planner";
import { resolvePlanScenario } from "@/plan/planScenario";
import { rentVsBuyProgram } from "./programs/rentVsBuy";
import { savingsProgram } from "./programs/savings";
import { sprintProgram } from "./programs/sprint";
import { subscriptionsProgram } from "./programs/subscriptions";
import { travelProgram } from "./programs/travel";
import type { ScenarioMeta } from "./types";
import { universalInstant } from "./universalInstant";
import { asksForPlan, preciseTemplate } from "./offlineScope";
import { assignmentProgram } from "@/composition/program";
import { placeProgramFromPrompt } from "@/geography/program";

/** The six flagship one-click scenarios of the Living Decision Studio. */
export const SCENARIO_CATALOG: ScenarioMeta[] = [
  {
    id: "savings",
    title: "Savings & Runway Simulator",
    shortLabel: "Savings",
    prompt: "Model my monthly savings and project my emergency fund",
    tag: "Money",
  },
  {
    id: "rent-vs-buy",
    title: "Rent vs Buy Home Simulator",
    shortLabel: "Rent vs Buy",
    prompt: "Compare renting and buying a home over ten years",
    tag: "Housing",
  },
  {
    id: "laptop",
    title: "Laptop & Gear Decision Matrix",
    shortLabel: "Laptop",
    prompt: "Compare laptops under budget and pick the best fit",
    tag: "Decision",
  },
  {
    id: "sprint",
    title: "Weekly Deep-Work Sprint Planner",
    shortLabel: "Sprint",
    prompt: "Plan a realistic sprint and protect daily deep work",
    tag: "Focus",
  },
  {
    id: "travel",
    title: "Trip & Travel Budget Planner",
    shortLabel: "Trip Budget",
    prompt: "Plan a trip budget across flights, stays, food and activities",
    tag: "Travel",
  },
  {
    id: "subscriptions",
    title: "Recurring Burn & Subscription Audit",
    shortLabel: "Spend Audit",
    prompt: "Audit recurring subscriptions and cap the monthly burn",
    tag: "Spend",
  },
];

/** Complete, hand-written OpenUI Lang 1.0 programs used by the instant engine. */
export const LOCAL_PROGRAMS: Record<string, { title: string; code: string }> = {
  running: { title: "Half marathon · 10 weeks", code: runningCode },
  cities: { title: "Lisbon, Porto or Valencia?", code: citiesCode },
  income: { title: "Freelance income", code: incomeCode },
  savings: savingsProgram,
  laptop: laptopProgram,
  sprint: sprintProgram,
  travel: travelProgram,
  "rent-vs-buy": rentVsBuyProgram,
  subscriptions: subscriptionsProgram,
  allocation: allocationProgram,
  "laptop-checklist": laptopChecklistProgram,
  planner: plannerProgram,
};

/** Statement patches applied through mergeStatements() on a living tab. */
export const LOCAL_PATCHES: Record<string, string> = {
  "savings-stress": savingsStressPatch,
  "laptop-budget": laptopBudgetPatch,
  "sprint-protect": sprintProtectPatch,
  "travel-cut": travelCutPatch,
  "rent-stress": rentStressPatch,
  "sub-trim": subTrimPatch,
};

/** Which base program each patch is designed to refine. */
export const PATCH_TARGETS: Record<string, string> = {
  "savings-stress": "savings",
  "laptop-budget": "laptop",
  "sprint-protect": "sprint",
  "travel-cut": "travel",
  "rent-stress": "rent-vs-buy",
  "sub-trim": "subscriptions",
};

const FALLBACK_ID = "planner";

interface MatchRule {
  id: string;
  keywords: string[];
  exactWords?: string[];
}

const MATCH_RULES: MatchRule[] = [
  { id: "laptop-checklist", keywords: ["pre-purchase", "pre purchase", "before you buy", "laptop checklist", "checkout checklist", "finalist checklist"] },
  { id: "laptop", keywords: ["laptop", "macbook", "thinkpad", "computer", "battery", "spec", "checkout", "gear", "ordinateur", "pc portable"] },
  {
    id: "rent-vs-buy", exactWords: ["rent"],
    keywords: [
      "rent vs", "renting", "mortgage", "housing", "down payment", "home equity", "buy a home", "buying a home",
      "loyer",
    ],
  },
  { id: "subscriptions", keywords: ["subscription", "recurring", "abonnement", "abonnements", "dépenses", "depenses", "burn audit", "spend audit", "monthly burn", "saas", "cancel"] },
  { id: "travel", keywords: ["trip", "travel", "vacation", "holiday", "voyage", "vacances", "séjour", "sejour", "itinerary", "hotel", "flight", "destination"] },
  { id: "sprint", keywords: ["sprint", "scrum", "deadline", "capacity", "deep work", "focus time", "two-week", "semaine", "concentration"] },
  { id: "allocation", keywords: ["allocation", "portfolio", "rebalance", "stress-test", "stress test", "stocks", "bonds"] },
  { id: "savings", keywords: ["save", "saving", "savings", "épargn", "épargne", "epargn", "économis", "economis", "emergency fund", "income", "salary", "invest", "money", "budget", "goal", "runway"] },
  { id: "planner", keywords: ["daily", "today", "schedule", "routine", "planner", "plan", "priorit"] },
];

/** Lowercases and turns punctuation into spaces so `$2,400/mo?` becomes tokens. */
function normalizeForMatch(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}

function ruleMatches(rule: MatchRule, tokens: string[], normalized: string): boolean {
  if ((rule.exactWords ?? []).some((word) => tokens.includes(word))) return true;
  const padded = ` ${normalized} `;
  return rule.keywords.some((keyword) => {
    const needle = normalizeForMatch(keyword);
    if (needle.length === 0) return false;
    return needle.includes(" ")
      ? padded.includes(` ${needle} `)
      : tokens.some((token) => token.startsWith(needle));
  });
}

function matchProgramId(prompt: string): string | null {
  const normalized = normalizeForMatch(prompt);
  if (normalized.length === 0) return null;
  const tokens = normalized.split(" ");
  if (tokens.includes("louer") && tokens.includes("acheter")) return "rent-vs-buy";
  for (const rule of MATCH_RULES) {
    if (ruleMatches(rule, tokens, normalized)) return rule.id;
  }
  return null;
}

function toScenario(id: string, prompt: string): { id: string; title: string; code: string } {
  const program = LOCAL_PROGRAMS[id] ?? LOCAL_PROGRAMS[FALLBACK_ID];
  if (!program) throw new Error(`Missing local OpenUI program: ${id}`);
  const customized = customizeProgramWithPrompt(id, program.title, program.code, prompt);
  return { id, title: customized.title, code: customized.code };
}

/** A ten-week running request can include a weekly distance and a long-run day. */
function runningPlan(prompt: string) {
  const phrase = normalizeForMatch(prompt);
  if (!/\bhalf marathon\b/.test(phrase) || !/\b10 weeks?\b/.test(phrase)) return;
  const weekly = /\b(\d+) km (?:per )?week\b/.exec(phrase)?.[1];
  if (!weekly || Number(weekly) < 18 || Number(weekly) > 56 || Number(weekly) % 2 !== 0) return;
  const day = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    .find(d => phrase.includes(`${d.toLowerCase()} long run`));
  const plan = toScenario("running", "");
  const code = plan.code.replace(/^\$weeklyKm = \d+$/m, `$weeklyKm = ${Number(weekly)}`);
  return { ...plan, code: day ? code.replace(/^\$longDay = ".*"$/m, `$longDay = "${day}"`) : code };
}

const TYPED_STARTERS = new Map([
  ["plan a half marathon", "running"],
  ["plan my first half marathon in 10 weeks", "running"],
  ["compare cities", "cities"],
  ["plan my week", "sprint"],
  ["simulate income", "income"],
]);

/** The home form can ask for more detail instead of showing the generic fallback. */
export function supportsLocalPrompt(prompt: string): boolean {
  const clean = prompt.trim();
  if (TYPED_STARTERS.has(clean.toLowerCase().replace(/[.!?]+$/, "")) ||
    instrumentRequest(clean) || runningPlan(clean) || assignmentProgram(clean) || placeProgramFromPrompt(clean) || resolvePlanScenario(clean)) return true;
  const universal = universalInstant(clean);
  if (universal) return universal.id === "universal-compare" || asksForPlan(clean);
  const id = matchProgramId(clean);
  return !!id && preciseTemplate(id, normalizeForMatch(clean));
}

/**
 * Resolve a scenario id or a free-form prompt to a complete local program.
 * Explicit ids win; otherwise keywords pick a flagship screen, and anything
 * unrecognised receives the general interactive planner. A free-form prompt
 * also rewrites money, horizon, party size, currency and destination values.
 */
export function resolveLocalScenario(input: { scenarioId?: string; prompt?: string }): {
  id: string;
  title: string;
  code: string;
} {
  const requested = input.scenarioId?.trim();
  const prompt = input.prompt?.trim() ?? "";
  if (requested && LOCAL_PROGRAMS[requested]) return toScenario(requested, prompt);

  if (prompt.length > 0) {
    const starter = TYPED_STARTERS.get(prompt.toLowerCase().replace(/[.!?]+$/, ""));
    if (starter && !requested) return toScenario(starter, "");
    const tools = !requested && instrumentRequest(prompt);
    if (tools) return "issue" in tools ? {
      id: "instruments", title: tools.issue, code: 'root = Surface([header])\nheader = SurfaceHeader(' + JSON.stringify(tools.issue) + ')',
    } : tools;
    const composed = !requested && (assignmentProgram(prompt) ?? placeProgramFromPrompt(prompt));
    if (composed) return composed;
    const training = !requested && runningPlan(prompt);
    if (training) return training;
    const planned = !requested ? resolvePlanScenario(prompt) : null;
    if (planned) return planned;
    const universal = universalInstant(prompt);
    if (universal) return universal;
    if (!requested && isNotebookIntent(prompt)) return buildNotebookProgram(prompt);
  }
  const matched = prompt.length > 0 ? matchProgramId(prompt) : null;
  return toScenario(matched ?? FALLBACK_ID, prompt);
}

const JSON_VERBOSITY_FACTOR = 2.4;
const JSON_OVERHEAD_PER_STATEMENT = 18;

/** Deterministic JSON-equivalent character estimate for the inspector. */
export function estimateJsonChars(code: string): number {
  const statements = code.split("\n").filter((line) => line.includes("=")).length;
  return Math.round(code.length * JSON_VERBOSITY_FACTOR + statements * JSON_OVERHEAD_PER_STATEMENT);
}

/** Percentage of tokens saved by OpenUI Lang versus the equivalent JSON. */
export function estimateTokenSavings(code: string): number {
  if (code.length === 0) return 0;
  const estimatedJson = estimateJsonChars(code);
  return Math.max(0, Math.min(100, Math.round((1 - code.length / estimatedJson) * 100)));
}

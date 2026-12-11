import { customizeProgramWithPrompt } from "./paramParser";
import { allocationProgram } from "./programs/allocation";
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
import { rentVsBuyProgram } from "./programs/rentVsBuy";
import { savingsProgram } from "./programs/savings";
import { sprintProgram } from "./programs/sprint";
import { subscriptionsProgram } from "./programs/subscriptions";
import { travelProgram } from "./programs/travel";
import type { ScenarioMeta } from "./types";
import { universalInstant } from "./universalInstant";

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
  { id: "laptop", keywords: ["laptop", "macbook", "thinkpad", "notebook", "computer", "battery", "spec", "checkout", "gear", "ordinateur", "pc portable"] },
  { id: "rent-vs-buy", keywords: ["rent vs", "renting", "mortgage", "loyer", "housing", "down payment", "home equity", "buy a home", "buying a home"], exactWords: ["rent"] },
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
    const universal = universalInstant(prompt);
    if (universal) return universal;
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

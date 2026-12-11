import { allocationProgram } from "./programs/allocation";
import { laptopChecklistProgram, laptopProgram } from "./programs/laptop";
import { laptopBudgetPatch, savingsStressPatch, sprintProtectPatch } from "./programs/patches";
import { plannerProgram } from "./programs/planner";
import { savingsProgram } from "./programs/savings";
import { sprintProgram } from "./programs/sprint";
import type { ScenarioMeta } from "./types";

/** The three one-click Slow Burn scenarios shown on the welcome canvas. */
export const SCENARIO_CATALOG: ScenarioMeta[] = [
  {
    id: "savings",
    title: "Savings simulator",
    shortLabel: "Savings",
    prompt: "Model my monthly savings and project my emergency fund",
    tag: "Money",
  },
  {
    id: "laptop",
    title: "Laptop decision matrix",
    shortLabel: "Laptop",
    prompt: "Compare laptops under budget and pick the best value",
    tag: "Decision",
  },
  {
    id: "sprint",
    title: "Sprint planner",
    shortLabel: "Sprint",
    prompt: "Plan a realistic sprint and protect daily deep work",
    tag: "Planning",
  },
];

/** Complete, hand-written OpenUI Lang 1.0 programs used by the instant engine. */
export const LOCAL_PROGRAMS: Record<string, { title: string; code: string }> = {
  savings: savingsProgram,
  allocation: allocationProgram,
  laptop: laptopProgram,
  "laptop-checklist": laptopChecklistProgram,
  sprint: sprintProgram,
  planner: plannerProgram,
};

/** Statement patches applied through mergeStatements() on a living tab. */
export const LOCAL_PATCHES: Record<string, string> = {
  "savings-stress": savingsStressPatch,
  "laptop-budget": laptopBudgetPatch,
  "sprint-protect": sprintProtectPatch,
};

/** Which base program each patch is designed to refine. */
export const PATCH_TARGETS: Record<string, string> = {
  "savings-stress": "savings",
  "laptop-budget": "laptop",
  "sprint-protect": "sprint",
};

const FALLBACK_ID = "planner";

interface MatchRule {
  id: string;
  keywords: string[];
}

const MATCH_RULES: MatchRule[] = [
  { id: "laptop-checklist", keywords: ["pre-purchase", "pre purchase", "before you buy", "laptop checklist", "checkout checklist"] },
  { id: "allocation", keywords: ["allocation", "stress-test", "stress test", "rebalance", "split", "essentials", "buffer"] },
  { id: "laptop", keywords: ["laptop", "macbook", "notebook", "computer", "battery", "spec", "checkout"] },
  { id: "sprint", keywords: ["sprint", "scrum", "deadline", "capacity", "deep work", "focus time", "two-week"] },
  { id: "savings", keywords: ["saving", "savings", "emergency fund", "income", "salary", "invest", "money", "budget", "goal"] },
  { id: "planner", keywords: ["daily", "today", "schedule", "routine", "planner", "plan", "priorit"] },
];

function matchProgramId(prompt: string): string | null {
  const normalized = prompt.toLowerCase();
  for (const rule of MATCH_RULES) {
    if (rule.keywords.some((keyword) => normalized.includes(keyword))) return rule.id;
  }
  return null;
}

function toScenario(id: string): { id: string; title: string; code: string } {
  const program = LOCAL_PROGRAMS[id] ?? LOCAL_PROGRAMS[FALLBACK_ID];
  if (!program) throw new Error(`Missing local OpenUI program: ${id}`);
  return { id, title: program.title, code: program.code };
}

/**
 * Resolve a scenario id or a free-form prompt to a complete local program.
 * Explicit ids win; otherwise keywords pick a flagship screen, and anything
 * unrecognised receives the general interactive planner.
 */
export function resolveLocalScenario(input: { scenarioId?: string; prompt?: string }): {
  id: string;
  title: string;
  code: string;
} {
  const requested = input.scenarioId?.trim();
  if (requested && LOCAL_PROGRAMS[requested]) return toScenario(requested);

  const prompt = input.prompt?.trim() ?? "";
  const matched = prompt.length > 0 ? matchProgramId(prompt) : null;
  return toScenario(matched ?? FALLBACK_ID);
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

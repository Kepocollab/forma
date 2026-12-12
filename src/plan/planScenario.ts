import { todayIso } from "./planDates";
import { isPlanPrompt, parsePlanPrompt } from "./planPrompt";
import { buildPlanProgram } from "./planProgram";
import { buildStoryboardProgram, isStoryboardPrompt, parseStoryboardPrompt } from "./storyboard";

export interface GeneratedScenario {
  id: string;
  title: string;
  code: string;
}

/**
 * Keyless Instant generation for project plans and storyboards. Mirrors
 * engine-rs/src/plan (same tokens, same program text) so the Rust SSE path matches.
 */
export function resolvePlanScenario(prompt: string, today: string = todayIso()): GeneratedScenario | null {
  if (isStoryboardPrompt(prompt)) {
    return { id: "storyboard", title: "Storyboard", code: buildStoryboardProgram(parseStoryboardPrompt(prompt)) };
  }
  if (!isPlanPrompt(prompt)) return null;
  const plan = parsePlanPrompt(prompt, today);
  if (!plan) return null;
  return { id: "project-plan", title: plan.title, code: buildPlanProgram(plan) };
}

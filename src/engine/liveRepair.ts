import { createParser } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { extractOpenUiProgram, stripOpenUiEnvelope } from "./liveShared";

export interface OpenUiValidation {
  ok: boolean;
  errors: string[];
}

/** Surgical addendum appended to the system prompt for patch-mode turns. */
export const PATCH_MODE_ADDENDUM = [
  "PATCH MODE — surgical refinement of the current surface (the previous assistant message).",
  "Return ONLY the 2-6 OpenUI Lang statements that change or are added (plus the updated container statement, e.g. root or its board line, if you add a child reference) so the host can merge them into the living surface in place.",
  "NEVER repeat untouched statements, NEVER wrap in Markdown fences or add prose, and preserve existing $state variable names unless you intentionally add new ones.",
  "Match the user domain and units verbatim, and keep every statement on a single line.",
].join("\n");

const SMART_DOUBLE = /[“”«»]/g;
const SMART_SINGLE = /[‘’]/g;

/**
 * Removes OpenUI Gateway envelope markers (`]]>openui:content?...`,
 * `]]>openui:end`, `<![CDATA[`) from gateway output while preserving every
 * valid OpenUI Lang statement that follows or precedes them on the same line.
 * Must run before `mergeStatements` and before `createParser`.
 */
export function sanitizeOpenUiOutput(raw: string): string {
  return stripOpenUiEnvelope(raw);
}

/**
 * Deterministic safe cleanup of a streamed program: strips the gateway
 * envelope, Markdown fences and stray prose, straightens smart quotes,
 * removes trailing semicolons and blank noise. Purely textual, so it is
 * safe to run per chunk.
 */
export function normalizeOpenUiSyntax(raw: string): string {
  return extractOpenUiProgram(sanitizeOpenUiOutput(raw))
    .replace(SMART_DOUBLE, '"')
    .replace(SMART_SINGLE, "'")
    .split("\n")
    .map((line) => line.replace(/\s*;\s*$/, "").trimEnd())
    .filter((line) => line.trim().length > 0)
    .join("\n");
}

let cachedParser: ReturnType<typeof createParser> | null = null;

function parser(): ReturnType<typeof createParser> {
  cachedParser ??= createParser(formaLibrary.toJSONSchema(), formaLibrary.root);
  return cachedParser;
}

/**
 * Parses a complete program with the real Forma library and reports every
 * validation error, unresolved reference and orphaned statement. A program
 * is committable only when all three channels are empty.
 */
export function validateOpenUiProgram(code: string): OpenUiValidation {
  const clean = sanitizeOpenUiOutput(code);
  if (clean.trim().length === 0) return { ok: false, errors: ["empty: no OpenUI statements"] };
  const result = parser().parse(clean);
  const errors = [
    ...result.meta.errors.map((entry) => `${entry.code}: ${entry.component} ${entry.message}`.trim()),
    ...result.meta.unresolved.map((name) => `unresolved: ${name} is referenced but never defined`),
    ...result.meta.orphaned.map((name) => `orphaned: ${name} is defined but never used`),
  ];
  return { ok: errors.length === 0, errors };
}

export interface BuildRepairPromptOptions {
  mode?: "surface" | "patch";
  currentSurface?: string;
}

/** Concise repair prompt carrying the exact parser verdict back to the model. */
export function buildRepairPrompt(originalPrompt: string, brokenCode: string, errors: string[], options?: BuildRepairPromptOptions): string {
  const listed = errors.slice(0, 12).map((entry) => `- ${entry}`).join("\n");
  if (options?.mode === "patch") {
    return [
      "The OpenUI Lang patch you just returned failed validation. Return ONLY the 2-6 corrected delta statements to merge into the current surface: fix ONLY the syntax/prop problems listed below, keep the same layout and $state names, use straight quotes, no Markdown fences, no prose. Do NOT return the full program or a full surface.",
      `Original request: ${originalPrompt.slice(0, 400)}`,
      `Parser errors:\n${listed}`,
      `Broken patch:\n${brokenCode.slice(0, 6000)}`,
      ...(options.currentSurface ? [`Current surface:\n${options.currentSurface.slice(0, 6000)}`] : []),
    ].join("\n\n");
  }
  return [
    "The OpenUI Lang you just returned failed validation. Return the complete corrected program only: fix ONLY the syntax/prop problems listed below, keep the same layout and $state names, use straight quotes, no Markdown fences, no prose.",
    `Original request: ${originalPrompt.slice(0, 400)}`,
    `Parser errors:\n${listed}`,
    `Broken program:\n${brokenCode.slice(0, 6000)}`,
  ].join("\n\n");
}

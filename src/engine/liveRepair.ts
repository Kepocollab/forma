import { mergeStatements } from "@openuidev/react-lang";
import { extractOpenUiProgram, stripOpenUiEnvelope } from "./liveShared";
import { parseFormaProgram } from "./openuiParser";
import { readRefineProgram, restoreChildLists, structuralErrors } from "./refineLists";
import { isAddition } from "./instrumentContract";
import { removalScope, retentionPatch, scopedRemovalErrors } from "./refineRemoval";
import { numericRefine } from "./numericRefine";
import { normalizeOpenUiStatement } from "./liveLiteralSyntax";

export interface OpenUiValidation {
  ok: boolean;
  errors: string[];
}

/** Surgical addendum appended to the system prompt for patch-mode turns. */
export const PATCH_MODE_ADDENDUM = [
  "PATCH MODE — surgical refinement of the current surface (the previous assistant message).",
  "Return ONLY the 2-6 OpenUI Lang statements that change or are added (plus the updated container statement, e.g. root or its board line, if you add a child reference) so the host can merge them into the living surface in place.",
  "NEVER repeat untouched statements, NEVER wrap in Markdown fences or add prose, and preserve existing $state variable names unless you intentionally add new ones.",
  "NEVER drop existing children from `root` or `SectionGrid`. When refining an existing block (e.g. changing a cap, adding an option, trimming 30%), patch the existing variable names in place and keep every untouched panel, slider, KPI, chart, and list intact.",
  "When editing a list item, update only that item under its existing statement name, id and $binding. Do not reattach it or its board to root.",
  "For SpatialBoard ($layout JSON), coordinates are in metres from top-left (0,0) (north y=h/2, south y=height-h/2, west x=w/2, east x=width-h/2, rot in degrees [0,360)); always preserve every untouched piece in pieces.",
  "Match the user domain and units verbatim, and keep every statement on a single line.",
].join("\n");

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
 * envelope, Markdown fences and stray prose, repairs only outer quote delimiters,
 * removes trailing semicolons and blank noise. Purely textual, so it is
 * safe to run per chunk.
 */
export function normalizeOpenUiSyntax(raw: string): string {
  return extractOpenUiProgram(sanitizeOpenUiOutput(raw))
    .split("\n")
    .map(normalizeOpenUiStatement)
    .filter((line) => line.trim().length > 0)
    .join("\n");
}

/**
 * Parses a complete program with the real Forma library and reports every
 * validation error, unresolved reference and orphaned statement. A program
 * is committable only when all three channels are empty.
 */
export function validateOpenUiProgram(code: string): OpenUiValidation {
  const clean = sanitizeOpenUiOutput(code);
  if (clean.trim().length === 0) return { ok: false, errors: ["empty: no OpenUI statements"] };
  const result = parseFormaProgram(clean);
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
      "The OpenUI Lang patch you just returned failed validation. Return ONLY the 2-6 corrected delta statements to merge into the current surface: fix ONLY the listed validation or interaction errors. Keep the same layout and $state names unless an error explicitly requires an interaction to be replaced. Use straight quotes, no Markdown fences, no prose. Do NOT return the full program or a full surface.",
      `Original request: ${originalPrompt.slice(0, 400)}`,
      `Parser errors:\n${listed}`,
      `Broken patch:\n${brokenCode.slice(0, 6000)}`,
      ...(options.currentSurface ? [`Current surface:\n${options.currentSurface.slice(0, 6000)}`] : []),
    ].join("\n\n");
  }
  return [
    "The OpenUI Lang you just returned failed validation. Return the complete corrected program only: fix ONLY the listed validation or interaction errors. Keep the same layout and $state names unless an error explicitly requires an interaction to be replaced. Use straight quotes, no Markdown fences, no prose.",
    `Original request: ${originalPrompt.slice(0, 6000)}`,
    `Parser errors:\n${listed}`,
    `Broken program:\n${brokenCode.slice(0, 6000)}`,
  ].join("\n\n");
}

/** Explicit repair message carried into the patch-mode repair prompt when a patch destroys existing sections. */
export const DESTRUCTIVE_PATCH_MESSAGE = "CRITICAL: Your patch dropped existing sections from root. Keep ALL existing root children intact and only update/add the requested blocks.";

const SCOPED_REMOVAL_MESSAGE = "CRITICAL: Remove only the uniquely named section or item. Keep all other sections, rows and values intact.";
const STATEMENT_LOSS_LIMIT = 0.4;

export interface GuardDestructivePatchInput {
  currentCode: string; patchCode: string; instruction?: string; liveState?: Record<string, unknown>;
  /** Candidate merged program (from `mergeStatements`); computed internally when omitted. */
  mergedCode?: string;
}

export interface GuardDestructivePatchResult {
  /** Corrected patch when `repaired`, otherwise the original patch unchanged. */
  patchCode: string;
  /** Merged program for `patchCode` (fused program when `repaired`). */
  mergedCode: string;
  /** Candidate dropped or duplicated children, changed a binding or lost >40% of statements. */
  destructive: boolean;
  /** Deterministic fusion rebuilt the patch and the fused merge validates (orphans allowed). */
  repaired: boolean;
  /** Still destructive/lossy: one network repair turn must run with `message` in the prompt. */
  shouldRepair: boolean;
  message: string | null; errors: string[]; droppedChildren: string[]; explicitRemoval: boolean;
  currentStatementCount: number;
  /** Statement count of the returned `mergedCode`. */
  mergedStatementCount: number;
  /** Statement loss of the candidate merged program vs `currentCode`, before any repair. */
  lossRatio: number;
}

/** Non-empty statement count (OpenUI programs here are statement-per-line). */
export function countStatements(code: string): number {
  return sanitizeOpenUiOutput(code).split("\n").filter((line) => line.trim().length > 0).length;
}

/** Reference names in the root surface. */
export function extractRootChildren(code: string): string[] {
  const root = readRefineProgram(sanitizeOpenUiOutput(code)).get("root");
  return root?.node.k === "Comp" && root.node.name === "Surface" ? root.lists.get(0) ?? [] : [];
}

function tryMerge(currentCode: string, patchCode: string): string | null { try { return mergeStatements(currentCode, patchCode, "root"); } catch { return null; } }
function statementLoss(currentCount: number, mergedCount: number): number { return currentCount > 0 ? Math.max(0, (currentCount - mergedCount) / currentCount) : 0; }

/** Restore partial containers before allowing mergeStatements to collect unreachable children. */
export function guardDestructivePatch(input: GuardDestructivePatchInput): GuardDestructivePatchResult {
  const currentCode = sanitizeOpenUiOutput(input.currentCode);
  const patchCode = sanitizeOpenUiOutput(input.patchCode);
  const instruction = input.instruction ?? "";
  const current = readRefineProgram(currentCode);
  const removal = removalScope(current, instruction, input.liveState);
  const explicitRemoval = removal.removed.size > 0 || !!removal.item;
  const keepData = removal.requested || isAddition(instruction);
  const exact = numericRefine(currentCode, instruction);
  const valueScope = exact && typeof exact !== "string" ? exact : undefined;
  const appearanceOnly = /^(?:(?:please|stp)\s+)?(?:rename|renomme[rz]?|(?:change|update|edit)\s+(?:the\s+)?(?:heading|title|caption)|(?:change|modifie)\s+(?:le\s+)?titre)\b/iu.test(instruction.trim());
  const renameTarget = /^(?:(?:please|stp)\s+)?(?:rename|renomme[rz]?)\s+(?:(?:the view|la vue)\s+)?(.+?)\s+(?:to|en)\s+/iu.exec(instruction.trim())?.[1];
  const candidateMerged = input.mergedCode !== undefined ? sanitizeOpenUiOutput(input.mergedCode) : tryMerge(currentCode, patchCode) ?? patchCode;
  const currentStatementCount = countStatements(currentCode);
  const candidateCount = countStatements(candidateMerged);
  const lossRatio = statementLoss(currentStatementCount, candidateCount);
  const counts = { currentStatementCount, mergedStatementCount: candidateCount, lossRatio, explicitRemoval };
  const { patch, droppedChildren } = removal.requested
    ? { patch: retentionPatch(current, removal), droppedChildren: [] }
    : restoreChildLists(current, patchCode);
  const base = { patchCode, mergedCode: candidateMerged, droppedChildren, ...counts };
  const clean = { shouldRepair: false, message: null, errors: [] };
  if (currentStatementCount === 0) return { ...base, ...clean, destructive: false, repaired: false };

  const fused = patch === null ? candidateMerged : tryMerge(currentCode, patch);
  const errors = fused === null ? ["Invalid patch"] : structuralErrors(current, fused, {
    removed: removal.removed, item: removal.item, keepData, patch: patch ?? patchCode, liveState: input.liveState,
    valueScope, appearanceOnly, renameTarget, instruction,
  });
  if (typeof exact === "string") errors.unshift(exact);
  if (fused !== null && removal.requested) errors.push(...scopedRemovalErrors(current, readRefineProgram(fused), removal));
  const size = fused === null ? 0 : countStatements(fused);
  const message = removal.requested ? SCOPED_REMOVAL_MESSAGE : DESTRUCTIVE_PATCH_MESSAGE;
  if (!explicitRemoval && statementLoss(currentStatementCount, size) > STATEMENT_LOSS_LIMIT) errors.push(message);
  if (patch !== null && fused !== null) {
    const validation = validateOpenUiProgram(fused);
    errors.push(...validation.errors.filter(error => !error.startsWith("orphaned:")));
    if (errors.length === 0 && fused !== currentCode) {
      return { ...base, ...clean, destructive: true, repaired: true, patchCode: patch, mergedCode: fused, mergedStatementCount: size };
    }
  } else if (errors.length === 0) {
    return { ...base, ...clean, destructive: false, repaired: false };
  }
  return {
    ...base, destructive: true, repaired: false, shouldRepair: true, message,
    errors: [...new Set([message, ...errors])],
  };
}

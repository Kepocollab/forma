import { mergeStatements } from "@openuidev/react-lang";
import { extractOpenUiProgram, stripOpenUiEnvelope } from "./liveShared";
import { parseFormaProgram } from "./openuiParser";
import { normalizeOpenUiStatement } from "./liveLiteralSyntax";

export interface OpenUiValidation {
  ok: boolean;
  errors: string[];
}

/** Surgical addendum appended to the system prompt for patch-mode turns. */
export const PATCH_MODE_ADDENDUM = [
  "PATCH MODE — surgical refinement of the current surface (the previous assistant message).",
  "Return ONLY the 2-6 OpenUI Lang statements that change or are added (plus the updated container statement, e.g. `root = Surface([...])` or its board line, if you add a child reference) so the host can merge them into the living surface in place.",
  "NEVER repeat untouched statements, NEVER wrap in Markdown fences or add prose, and preserve existing `$state` variable names across all 36 Outils unless you intentionally add new ones.",
  "NEVER drop untouched children from `root = Surface([...])`. When refining an existing block, patch its existing variable names in place: update `WeightedMatrix` criteria/candidates by their existing statement names (keeping untouched `MatrixCriterion`/`MatrixCandidate` rows), `BudgetSplit` slices by their existing `BudgetSlice` names, `NotebookBoard` lines in place, any `ChecklistBoard`/`TimelineBoard`/`DataTable` row under its existing statement name, id, and `$binding`, and any TRAIT Canvas block (`TranslateCard`, `GlossCard`, `InkScene`/`InkPath`/`InkCallout`, `ScatterPlot`/`ScatterPoint`, `StepFlow`/`FlowNode`, `AnnotatedExcerpt`/`TextSpan`, `AxisCompare`/`AxisRow`, `LiveFormula`/`FormulaVar`) preserving its `$focus`/`$selected`/`$active`/`$values` state variable.",
  "When patching a component whose array items were written inline, keep every unchanged item inline or declare every symbol referenced in the array.",
  "Do not reattach a patched child row to `root`.",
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
export const STATEMENT_LOSS_LIMIT = 0.4;

export interface GuardDestructivePatchInput {
  currentCode: string;
  patchCode: string;
  mergedCode?: string;
  instruction?: string;
  liveState?: Record<string, unknown>;
}

export interface GuardDestructivePatchResult {
  destructive: boolean;
  repaired: boolean;
  shouldRepair: boolean;
  message: string | null;
  errors: string[];
  patchCode: string;
  mergedCode: string;
  droppedChildren: string[];
  currentStatementCount: number;
  mergedStatementCount: number;
  lossRatio: number;
  explicitRemoval: boolean;
}

/** Counts non-empty OpenUI Lang statement lines. */
export function countStatements(code: string): number {
  return sanitizeOpenUiOutput(code)
    .split("\n")
    .filter((line) => /^\s*[$A-Za-z_][A-Za-z0-9_]*\s*=/.test(line)).length;
}

const EXPLICIT_REMOVAL_RE = /\b(?:remove|delete|drop|hide|supprim\w*|retir\w*|enl[èe]v\w*)\b/iu;
const ROOT_SURFACE_RE = /^(\s*root\s*=\s*Surface\s*\(\s*\[)([^\]]*)(\]\s*\)\s*)$/m;

/** Split a top-level comma-separated OpenUI identifier list without breaking on quoted strings. */
function splitRootRefs(raw: string): string[] {
  const out: string[] = [];
  let buf = ""; let inStr = false; let quote = ""; let escaped = false; let depth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (inStr) {
      buf += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = true; quote = ch; buf += ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") { depth += 1; buf += ch; continue; }
    if ((ch === ")" || ch === "]" || ch === "}") && depth > 0) { depth -= 1; buf += ch; continue; }
    if (ch === "," && depth === 0) { const item = buf.trim(); if (item) out.push(item); buf = ""; continue; }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail) out.push(tail);
  return out;
}

function findRootStatement(code: string): { line: string; refs: string[]; start: number; end: number } | null {
  const clean = sanitizeOpenUiOutput(code);
  const re = /^\s*root\s*=\s*Surface\s*\(\s*\[/gm;
  const match = re.exec(clean);
  if (!match) return null;
  const listStart = match.index + match[0].length;
  let inStr = false; let quote = ""; let escaped = false; let bracket = 1; let pos = listStart;
  while (pos < clean.length && bracket > 0) {
    const ch = clean[pos]!;
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) inStr = false;
    } else if (ch === '"' || ch === "'") { inStr = true; quote = ch; }
    else if (ch === "[") bracket += 1;
    else if (ch === "]") bracket -= 1;
    pos += 1;
  }
  if (bracket !== 0) return null;
  const listBody = clean.slice(listStart, pos - 1);
  const closeParen = clean.indexOf(")", pos);
  if (closeParen < 0) return null;
  const end = closeParen + 1;
  return { line: clean.slice(match.index, end), refs: splitRootRefs(listBody), start: match.index, end };
}

/** Reference names in the root surface. */
export function extractRootChildren(code: string): string[] {
  return findRootStatement(code)?.refs ?? [];
}

function tryMerge(currentCode: string, patchCode: string): string | null { try { return mergeStatements(currentCode, patchCode, "root"); } catch { return null; } }
function statementLoss(currentCount: number, mergedCount: number): number { return currentCount > 0 ? Math.max(0, (currentCount - mergedCount) / currentCount) : 0; }

function restoreRootChildren(currentRefs: string[], patchCode: string): { patch: string; droppedChildren: string[] } | null {
  const rootStmt = findRootStatement(patchCode);
  if (!rootStmt) return null;
  const droppedChildren = currentRefs.filter((ref) => !rootStmt.refs.includes(ref));
  if (droppedChildren.length === 0) return null;
  const extras = rootStmt.refs.filter((ref) => !currentRefs.includes(ref));
  const mergedRefs = [...currentRefs, ...extras];
  const rebuiltLine = `root = Surface([${mergedRefs.join(", ")}])`;
  const patch = ROOT_SURFACE_RE.test(patchCode)
    ? patchCode.replace(ROOT_SURFACE_RE, rebuiltLine)
    : `${patchCode.slice(0, rootStmt.start)}${rebuiltLine}${patchCode.slice(rootStmt.end)}`;
  return { patch, droppedChildren };
}

/** Minimal anti-effacement guard: restore dropped root children before mergeStatements drops them. */
export function guardDestructivePatch(input: GuardDestructivePatchInput): GuardDestructivePatchResult {
  const currentCode = sanitizeOpenUiOutput(input.currentCode);
  const patchCode = sanitizeOpenUiOutput(input.patchCode);
  const instruction = input.instruction ?? "";
  const explicitRemoval = EXPLICIT_REMOVAL_RE.test(instruction);
  const candidateMerged = input.mergedCode !== undefined ? sanitizeOpenUiOutput(input.mergedCode) : tryMerge(currentCode, patchCode) ?? patchCode;
  const currentStatementCount = countStatements(currentCode);
  const candidateCount = countStatements(candidateMerged);
  const lossRatio = statementLoss(currentStatementCount, candidateCount);
  const counts = { currentStatementCount, mergedStatementCount: candidateCount, lossRatio, explicitRemoval };
  const base = { patchCode, mergedCode: candidateMerged, droppedChildren: [] as string[], ...counts };
  const clean = { shouldRepair: false, message: null, errors: [] as string[] };
  if (currentStatementCount === 0) return { ...base, ...clean, destructive: false, repaired: false };

  const currentRefs = extractRootChildren(currentCode);
  const restored = explicitRemoval ? null : restoreRootChildren(currentRefs, patchCode);
  if (restored) {
    const fused = tryMerge(currentCode, restored.patch);
    const blocking = fused === null ? ["Invalid patch"] : validateOpenUiProgram(fused).errors.filter((e) => !e.startsWith("orphaned:"));
    if (fused !== null && blocking.length === 0) {
      return {
        ...base, ...clean, destructive: true, repaired: true,
        patchCode: restored.patch, mergedCode: fused, droppedChildren: restored.droppedChildren,
        mergedStatementCount: countStatements(fused),
      };
    }
    return {
      ...base, destructive: true, repaired: false, shouldRepair: true,
      message: DESTRUCTIVE_PATCH_MESSAGE, droppedChildren: restored.droppedChildren,
      errors: [...new Set([DESTRUCTIVE_PATCH_MESSAGE, ...blocking])],
    };
  }
  if (!explicitRemoval && lossRatio > STATEMENT_LOSS_LIMIT) {
    return {
      ...base, destructive: true, repaired: false, shouldRepair: true,
      message: DESTRUCTIVE_PATCH_MESSAGE, errors: [DESTRUCTIVE_PATCH_MESSAGE],
    };
  }
  return { ...base, ...clean, destructive: false, repaired: false };
}

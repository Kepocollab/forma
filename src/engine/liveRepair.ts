import { createParser } from "@openuidev/lang-core";
import { mergeStatements } from "@openuidev/react-lang";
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
  "NEVER drop existing children from `root` or `SectionGrid`. When refining an existing block (e.g. changing a cap, adding an option, trimming 30%), patch the existing variable names in place and keep every untouched panel, slider, KPI, chart, and list intact.",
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

/** Explicit repair message carried into the patch-mode repair prompt when a patch destroys existing sections. */
export const DESTRUCTIVE_PATCH_MESSAGE = "CRITICAL: Your patch dropped existing sections from root. Keep ALL existing root children intact and only update/add the requested blocks.";

const EXPLICIT_REMOVAL = /\b(remove|delete|drop|clear|strip|only keep)\b/i;
const CONTAINER_RE = /^\s*([A-Za-z_$][\w$]*)\s*=\s*(Surface|SectionGrid)\s*\(/;
const STATEMENT_LOSS_LIMIT = 0.4;

export interface GuardDestructivePatchInput {
  currentCode: string; patchCode: string; instruction?: string;
  /** Candidate merged program (from `mergeStatements`); computed internally when omitted. */
  mergedCode?: string;
}

export interface GuardDestructivePatchResult {
  /** Corrected patch when `repaired`, otherwise the original patch unchanged. */
  patchCode: string;
  /** Merged program for `patchCode` (fused program when `repaired`). */
  mergedCode: string;
  /** Candidate dropped root/SectionGrid children or lost >40% of statements vs `currentCode`. */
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

interface ArraySpan { start: number; end: number; inner: string }

interface ContainerInfo {
  varName: string;
  component: string;
  lineIndex: number;
  span: ArraySpan;
  children: string[];
}

function statementLines(code: string): string[] { return code.split("\n").filter((line) => line.trim().length > 0); }

/** Non-empty statement count (OpenUI programs here are statement-per-line). */
export function countStatements(code: string): number { return statementLines(sanitizeOpenUiOutput(code)).length; }

/** First `[...]` span at/after `from`, honouring nested brackets and quoted strings. */
function findArraySpan(line: string, from: number): ArraySpan | null {
  const start = line.indexOf("[", from);
  if (start < 0) return null;
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = start; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === undefined) break;
    if (quote !== null) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return { start, end: i + 1, inner: line.slice(start + 1, i) };
    }
  }
  return null;
}

/** Splits an array body on top-level commas only; nested brackets/parens/braces and quoted strings stay intact. */
function splitTopLevel(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  let start = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === undefined) break;
    if (quote !== null) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "[" || ch === "(" || ch === "{") depth += 1;
    else if (ch === "]" || ch === ")" || ch === "}") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(inner.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/** `Surface`/`SectionGrid` assignments with their child tokens (single-line statements). */
function findContainers(code: string): ContainerInfo[] {
  const containers: ContainerInfo[] = [];
  code.split("\n").forEach((line, lineIndex) => {
    const match = CONTAINER_RE.exec(line);
    const varName = match?.[1];
    const component = match?.[2];
    if (!match || !varName || !component) return;
    const span = findArraySpan(line, match[0].length);
    if (span) containers.push({ varName, component, lineIndex, span, children: splitTopLevel(span.inner) });
  });
  return containers;
}

function lastContainers(code: string): Map<string, ContainerInfo> {
  const byVar = new Map<string, ContainerInfo>();
  for (const container of findContainers(code)) byVar.set(container.varName, container);
  return byVar;
}

/** Child tokens of the (last) `root = Surface([...])` statement, else `null` when absent. */
function rootChildrenOrNull(code: string): string[] | null {
  const root = lastContainers(code).get("root");
  return root && root.component === "Surface" ? root.children : null;
}

/** Child tokens of the (last) `root = Surface([...])` statement; `[]` when there is none. */
export function extractRootChildren(code: string): string[] {
  return rootChildrenOrNull(sanitizeOpenUiOutput(code)) ?? [];
}

function tryMerge(currentCode: string, patchCode: string): string | null { try { return mergeStatements(currentCode, patchCode, "root"); } catch { return null; } }
function statementLoss(currentCount: number, mergedCount: number): number { return currentCount > 0 ? Math.max(0, (currentCount - mergedCount) / currentCount) : 0; }

/** Existing children in original order, then genuinely new patch children appended. */
function fuseChildren(existing: string[], incoming: string[]): string[] {
  const fused = [...new Set(existing)];
  for (const child of incoming) if (!fused.includes(child)) fused.push(child);
  return fused;
}

/**
 * Anti-effacement guard for Live Refine patches: detects a patch (or its merged
 * result) redefining `root = Surface([...])` (or a `SectionGrid`) while dropping
 * existing children, then fuses current children (original order) with the
 * patch's new children, re-merges against `currentCode` and revalidates with
 * the real parser. Explicit-removal instructions pass through; unrepairable
 * destructive or >40%-lossy candidates are flagged `shouldRepair` (CRITICAL).
 */
export function guardDestructivePatch(input: GuardDestructivePatchInput): GuardDestructivePatchResult {
  const currentCode = sanitizeOpenUiOutput(input.currentCode);
  const patchCode = sanitizeOpenUiOutput(input.patchCode);
  const explicitRemoval = EXPLICIT_REMOVAL.test(input.instruction ?? "");
  const candidateMerged = input.mergedCode !== undefined ? sanitizeOpenUiOutput(input.mergedCode) : tryMerge(currentCode, patchCode) ?? patchCode;
  const currentStatementCount = countStatements(currentCode);
  const candidateCount = countStatements(candidateMerged);
  const lossRatio = statementLoss(currentStatementCount, candidateCount);
  const counts = { currentStatementCount, mergedStatementCount: candidateCount, lossRatio, explicitRemoval };
  const currentContainers = lastContainers(currentCode);
  const patchContainers = lastContainers(patchCode);
  const mergedContainers = lastContainers(candidateMerged);
  const patchLines = patchCode.split("\n");
  const droppedChildren: string[] = [];
  let fusedAny = false;
  for (const [varName, current] of currentContainers) {
    const patch = patchContainers.get(varName);
    const merged = mergedContainers.get(varName);
    for (const child of current.children) {
      const droppedByPatch = patch !== undefined && !patch.children.includes(child);
      const droppedByMerged = merged !== undefined && !merged.children.includes(child);
      if ((droppedByPatch || droppedByMerged) && !droppedChildren.includes(child)) droppedChildren.push(child);
    }
    if (patch && current.children.some((child) => !patch.children.includes(child))) {
      const fused = fuseChildren(current.children, patch.children);
      const line = patchLines[patch.lineIndex] ?? "";
      patchLines[patch.lineIndex] = `${line.slice(0, patch.span.start)}[${fused.join(", ")}]${line.slice(patch.span.end)}`;
      fusedAny = true;
    }
  }
  const destructive = !explicitRemoval && currentStatementCount > 0 && (droppedChildren.length > 0 || lossRatio > STATEMENT_LOSS_LIMIT);
  if (!destructive) {
    return { patchCode, mergedCode: candidateMerged, destructive: false, repaired: false, shouldRepair: false, message: null, errors: [], droppedChildren, ...counts };
  }
  if (fusedAny) {
    const fusedPatch = patchLines.join("\n");
    const fusedMerged = tryMerge(currentCode, fusedPatch);
    if (fusedMerged !== null) {
      const validation = validateOpenUiProgram(fusedMerged);
      const onlyOrphaned = validation.errors.every((entry) => entry.startsWith("orphaned:"));
      const fusedCount = countStatements(fusedMerged);
      if (onlyOrphaned && statementLoss(currentStatementCount, fusedCount) <= STATEMENT_LOSS_LIMIT) {
        return { patchCode: fusedPatch, mergedCode: fusedMerged, destructive: true, repaired: true, shouldRepair: false, message: null, errors: [], droppedChildren, ...counts, mergedStatementCount: fusedCount };
      }
      return { patchCode, mergedCode: candidateMerged, destructive: true, repaired: false, shouldRepair: true, message: DESTRUCTIVE_PATCH_MESSAGE, errors: [...new Set([DESTRUCTIVE_PATCH_MESSAGE, ...validation.errors])], droppedChildren, ...counts };
    }
  }
  return { patchCode, mergedCode: candidateMerged, destructive: true, repaired: false, shouldRepair: true, message: DESTRUCTIVE_PATCH_MESSAGE, errors: [DESTRUCTIVE_PATCH_MESSAGE], droppedChildren, ...counts };
}

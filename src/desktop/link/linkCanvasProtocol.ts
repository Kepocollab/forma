/**
 * TRAIT Canvas inline OpenUI protocol for Link (`<<<CANVAS ... >>>`) + prompt addendum.
 * Keeps Link's existing block pins/marks/patches intact while letting Link stream live
 * animated TRAIT Canvas visual plates directly beside any linked window.
 */
import { normalizeOpenUiSyntax, validateOpenUiProgram } from "@/engine/liveRepair";
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";

const CANVAS_START_RE = /(?:^[ \t]*|\|)<<<CANVAS(?:[ \t]+[A-Za-z0-9_+-]+)?[ \t]*(?:\n|$)/m;
const CANVAS_END_RE = /^[ \t]*>>>[ \t]*$/m;
const NEXT_PATCH_RE = /^[ \t]*<<<PATCH\b/m;
const HAS_CANVAS_COMP_RE =
  /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*(?:TranslateCard|GlossCard|InkScene|ScatterPlot|StepFlow|AnnotatedExcerpt|AxisCompare|LiveFormula)\s*\(/m;
const BARE_ROOT_CANVAS_RE =
  /^([ \t]*)root\s*=\s*((?:TranslateCard|GlossCard|InkScene|ScatterPlot|StepFlow|AnnotatedExcerpt|AxisCompare|LiveFormula)\s*\()/m;

function wrapBareCanvasRoot(code: string): string {
  if (/^\s*root\s*=\s*Surface\s*\(/m.test(code)) return code;
  if (!BARE_ROOT_CANVAS_RE.test(code)) return code;
  const wrapped = code.replace(BARE_ROOT_CANVAS_RE, "$1canvas0 = $2");
  return `root = Surface([canvas0])\n${wrapped}`;
}

export interface SplitCanvasResult {
  readonly body: string;
  readonly rawCanvas: string;
  readonly closed: boolean;
}

/** Splits an optional `<<<CANVAS ... >>>` block out of a Link reply before MARK/VERDICT parsing. */
export function stripLinkCanvas(raw: string): SplitCanvasResult {
  const m = CANVAS_START_RE.exec(raw);
  if (!m) return { body: raw, rawCanvas: "", closed: false };
  const gluedPipe = m[0].startsWith("|");
  const body = raw.slice(0, gluedPipe ? m.index + 1 : m.index).trimEnd();
  const afterHeader = raw.slice(m.index + m[0].length).replace(/^\r?\n/, "");
  const end = CANVAS_END_RE.exec(afterHeader);
  const nextPatch = NEXT_PATCH_RE.exec(afterHeader);
  if (nextPatch && (!end || nextPatch.index < end.index)) {
    const rawCanvas = afterHeader.slice(0, nextPatch.index).trim();
    const tail = afterHeader.slice(nextPatch.index).trim();
    return { body: tail ? `${body}\n${tail}` : body, rawCanvas, closed: true };
  }
  if (!end) return { body, rawCanvas: afterHeader, closed: false };
  const rawCanvas = afterHeader.slice(0, end.index).trim();
  const tail = afterHeader.slice(end.index + end[0].length).trim();
  return {
    body: tail ? `${body}\n${tail}` : body,
    rawCanvas,
    closed: true,
  };
}

/** Validates and sanitizes an inline `<<<CANVAS` OpenUI Lang program (stream-safe & XSS-safe). */
export function parseLinkCanvas(rawCanvas: string, final: boolean): string | undefined {
  const lineEnded = /\n[ \t]*$/.test(rawCanvas);
  const normalized = wrapBareCanvasRoot(normalizeOpenUiSyntax(rawCanvas));
  if (!normalized || !/^\s*root\s*=\s*Surface\s*\(/m.test(normalized)) return undefined;
  const sanitized = sanitizeOpenUiLiterals(normalized).code;
  if (containsSecretLeak(sanitized)) return undefined;
  if (final) {
    return validateOpenUiProgram(sanitized).ok ? sanitized : undefined;
  }
  // While streaming, keep newline-terminated complete statements; drop partial unfinished tails.
  const lines = sanitized.split("\n");
  const tail = lines[lines.length - 1]?.trim() ?? "";
  if (lines.length > 1 && !(lineEnded && tail.endsWith(")"))) lines.pop();
  const partial = lines.join("\n").trim();
  if (!partial || !HAS_CANVAS_COMP_RE.test(partial)) return undefined;
  return partial;
}

const MAX_HISTORY_CANVAS_CHARS = 900;

/** Formats a validated Canvas program into a bounded (`<= 900` chars) `<<<CANVAS ... >>>` block for Link multi-turn history. */
export function formatLinkCanvasForHistory(canvasCode: string | undefined, maxChars = MAX_HISTORY_CANVAS_CHARS): string {
  const trimmed = canvasCode?.trim() ?? "";
  if (!trimmed) return "";
  const wrap = (body: string) => `<<<CANVAS\n${body}\n>>>`;
  const full = wrap(trimmed);
  if (full.length <= maxChars) return full;
  const overhead = "<<<CANVAS\n\n>>>".length + 1;
  const budget = Math.max(0, maxChars - overhead);
  if (budget === 0) return "";
  let acc = "";
  for (const line of trimmed.split("\n")) {
    const next = acc ? `${acc}\n${line}` : line;
    if (next.length > budget) break;
    acc = next;
  }
  const body = acc || trimmed.slice(0, budget).trimEnd();
  return wrap(`${body}…`);
}

/** Priority TRAIT Canvas visual rules appended to Link's `SYSTEM` prompt in `ask` mode. */
export function linkCanvasPromptRules(lang: "fr" | "en"): string {
  const langTag = lang === "fr" ? "French" : "English";
  return [
    "",
    "PRIORITY VISUAL TRAIT CANVAS (EVERYDAY POLYVALENT — NOT JUST SAAS):",
    "After your VERDICT and pinned MARK lines, whenever a live animated visual clarifies the linked window (translating a foreign passage, defining a word/concept, sketching a physical/scientific mechanism, plotting an AI benchmark/cost×quality table, diagramming an error/pipeline, X-raying contract clauses, comparing 2 options, or providing a live calculator), append ONE compact OpenUI Lang 1.0 block fenced EXACTLY like this:",
    "<<<CANVAS",
    "root = Surface([...])",
    "$state = ...",
    "...",
    ">>>",
    "Choose the proportional TRAIT Canvas primitive (ALWAYS line 1 `root = Surface([...])`, all visible text in " + langTag + ", straight double quotes, 0 markdown fences inside):",
    '- STRICT ARGS & SYMBOLS: never skip an optional positional arg before a later arg (pass `""` or `null`), every declared symbol MUST be referenced from `root` (never emit unused `lang = "fr"`), keep `StepFlow` <= 6 nodes, and use ASCII keys `[a-z_][a-z0-9_]*` in `LiveFormula`.',
    '- Foreign sentence or unit conversion -> `TranslateCard(translation, pair, nuance?)` (NO SurfaceHeader).',
    '- Lexical word -> `GlossCard(term, meta, definition, nuance?, "ink")`. Visual/physical concept or dimensions -> `Surface([scene, gloss])` with `$focus = ""` + `InkScene(w, h, ink, $focus, [InkPath(id, d, layer?, ink?, partId?)], [InkCallout(partId, label, detail, x, y, num?)])` (SVG `d` commands M/L/H/V/C/S/Q/T/A/Z only, ink in `"amber"|"prussian"|"terra"|"forest"|"verm"|"ink"`).',
    '- AI benchmarks / model specs / 2D trade-offs -> `$selected = ""` + `ScatterPlot(title, xLabel, yLabel, xBetter, yBetter, $selected, [ScatterPoint(id, label, x, y, size?, group?, note?)])` (`xBetter`/`yBetter`: `"low"|"high"`, NEVER BudgetSplit on $/1M tok!).',
    '- Terminal errors / bugs / pipelines / cycles -> `$active = ""` + `StepFlow(title, layout, $active, [FlowNode(id, label, kind, detail, metric?)], edges?)` (`layout`: `"horizontal"|"vertical"|"cycle"`, `kind`: `"start"|"step"|"ok"|"warn"|"error"|"fix"`, optional `edges` = `["id1->id2"]` strings only).',
    '- Legal/contract clauses / prose X-ray -> `$focus = ""` + `AnnotatedExcerpt(title, source, $focus, [TextSpan(id, text, tone?, tag?, note?)])` (`tone`: `"plain"|"key"|"warn"|"good"|"term"`).',
    '- 1×2 comparison -> `$focus = "50"` + `AxisCompare(title, leftLabel, rightLabel, $focus, [AxisRow(id, label, leftVal, rightVal, winner?, note?)], verdict?)` (`winner`: `"left"|"right"|"tie"`).',
    '- Interactive calculator -> `$values = ""` + `LiveFormula(title, expr, resultLabel, unit, [FormulaVar(key, label, value, min, max, step, unit?)], $values)` (safe arithmetic expr, 0 dead sliders).',
    "Every component automatically animates smoothly at 120 Hz. Omit <<<CANVAS ONLY for trivial yes/no or single-fact answers where pins alone suffice.",
  ].join("\n");
}

/**
 * The AI proposes changes as search/replace blocks (sturdier than unified diffs for
 * small models). Nothing is written until the person presses "Appliquer le patch".
 *
 * <<<PATCH src/content/lumen.md
 * <<<FIND
 * date: hier
 * <<<REPLACE
 * date: 2026-12-14
 * >>>
 */
import { isPrivateLinkPath } from "./windowPrivacy";

export interface PatchProposal { readonly path: string; readonly find: string; readonly replace: string }
export interface DiffLine { readonly kind: "ctx" | "del" | "add"; readonly text: string; readonly line: number }
export type PatchCheck =
  | { readonly ok: true; readonly next: string; readonly diff: readonly DiffLine[] }
  | { readonly ok: false; readonly reason: "missing_file" | "not_found" | "ambiguous" | "no_change" | "private" };

export const PATCH_MARK = "<<<PATCH";

const PATCH_START_RE = /^[ \t]*<<<PATCH[ \t]+(.+?)[ \t]*$/;
const PATCH_HEADER_RE = /^[ \t]*(?:```[A-Za-z0-9_+#.-]*\n)?<<<PATCH[ \t]+\S/m;
const FIND_RE = /^[ \t]*<<<FIND[ \t]*$/;
const REPLACE_RE = /^[ \t]*<<<REPLACE[ \t]*$/;
const END_RE = /^[ \t]*>>>[ \t]*$/;
const FENCE_RE = /```[A-Za-z0-9_+#.-]*\n?|```/g;

function cleanPatchPath(raw: string): string {
  let s = raw.trim();
  if ((s.startsWith("`") && s.endsWith("`")) || (s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^(?:\.\/|\/)+/, "");
  const parts: string[] = [];
  for (const seg of s.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === ".." && parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

/** The prose of a reply, without its patch blocks (and without a block still streaming in). */
export function proseOf(reply: string): string {
  const norm = reply.replace(/\r\n?/g, "\n");
  const hit = PATCH_HEADER_RE.exec(norm);
  const head = hit ? norm.slice(0, hit.index) : norm;
  return head.replace(FENCE_RE, "").trim();
}

/** Line-by-line parser: rejects unterminated patches, supports empty deletions, keeps MD fences verbatim. */
export function parsePatches(reply: string): PatchProposal[] {
  const out: PatchProposal[] = [];
  const lines = reply.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const start = PATCH_START_RE.exec(lines[i] ?? "");
    if (!start) continue;
    const path = cleanPatchPath(start[1] ?? "");
    if (!FIND_RE.test(lines[i + 1] ?? "")) continue;
    const findLines: string[] = [];
    let j = i + 2;
    while (j < lines.length && !REPLACE_RE.test(lines[j] ?? "")) {
      if (PATCH_START_RE.test(lines[j] ?? "")) break;
      findLines.push(lines[j] ?? "");
      j += 1;
    }
    if (j >= lines.length || !REPLACE_RE.test(lines[j] ?? "")) { i = j - 1; continue; }
    const replaceLines: string[] = [];
    let k = j + 1;
    while (k < lines.length && !END_RE.test(lines[k] ?? "")) {
      if (PATCH_START_RE.test(lines[k] ?? "")) break;
      replaceLines.push(lines[k] ?? "");
      k += 1;
    }
    if (k >= lines.length || !END_RE.test(lines[k] ?? "")) { i = k - 1; continue; }
    if (path) out.push({ path, find: findLines.join("\n"), replace: replaceLines.join("\n") });
    i = k;
  }
  return out;
}

const lineStartOf = (content: string, pos: number): number =>
  pos <= 0 ? 0 : content.lastIndexOf("\n", pos - 1) + 1;

const indentOf = (line: string): string => /^[ \t]*/.exec(line)?.[0] ?? "";

/** Where `find` sits in `content`: exact first, then ignoring trailing spaces and indentation. */
function locate(content: string, find: string): { start: number; end: number } | "not_found" | "ambiguous" {
  if (!find.trim()) return "not_found";
  const first = content.indexOf(find);
  if (first >= 0) return content.indexOf(find, first + 1) >= 0 ? "ambiguous" : { start: first, end: first + find.length };
  const lines = content.split("\n");
  const rawWant = find.endsWith("\n") ? find.slice(0, -1).split("\n") : find.split("\n");
  const want = rawWant.map((l) => l.trim());
  const hits: number[] = [];
  for (let i = 0; i + want.length <= lines.length; i += 1) {
    if (want.every((w, k) => (lines[i + k] ?? "").trim() === w)) hits.push(i);
  }
  if (hits.length !== 1) return hits.length ? "ambiguous" : "not_found";
  const at = hits[0] ?? 0;
  let start = 0;
  for (let i = 0; i < at; i += 1) start += (lines[i] ?? "").length + 1;
  let span = 0;
  for (let k = 0; k < want.length; k += 1) span += (lines[at + k] ?? "").length + (k > 0 ? 1 : 0);
  return { start, end: start + span };
}

function minIndentLen(lines: readonly string[]): number {
  let min = Infinity;
  for (const l of lines) if (l.length > 0) min = Math.min(min, indentOf(l).length);
  return Number.isFinite(min) ? min : 0;
}

/**
 * Re-indents the replacement to match the original spot when the model dropped (or partially
 * dropped) indentation, without polluting blank lines or breaking mid-line replacements.
 */
function keepIndent(content: string, start: number, original: string, replace: string): string {
  if (!replace) return "";
  const lead = content.slice(lineStartOf(content, start), start);
  const own = indentOf(original);
  const lines = replace.split("\n");
  const isFullLine = /^[ \t]*$/.test(lead);
  const indent = isFullLine ? lead + own : indentOf(lead);
  if (!indent) return replace;
  if (!isFullLine || lead !== "") {
    const tail = lines.slice(1);
    if (!tail.length || minIndentLen(tail) >= indent.length) return replace;
    return [lines[0] ?? "", ...tail.map((l) => (l.length > 0 && indentOf(l).length === 0 ? indent + l : l))].join("\n");
  }
  const origLines = original.split("\n");
  const targetLen = Math.max(indent.length, minIndentLen(origLines));
  const repMin = minIndentLen(lines);
  if (repMin === 0) {
    return lines.map((l) => (l.length > 0 ? indent + l : l)).join("\n");
  }
  if (repMin < targetLen) {
    const pad = indent.slice(0, targetLen - repMin);
    return lines.map((l) => (l.length > 0 ? pad + l : l)).join("\n");
  }
  if (lines.length > 1 && lines.slice(1).some((l) => l.length > 0 && indentOf(l).length === 0)) {
    return lines.map((l, i) => (i > 0 && l.length > 0 && indentOf(l).length === 0 ? indent + l : l)).join("\n");
  }
  return replace;
}

export function checkPatch(p: PatchProposal, content: string | null, privatePaths: readonly string[] = []): PatchCheck {
  const cleaned = cleanPatchPath(p.path);
  if (isPrivateLinkPath(p.path, privatePaths) || isPrivateLinkPath(cleaned, privatePaths)) {
    return { ok: false, reason: "private" };
  }
  if (content === null) return { ok: false, reason: "missing_file" };
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const norm = eol === "\n" ? content : content.replace(/\r\n/g, "\n");
  const normFind = p.find.replace(/\r\n?/g, "\n");
  const normReplace = p.replace.replace(/\r\n?/g, "\n");
  const spot = locate(norm, normFind);
  if (spot === "not_found" || spot === "ambiguous") return { ok: false, reason: spot };
  const original = norm.slice(spot.start, spot.end);
  const replaced = keepIndent(norm, spot.start, original, normReplace);
  const normNext = norm.slice(0, spot.start) + replaced + norm.slice(spot.end);
  if (normNext === norm) return { ok: false, reason: "no_change" };
  const next = eol === "\n" ? normNext : normNext.replace(/\n/g, "\r\n");
  return { ok: true, next, diff: diffAround(norm, normNext, spot.start, spot.end) };
}

/** Changed lines only (trimmed of identical prefix/suffix), with one context line on each side. */
function diffAround(content: string, next: string, start: number, end: number): DiffLine[] {
  const lineStart = lineStartOf(content, start);
  const nl = content.indexOf("\n", end);
  const lineEnd = nl < 0 ? content.length : nl;
  const oldBlock = content.slice(lineStart, lineEnd).split("\n");
  const newBlock = next.slice(lineStart, lineEnd + (next.length - content.length)).split("\n");
  let pre = 0;
  while (pre < oldBlock.length && pre < newBlock.length && oldBlock[pre] === newBlock[pre]) pre += 1;
  let suf = 0;
  while (suf < oldBlock.length - pre && suf < newBlock.length - pre && oldBlock[oldBlock.length - 1 - suf] === newBlock[newBlock.length - 1 - suf]) {
    suf += 1;
  }
  const lines = content.split("\n");
  const baseFrom = (lineStart === 0 ? 0 : content.slice(0, lineStart).split("\n").length - 1) + pre;
  const delLines = oldBlock.slice(pre, oldBlock.length - suf);
  const addLines = newBlock.slice(pre, newBlock.length - suf);
  const out: DiffLine[] = [];
  if (baseFrom > 0) out.push({ kind: "ctx", text: lines[baseFrom - 1] ?? "", line: baseFrom });
  delLines.forEach((text, i) => out.push({ kind: "del", text, line: baseFrom + 1 + i }));
  addLines.forEach((text, i) => out.push({ kind: "add", text, line: baseFrom + 1 + i }));
  const after = baseFrom + delLines.length;
  if (after < lines.length && (lines[after] ?? "").trim()) {
    out.push({ kind: "ctx", text: lines[after] ?? "", line: after + 1 });
  }
  return out;
}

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

export interface PatchProposal { readonly path: string; readonly find: string; readonly replace: string }
export interface DiffLine { readonly kind: "ctx" | "del" | "add"; readonly text: string; readonly line: number }
export type PatchCheck =
  | { readonly ok: true; readonly next: string; readonly diff: readonly DiffLine[] }
  | { readonly ok: false; readonly reason: "missing_file" | "not_found" | "ambiguous" | "no_change" | "private" };

export const PATCH_MARK = "<<<PATCH";
const BLOCK = /<<<PATCH[ \t]+([^\n]+)\n<<<FIND\n([\s\S]*?)\n<<<REPLACE\n([\s\S]*?)(?:\n>>>|$)/g;

/** The prose of a reply, without its patch blocks (and without a block still streaming in). */
export function proseOf(reply: string): string {
  const at = reply.indexOf(PATCH_MARK);
  return (at < 0 ? reply : reply.slice(0, at)).replace(/```[a-z]*\n?|```/g, "").trim();
}

export function parsePatches(reply: string): PatchProposal[] {
  const out: PatchProposal[] = [];
  const text = reply.replace(/\r\n/g, "\n").replace(/```[a-z]*\n?|```/g, "");
  for (const m of text.matchAll(BLOCK)) {
    const path = (m[1] ?? "").trim().replace(/^\.?\//, "");
    if (path) out.push({ path, find: m[2] ?? "", replace: (m[3] ?? "").replace(/\n>>>\s*$/, "") });
  }
  return out;
}

/** Where `find` sits in `content`: exact first, then ignoring trailing spaces and indentation. */
function locate(content: string, find: string): { start: number; end: number } | "not_found" | "ambiguous" {
  if (!find.trim()) return "not_found";
  const first = content.indexOf(find);
  if (first >= 0) return content.indexOf(find, first + 1) >= 0 ? "ambiguous" : { start: first, end: first + find.length };
  const lines = content.split("\n"), want = find.split("\n").map((l) => l.trim());
  const hits: number[] = [];
  for (let i = 0; i + want.length <= lines.length; i++) {
    if (want.every((w, k) => (lines[i + k] ?? "").trim() === w)) hits.push(i);
  }
  if (hits.length !== 1) return hits.length ? "ambiguous" : "not_found";
  const at = hits[0] ?? 0;
  const start = lines.slice(0, at).join("\n").length + (at > 0 ? 1 : 0);
  const end = start + lines.slice(at, at + want.length).join("\n").length;
  return { start, end };
}

/**
 * Re-indents the replacement like the spot it replaces when the model dropped the
 * indentation (a frequent slip): every following line gets the line's own indent back.
 */
function keepIndent(content: string, start: number, original: string, replace: string): string {
  const lead = content.slice(content.lastIndexOf("\n", start - 1) + 1, start);
  const own = /^[ \t]*/.exec(original)?.[0] ?? "";
  const indent = /^[ \t]*$/.test(lead) ? lead + own : own;
  if (!indent || /^[ \t]/.test(replace)) return replace;
  const body = replace.split("\n").map((l, i) => (i === 0 || !l ? l : indent + l)).join("\n");
  return lead === "" ? own + body : body;
}

export function checkPatch(p: PatchProposal, content: string | null, privatePaths: readonly string[] = []): PatchCheck {
  if (privatePaths.includes(p.path)) return { ok: false, reason: "private" };
  if (content === null) return { ok: false, reason: "missing_file" };
  const spot = locate(content, p.find);
  if (spot === "not_found" || spot === "ambiguous") return { ok: false, reason: spot };
  const original = content.slice(spot.start, spot.end);
  const replace = keepIndent(content, spot.start, original, p.replace);
  const next = content.slice(0, spot.start) + replace + content.slice(spot.end);
  if (next === content) return { ok: false, reason: "no_change" };
  return { ok: true, next, diff: diffAround(content, next, spot.start, spot.end) };
}

/** The whole removed and added lines, with one line of context on each side. */
function diffAround(content: string, next: string, start: number, end: number): DiffLine[] {
  const lineStart = content.lastIndexOf("\n", start - 1) + 1;
  const nl = content.indexOf("\n", end);
  const lineEnd = nl < 0 ? content.length : nl;
  const oldBlock = content.slice(lineStart, lineEnd).split("\n");
  const newBlock = next.slice(lineStart, lineEnd + (next.length - content.length)).split("\n");
  const lines = content.split("\n"), from = content.slice(0, lineStart).split("\n").length - 1;
  const out: DiffLine[] = [];
  if (from > 0) out.push({ kind: "ctx", text: lines[from - 1] ?? "", line: from });
  oldBlock.forEach((text, i) => out.push({ kind: "del", text, line: from + 1 + i }));
  newBlock.forEach((text, i) => out.push({ kind: "add", text, line: from + 1 + i }));
  const after = from + oldBlock.length;
  if (after < lines.length && (lines[after] ?? "").trim()) out.push({ kind: "ctx", text: lines[after] ?? "", line: after + 1 });
  return out;
}

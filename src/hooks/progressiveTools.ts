import { walkAST } from "@openuidev/lang-core";
import { readRefineProgram } from "@/engine/refineLists";
import { parseFormaProgram } from "@/engine/openuiParser";

const CONTAINERS = new Set(["SectionGrid", "ControlPanel", "MetricStrip", "ActionStrip", "ChecklistBoard", "TimelineBoard"]);
let cachedCode = "";
let cachedResult = "";

function collectReady(
  name: string,
  statements: ReturnType<typeof readRefineProgram>,
  used: Set<string>,
  visiting: Set<string>,
): boolean {
  if (used.has(name)) return true;
  if (name === "root" || visiting.has(name) || !statements.has(name)) return false;
  visiting.add(name);
  const entry = statements.get(name)!;
  let missing = false;
  const refs: string[] = [];
  walkAST(entry.node, (node) => {
    if (node.k === "Ref") refs.push(node.n);
    if (node.k === "StateRef") refs.push(node.n.startsWith("$") ? node.n : "$" + node.n);
  });
  for (const ref of refs) {
    if (!collectReady(ref, statements, used, visiting)) missing = true;
  }
  visiting.delete(name);
  if (missing) return false;
  used.add(name);
  return true;
}

function partialContainerLine(
  id: string,
  statements: ReturnType<typeof readRefineProgram>,
  used: Set<string>,
): string | null {
  const entry = statements.get(id);
  if (!entry || entry.node.k !== "Comp" || entry.node.fn || !CONTAINERS.has(entry.node.name)) return null;
  const listIdx = entry.node.name === "SectionGrid" || entry.node.name === "ControlPanel" || entry.node.name === "ChecklistBoard" ? 1
    : entry.node.name === "TimelineBoard" ? 2 : 0;
  const childIds = entry.lists.get(listIdx);
  if (!childIds?.length) return null;
  const readyChildren: string[] = [];
  for (const childId of childIds) {
    const branch = new Set(used);
    if (collectReady(childId, statements, branch, new Set())) {
      readyChildren.push(childId);
      branch.forEach((n) => used.add(n));
    }
  }
  if (readyChildren.length === 0) return null;
  const args = entry.node.args.map((arg, idx) => idx === listIdx ? `[${readyChildren.join(", ")}]` : arg.k === "Str" ? JSON.stringify(arg.v) : arg.k === "Num" ? String(arg.v) : arg.k === "Bool" ? String(arg.v) : arg.k === "Null" ? "null" : arg.k === "StateRef" ? (arg.n.startsWith("$") ? arg.n : "$" + arg.n) : arg.k === "Ref" ? arg.n : null);
  if (args.some((a) => a === null)) return null;
  return `${id} = ${entry.node.name}(${args.join(", ")})`;
}

/**
 * Render the growing valid prefix of `root` as statements stream in,
 * verifying only the longest candidate prefix in one parse pass (O(1) parses/chunk).
 */
export function progressiveSurface(code: string): string {
  if (code.length > 56_000) return "";
  if (code === cachedCode) return cachedResult;
  try {
    const statements = readRefineProgram(code);
    const ids = statements.get("root")?.lists.get(0);
    if (!ids?.length || ids.length > 24) return "";
    const visible: string[] = [];
    const overrides = new Map<string, string>();
    const dependencies = new Set<string>();
    const drafts: string[] = [];
    for (const id of ids) {
      if (!statements.has(id)) break;
      const used = new Set(dependencies);
      if (!collectReady(id, statements, used, new Set())) {
        const partialLine = partialContainerLine(id, statements, used);
        if (!partialLine) break;
        overrides.set(id, partialLine);
      }
      visible.push(id);
      used.forEach((name) => dependencies.add(name));
      const bodyLines = [...statements]
        .filter(([name]) => dependencies.has(name) || overrides.has(name))
        .map(([name, entry]) => overrides.get(name) ?? entry.source);
      drafts.push(`root = Surface([${visible.join(", ")}])\n${bodyLines.join("\n")}`);
      if (overrides.has(id)) break;
    }
    let result = "";
    for (let i = drafts.length - 1; i >= 0; i--) {
      const candidate = drafts[i]!;
      const parsed = parseFormaProgram(candidate);
      if (parsed.root?.typeName === "Surface" && !parsed.meta.incomplete && !parsed.meta.errors.length && !parsed.meta.unresolved.length) {
        result = candidate;
        break;
      }
    }
    cachedCode = code;
    cachedResult = result;
    return result;
  } catch { return ""; }
}

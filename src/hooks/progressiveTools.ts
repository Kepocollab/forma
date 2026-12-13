import { walkAST } from "@openuidev/lang-core";
import { readRefineProgram } from "@/engine/refineLists";
import { parseFormaProgram } from "@/engine/openuiParser";

/** Render only the contiguous, independent prefix of the root. Stable child IDs
 * leave focus and edited state alone when later blocks arrive. */
export function progressiveSurface(code: string): string {
  if (code.length > 56_000) return "";
  try {
    const statements = readRefineProgram(code);
    const ids = statements.get("root")?.lists.get(0);
    if (!ids?.length || ids.length > 24) return "";
    const visible: string[] = [];
    let last = "";
    const dependencies = new Set<string>();
    for (const id of ids) {
      if (!statements.has(id)) break;
      const used = new Set(dependencies);
      const collect = (name: string): void => {
        if (used.has(name) || name === "root" || !statements.has(name)) return;
        used.add(name);
        walkAST(statements.get(name)!.node, node => {
          if (node.k === "Ref") collect(node.n);
          if (node.k === "StateRef") collect(node.n.startsWith("$") ? node.n : "$" + node.n);
        });
      };
      collect(id);
      const draft = "root = Surface([" + [...visible,id].join(", ") + "])\n" +
        [...statements].filter(([name]) => used.has(name)).map(([,entry]) => entry.source).join("\n");
      const parsed = parseFormaProgram(draft);
      if (parsed.root?.typeName !== "Surface" || parsed.meta.incomplete || parsed.meta.errors.length || parsed.meta.unresolved.length) break;
      visible.push(id);
      used.forEach(name => dependencies.add(name));
      last = draft;
    }
    return last;
  } catch { return ""; }
}

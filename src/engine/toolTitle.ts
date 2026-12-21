import { parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";

const UNSAFE_TITLE_CHAR = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const FIRST_ARG_TITLED = new Set([
  "SpatialBoard", "DataTable", "ProjectPlan", "ReviewDeck",
  "BudgetSplit", "WeightedMatrix", "DayMeasure", "EnvelopeBoard",
  "MarkupBoard", "TimelineBoard", "ComparisonBoard", "ChecklistBoard", "ProjectionChart",
  "GlossCard", "ScatterPlot", "StepFlow", "AnnotatedExcerpt", "AxisCompare", "LiveFormula",
]);
const CONTAINER_NAMES = new Set(["ControlPanel", "SectionGrid", "Disclosure"]);

function cleanLiteralTitle(value: unknown): string | null {
  if (typeof value !== "string" || UNSAFE_TITLE_CHAR.test(value)) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function assignmentTitle(rawJson: string): string | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return cleanLiteralTitle((parsed as Record<string, unknown>).title);
  } catch {
    return null;
  }
}

function componentTitle(node: ASTNode): string | null {
  if (node.k !== "Comp" || node.fn) return null;
  if (node.name === "SurfaceHeader" || FIRST_ARG_TITLED.has(node.name)) {
    const first = node.args[0];
    return first?.k === "Str" ? cleanLiteralTitle(first.v) : null;
  }
  if (node.name === "StoryBoard" || node.name === "TranslateCard") {
    const second = node.args[1];
    return second?.k === "Str" ? cleanLiteralTitle(second.v) : null;
  }
  if (node.name === "InkScene") {
    const seventh = node.args[6];
    return seventh?.k === "Str" ? cleanLiteralTitle(seventh.v) : null;
  }
  if (node.name === "AssignmentBoard") {
    const first = node.args[0];
    return first?.k === "Str" ? assignmentTitle(first.v) : null;
  }
  return null;
}

function resolveUnique(
  node: ASTNode,
  nodes: ReadonlyMap<string, ASTNode>,
  counts: ReadonlyMap<string, number>,
): ASTNode | null {
  if (node.k !== "Ref") return node;
  if (counts.get(node.n) !== 1) return null;
  return nodes.get(node.n) ?? null;
}

function findMountedHeader(
  rootChildren: readonly ASTNode[],
  nodes: ReadonlyMap<string, ASTNode>,
  counts: ReadonlyMap<string, number>,
): string | null {
  const seen = new Set<string>();
  const queue: ASTNode[] = [...rootChildren];
  while (queue.length > 0) {
    const item = queue.shift()!;
    if (item.k === "Ref") {
      if (seen.has(item.n) || counts.get(item.n) !== 1) continue;
      seen.add(item.n);
      const target = nodes.get(item.n);
      if (target) queue.push(target);
      continue;
    }
    if (item.k === "Arr") {
      queue.push(...item.els);
      continue;
    }
    if (item.k === "Comp" && !item.fn) {
      if (item.name === "SurfaceHeader") {
        const title = componentTitle(item);
        if (title) return title;
      } else {
        queue.push(...item.args);
      }
    }
  }
  return null;
}

function findSingleMountedInstrumentTitle(
  rootChildren: readonly ASTNode[],
  nodes: ReadonlyMap<string, ASTNode>,
  counts: ReadonlyMap<string, number>,
): string | null {
  const seen = new Set<string>();
  const queue: ASTNode[] = [...rootChildren];
  const found: string[] = [];
  let sceneCaption: string | null = null;
  while (queue.length > 0) {
    const item = queue.shift()!;
    if (item.k === "Ref") {
      if (seen.has(item.n) || counts.get(item.n) !== 1) continue;
      seen.add(item.n);
      const target = nodes.get(item.n);
      if (target) queue.push(target);
      continue;
    }
    if (item.k === "Arr") {
      queue.push(...item.els);
      continue;
    }
    if (item.k === "Comp" && !item.fn) {
      const title = componentTitle(item);
      if (title) {
        if (item.name === "InkScene") {
          sceneCaption ??= title;
        } else if (!found.some((t) => t.toLowerCase() === title.toLowerCase())) {
          found.push(title);
          if (found.length > 1) return null;
        }
      } else if (CONTAINER_NAMES.has(item.name)) {
        queue.push(...item.args);
      }
    }
  }
  return found.length === 1 ? found[0]! : found.length === 0 ? sceneCaption : null;
}

/**
 * Extracts a verified literal title from the visible OpenUI surface:
 * 1. A mounted `SurfaceHeader` reachable from `root = Surface([...])`.
 * 2. Otherwise, when `root = Surface([...])` mounts one unambiguous titled
 *    instrument (`ReviewDeck`, `SpatialBoard`, `ProjectPlan`, `BudgetSplit`,
 *    `WeightedMatrix`, `DataTable`, `AssignmentBoard`, `StoryBoard`, etc.),
 *    its literal title.
 * 3. If no `root` statement exists yet (streaming fragment), a standalone
 *    `SurfaceHeader` or single unique titled instrument statement.
 */
export function extractVisibleToolTitle(code: string): string | null {
  if (code.trim().length === 0) return null;
  let statements;
  try {
    statements = split(tokenize(code));
  } catch {
    return null;
  }
  const counts = new Map<string, number>();
  const nodes = new Map<string, ASTNode>();
  for (const stmt of statements) {
    if (stmt.id.startsWith("$")) continue;
    counts.set(stmt.id, (counts.get(stmt.id) ?? 0) + 1);
    try {
      nodes.set(stmt.id, parseExpression(stmt.tokens));
    } catch {
      nodes.delete(stmt.id);
    }
  }

  const rootCount = counts.get("root") ?? 0;
  if (rootCount > 0) {
    if (rootCount !== 1) return null;
    const rootNode = nodes.get("root");
    if (!rootNode || rootNode.k !== "Comp" || rootNode.fn) return null;
    if (rootNode.name === "SurfaceHeader") return componentTitle(rootNode);
    if (rootNode.name !== "Surface") return null;
    const childrenArg = rootNode.args[0];
    if (!childrenArg || childrenArg.k !== "Arr" || childrenArg.els.length === 0) return null;
    const headerTitle = findMountedHeader(childrenArg.els, nodes, counts);
    if (headerTitle) return headerTitle;
    if (childrenArg.els.length === 1) {
      const only = resolveUnique(childrenArg.els[0]!, nodes, counts);
      if (only) {
        const direct = componentTitle(only);
        if (direct) return direct;
      }
    }
    return findSingleMountedInstrumentTitle(childrenArg.els, nodes, counts);
  }

  const fallbackTitles: string[] = [];
  let fallbackSceneCaption: string | null = null;
  for (const [id, node] of nodes) {
    if (counts.get(id) !== 1) continue;
    if (node.k === "Comp" && !node.fn) {
      const title = componentTitle(node);
      if (!title) continue;
      if (node.name === "SurfaceHeader") return title;
      if (node.name === "InkScene") fallbackSceneCaption ??= title;
      else if (!fallbackTitles.some((t) => t.toLowerCase() === title.toLowerCase())) fallbackTitles.push(title);
    }
  }
  return fallbackTitles.length === 1 ? fallbackTitles[0]! : fallbackTitles.length === 0 ? fallbackSceneCaption : null;
}

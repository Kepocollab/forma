import { parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";

// Only structural arrays belong here. In particular, SelectControl options,
// DataTable column names and the numbers in a chart are data, not children.
const CHILD_LISTS: Record<string, number[]> = {
  Surface: [0], SectionGrid: [1], ControlPanel: [1], MetricStrip: [0],
  TimelineBoard: [2], ChecklistBoard: [1], ComparisonBoard: [2], WeightedMatrix: [2, 3],
  DataTable: [2], BudgetSplit: [3],
};

interface Statement {
  source: string;
  node: ASTNode;
  lists: Map<number, string[]>;
}
type Program = Map<string, Statement>;

function childIndexes(name: string): number[] {
  return Object.hasOwn(CHILD_LISTS, name) ? CHILD_LISTS[name] ?? [] : [];
}

/** Use exactly the statement boundaries, identifiers and last-write rule of mergeStatements. */
export function readRefineProgram(code: string): Program {
  const result: Program = new Map();
  for (const statement of split(tokenize(code))) {
    const node = parseExpression(statement.tokens);
    const lists = new Map<number, string[]>();
    if (node.k === "Comp") {
      for (const index of childIndexes(node.name)) {
        const list = node.args[index];
        if (list?.k === "Arr" && list.els.every(item => item.k === "Ref")) {
          lists.set(index, list.els.map(item => item.n));
        }
      }
    }
    result.set(statement.id, { node, lists, source: code.slice(statement.start, statement.end).trimEnd() });
  }
  return result;
}

function childCounts(program: Program): Map<string, number> {
  const children = new Map<string, number>();
  for (const { lists } of program.values()) {
    for (const ids of lists.values()) for (const id of ids) children.set(id, (children.get(id) ?? 0) + 1);
  }
  return children;
}

/** Replace an exact array of names, never a bracketed phrase inside a title. */
function appendToList(source: string, previous: string[], extra: string[]): string {
  if (extra.length === 0) return source;
  const pattern = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[([\w,\s]*)\]/g;
  return source.replace(pattern, (match: string, body: string | undefined) => {
    if (body === undefined || body.split(/[\s,]+/).filter(Boolean).join(",") !== previous.join(",")) return match;
    return `[${[...previous, ...extra].join(", ")}]`;
  });
}

/** A partial reply often hoists a board, or wraps its rows in a new board under root. */
function isDuplicate(id: string, patch: Program, owned: Map<string, number>, hasHeader: boolean): boolean {
  if (owned.has(id)) return true;
  const statement = patch.get(id);
  if (!statement) return false;
  if (statement.node.k === "Comp" && statement.node.name === "SurfaceHeader") return hasHeader;
  const children = [...statement.lists.values()].flat();
  return children.length > 0 && children.every(child => owned.has(child));
}

/**
 * When an existing owner loses rows, keep its original title (the storage key
 * for custom rows), filter and child order. The changed leaf statements still
 * merge by name. A genuinely new row can be appended even in a partial reply.
 */
export function restoreChildLists(current: Program, patchCode: string) {
  const patch = readRefineProgram(patchCode);
  const owned = childCounts(current);
  const hasHeader = [...current.values()].some(({ node }) => node.k === "Comp" && node.name === "SurfaceHeader");
  const dropped = new Set<string>();
  let changed = false;
  for (const [id, before] of current) {
    const after = patch.get(id);
    if (!after || after.node.k !== "Comp" || before.node.k !== "Comp" || before.node.name !== after.node.name) continue;
    let restore = false;
    let source = before.source;
    for (const [index, existing] of before.lists) {
      const proposed = after.lists.get(index);
      if (!proposed) continue;
      for (const name of existing) {
        if (proposed.includes(name)) continue;
        dropped.add(name);
        restore = true;
      }
      const additions = new Set<string>();
      for (const name of proposed) {
        if (existing.includes(name)) continue;
        if (isDuplicate(name, patch, owned, hasHeader)) restore = true;
        else additions.add(name);
      }
      if (new Set(proposed).size !== proposed.length) restore = true;
      source = appendToList(source, existing, [...additions]);
    }
    if (restore) {
      after.source = source;
      changed = true;
    }
  }
  return {
    droppedChildren: [...dropped],
    patch: changed ? [...patch.values()].map(({ source }) => source).join("\n") : null,
  };
}

const BINDING: Record<string, number> = { TimelineItem: 4, CheckItem: 2, SliderControl: 2 };

/** A schema-valid program can still drop a list or orphan the user's checked state. */
export function structuralErrors(current: Program, code: string): string[] {
  const next = readRefineProgram(code);
  const errors: string[] = [];
  const originalCounts = childCounts(current);
  for (const [id, count] of childCounts(next)) {
    if (count > (originalCounts.get(id) ?? 1)) errors.push(`Do not attach ${id} to a second container.`);
  }
  for (const [id, before] of current) {
    if (before.node.k !== "Comp") continue;
    const binding = Object.hasOwn(BINDING, before.node.name) ? BINDING[before.node.name] : undefined;
    const indexes = childIndexes(before.node.name);
    if (indexes.length === 0 && binding === undefined) continue;
    const after = next.get(id);
    if (!after || after.node.k !== "Comp" || after.node.name !== before.node.name) {
      errors.push(`Keep ${id} as ${before.node.name}.`);
      continue;
    }
    for (const index of indexes) {
      const oldList = before.node.args[index];
      const newList = after.node.args[index];
      if (oldList?.k !== "Arr") continue;
      const shorter = newList?.k !== "Arr" || newList.els.length < oldList.els.length;
      const lost = before.lists.get(index)?.some(child => !after.lists.get(index)?.includes(child));
      if (shorter || lost) errors.push(`Keep every child of ${id}.`);
    }
    if (binding === undefined) continue;
    const key = before.node.args[0];
    const newKey = after.node.args[0];
    const state = before.node.args[binding];
    const newState = after.node.args[binding];
    if ((key?.k === "Str" && (newKey?.k !== "Str" || key.v !== newKey.v))
      || (state?.k === "StateRef" && (newState?.k !== "StateRef" || state.n !== newState.n))) {
      errors.push(`Keep the original id and $binding for ${id}.`);
    }
  }
  return errors;
}

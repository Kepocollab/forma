import { walkAST, type ASTNode } from "@openuidev/lang-core";
import { assignmentSpec, knownInstrumentItems, stateField, type AllowedItemRemoval } from "./instrumentContract";
import type { readRefineProgram } from "./refineLists";
import { boardKey, chooseBoardField, programBoardIndex, provenLegacy, unwrapBoardField } from "./instrumentOwnership";

type Program = ReturnType<typeof readRefineProgram>;
type RemovalScope = {
  requested: boolean;
  removed: ReadonlySet<string>;
  keep?: Retention;
  item?: { owner: string; removal: AllowedItemRemoval };
};

const normal = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();

const aliases = new Map([
  ["SurfaceHeader", ["heading", "header", "title", "titre", "en tete"]],
  ["ChecklistBoard", ["checklist", "liste de controle", "liste a cocher"]],
  ["AssignmentBoard", ["assignment board", "seating plan", "plan de table", "repartition"]],
  ["PlaceBoard", ["map", "carte"]],
  ["ReviewDeck", ["review deck", "flashcards", "cartes de revision"]],
  ["MarkupBoard", ["annotations", "photo notes"]],
  ["DayMeasure", ["day measure", "duration", "duree"]],
  ["EnvelopeBoard", ["envelopes", "enveloppes", "budget"]],
  ["SpatialBoard", ["layout", "plan", "spatial board"]],
]);

function reachable(program: Program, skip: ReadonlySet<string> = new Set()): Set<string> {
  const seen = new Set<string>();
  const visit = (id: string) => {
    const statement = program.get(id);
    if (!statement || skip.has(id) || seen.has(id)) return;
    seen.add(id);
    walkAST(statement.node, node => {
      if (node.k === "Ref") visit(node.n);
      else if (node.k === "StateRef") visit(stateField(node));
    });
  };
  visit("root");
  return seen;
}


type Retention = { owner: string; index: number; before: string[]; after: string[] };

const removeArticle = (value: string) => value.replace(/^(?:the |le |la |les |l['’]\s*)/, "").replace(/^["«“](.+)["»”]$/, "$1");
const tokens = (value: string) => (normal(value).match(/[\p{L}\d]+/gu) ?? []).map(word =>
  word.length >= 4 ? word.replace(/s$/u, "") : word).join(" ");

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

function savedList(index: ReturnType<typeof programBoardIndex>, id: string, timeline: boolean, state: Record<string, unknown>) {
  const key = boardKey(timeline ? "TimelineBoard" : "ChecklistBoard", id);
  const old = index.byKey.get(key)?.legacy;
  const legacy = old && provenLegacy(index, old)?.key === key ? old : undefined;
  const [, raw] = chooseBoardField({ key, legacy }, field => state[field]);
  const saved = record(unwrapBoardField(raw));
  const custom = Array.isArray(saved.customItems) ? saved.customItems.flatMap(item => {
    const source = record(item), label = source[timeline ? "title" : "label"];
    return typeof source.id === "string" && typeof label === "string" ? [label] : [];
  }) : [];
  return { custom, renamed: record(saved.renamed) };
}

function rowLabel(node: ASTNode | undefined, index: number, renamed: Record<string, unknown>) {
  if (node?.k !== "Comp" || node.name !== (index === 2 ? "TimelineItem" : "CheckItem")) return "";
  const label = node.args[index], id = node.args[0];
  const override = id?.k === "Str" && Object.hasOwn(renamed, id.v) ? renamed[id.v] : undefined;
  return typeof override === "string" && override ? override : label?.k === "Str" ? label.v : "";
}

type VisibleList = Retention & { requiresManualRemoval: boolean };

function retentionScope(program: Program, target: string, liveState: Record<string, unknown>): RemovalScope {
  const none: RemovalScope = { requested: true, removed: new Set() };
  const requested = tokens(removeArticle(target));
  if (!requested) return none;
  const multiword = requested.includes(" ");
  const match = (label: string) => {
    const actual = tokens(label);
    return actual === requested || multiword && (" " + actual + " ").includes(" " + requested + " ");
  };
  const onScreen = reachable(program);
  const candidates: VisibleList[] = [];
  const ownership = programBoardIndex(program);
  for (const owner of onScreen) {
    const board = program.get(owner);
    if (board?.node.k !== "Comp") continue;
    const index = board.node.name === "TimelineBoard" ? 2 : board.node.name === "ChecklistBoard" ? 1 : -1;
    if (index < 0) continue;
    const children = board.lists.get(index) ?? [];
    const local = savedList(ownership, owner, index === 2, liveState);
    const selected = children.filter(id => match(rowLabel(program.get(id)?.node, index, local.renamed)));
    const manualMatch = local.custom.some(match);
    if (selected.length || manualMatch) candidates.push({
      owner, index, before: children, after: selected,
      requiresManualRemoval: local.custom.some(label => !match(label)),
    });
  }
  if (candidates.length !== 1) return none;
  const kept = candidates[0]!;
  if (kept.requiresManualRemoval || !kept.after.length) return none;
  const dropped = new Set(kept.before.filter(id => !kept.after.includes(id)));
  if (!dropped.size) return none;
  // A reference displayed in a second board cannot be deleted globally.
  for (const id of onScreen) {
    const node = program.get(id)?.node;
    if (id === kept.owner || dropped.has(id) || !node) continue;
    let shared = false;
    walkAST(node, part => { if (part.k === "Ref" && dropped.has(part.n)) shared = true; });
    if (shared) return none;
  }
  const remaining = reachable(program, dropped);
  return { requested: true, keep: kept, removed: new Set([...onScreen].filter(id => !remaining.has(id))) };
}

/** "Keep only" has an exact, host-owned edit when one visible list matches. */
export function retentionPatch(program: Program, scope: RemovalScope): string | null {
  const { keep } = scope;
  if (!keep) return null;
  const source = program.get(keep.owner)?.source;
  if (!source) return null;
  const pattern = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[([\w,\s]*)\]/g;
  const edit = source.replace(pattern, (span: string, body: string | undefined) =>
    body?.split(/[\s,]+/u).filter(Boolean).join(",") === keep.before.join(",") ? "[" + keep.after.join(", ") + "]" : span);
  return edit !== source ? edit : null;
}

function remainingNode(before: NonNullable<ReturnType<Program["get"]>>, id: string, scope: RemovalScope): ASTNode {
  const node = before.node;
  if (node.k !== "Comp") return node;
  const args = node.args.slice();
  for (const [index, children] of before.lists) {
    const array = args[index];
    if (array?.k === "Arr" && children.some(child => scope.removed.has(child))) {
      args[index] = { ...array, els: array.els.filter(child => child.k !== "Ref" || !scope.removed.has(child.n)) };
    }
  }
  if (scope.item?.owner === id) {
    const { index, row } = scope.item.removal;
    const original = args[index];
    const spec = node.name === "AssignmentBoard" ? assignmentSpec(original) : null;
    if (spec && original?.k === "Str") {
      args[index] = { ...original, v: JSON.stringify({ ...spec, fields: spec.fields.filter((_, i) => i !== row) }) };
    } else if (original?.k === "Arr") {
      args[index] = { ...original, els: original.els.filter((_, i) => i !== row) };
    }
  }
  return { ...node, args };
}

const equivalentNode = (actual?: ASTNode) => {
  if (actual?.k !== "Comp" || actual.name !== "AssignmentBoard") return JSON.stringify(actual);
  const spec = assignmentSpec(actual.args[0]);
  return JSON.stringify(spec ? { ...actual, args: [{ k: "Str", v: JSON.stringify(spec) }, ...actual.args.slice(1)] } : actual);
};

/** A removal is never permission to add, rename, rewrite or reset anything that stays. */
export function scopedRemovalErrors(previous: Program, revised: Program, scope: RemovalScope) {
  if (!scope.requested) return [];
  if (!scope.removed.size && !scope.item) return ["Name the exact section or row to remove. Nothing was removed."];
  const predicted = new Map(previous);
  for (const id of reachable(previous, scope.removed)) {
    const entry = previous.get(id);
    if (entry) predicted.set(id, { ...entry, node: remainingNode(entry, id, scope) });
  }
  const expected = reachable(predicted, scope.removed), actual = reachable(revised);
  const errors = [...actual].filter(id => !expected.has(id)).map(id => "Do not add or keep out-of-scope " + id + " during this removal.");
  for (const id of expected) {
    if (equivalentNode(predicted.get(id)?.node) !== equivalentNode(revised.get(id)?.node)) {
      errors.push("Keep the unrelated existing part " + id + " unchanged.");
    }
  }
  return errors;
}

/** One matching named block or data row, never a global bypass for the word "remove". */
export function removalScope(program: Program, instruction: string, liveState: Record<string, unknown> = {}): RemovalScope {
  const clean = normal(instruction).replace(/[.!?]+$/, "");
  const keep = /^(?:(?:please|stp)\s+)*(?:only keep|keep only|garde uniquement|garde seulement|ne garde que|ne conserve que)\s+(.+)$/u.exec(clean);
  if (keep?.[1]) return retentionScope(program, keep[1], liveState);
  const action = /^(?:(?:please|stp|can you|could you|peux tu|pourrais tu)[\s,]+)*(?:remove|delete|drop|supprime[rz]?|retire[rz]?|enleve[rz]?)\s+(.+)$/u.exec(clean);
  const scope: RemovalScope = { requested: !!action, removed: new Set<string>() };
  if (!action?.[1]) return scope;
  const target = removeArticle(action[1]);
  const namedRow = target.replace(/^(?:card|flashcard|row|entry|field|column|place|milestone|step|carte|fiche|ligne|entree|champ|colonne|lieu|jalon|etape)\s+/u, "");
  const existing = reachable(program);
  const rowNames = new Map<string, Set<string>>();
  const ownership = programBoardIndex(program);
  for (const owner of existing) {
    const board = program.get(owner), node = board?.node;
    if (node?.k !== "Comp" || (node.name !== "ChecklistBoard" && node.name !== "TimelineBoard")) continue;
    const index = node.name === "TimelineBoard" ? 2 : 1, local = savedList(ownership, owner, index === 2, liveState);
    if (local.custom.some(value => [target, namedRow].includes(normal(value)))) return scope;
    for (const id of board?.lists.get(index) ?? []) {
      const labels = rowNames.get(id) ?? new Set<string>();
      labels.add(rowLabel(program.get(id)?.node, index, local.renamed));
      rowNames.set(id, labels);
    }
  }
  const candidates: Array<{ owner: string; item?: AllowedItemRemoval }> = [];
  for (const id of existing) {
    const node = program.get(id)?.node;
    if (id === "root" || node?.k !== "Comp") continue;
    const arg = node.args[node.name === "TimelineItem" ? 2 : node.name === "CheckItem" ? 1 : 0];
    const displayed = rowNames.get(id);
    const label = displayed ? displayed.size === 1 ? [...displayed][0] : undefined :
      node.name === "AssignmentBoard" ? assignmentSpec(arg)?.title : arg?.k === "Str" ? arg.v : "";
    const names = [id, node.name, label ?? "", ...(aliases.get(node.name) ?? [])].map(normal);
    if (names.includes(target) || displayed?.size === 1 && normal(label ?? "") === namedRow) candidates.push({ owner: id });
    for (const row of knownInstrumentItems(node)) {
      if ([target, namedRow].includes(normal(row.name))) candidates.push({ owner: id, item: row.item });
    }
  }
  const exact = candidates.length === 1 ? candidates[0] : undefined;
  if (!exact) return scope;
  if (exact.item) return { ...scope, item: { owner: exact.owner, removal: exact.item } };
  const stillVisible = reachable(program, new Set([exact.owner]));
  return { ...scope, removed: new Set([...existing].filter(id => !stillVisible.has(id))) };
}

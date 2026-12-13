import { isElementNode, type ElementNode } from "@openuidev/lang-core";
import { parseFormaProgram } from "./openuiParser";
import type { readRefineProgram } from "./refineLists";

import { boardKey, boardTypes, isBoardStateKey, legacyKey, type BoardAddress, type MatrixBadgeSource, type ResolveBoardAddress, type StatefulBoardType } from "./boardFields";
export { boardKey, chooseBoardField, isBoardStateKey, unwrapBoardField, type StatefulBoardType } from "./boardFields";

export type StoredBoard = { id: string; type: StatefulBoardType; key: string; legacy?: string; node: ElementNode };
type Program = ReturnType<typeof readRefineProgram>;

type BoardIndex = {
  visible: readonly StoredBoard[];
  byKey: ReadonlyMap<string, StoredBoard>;
  legacy: ReadonlyMap<string, readonly StoredBoard[]>;
  uncertain: ReadonlySet<StatefulBoardType>;
};
const cache = new Map<string, BoardIndex>();

/** Index the actual OpenUI tree, not a name inside a string or an invisible orphan declaration. */
export function boardIndex(code: string): BoardIndex {
  const cached = cache.get(code);
  if (cached) return cached;
  const parsed = parseFormaProgram(code);
  const byKey = new Map<string, StoredBoard>();
  const legacy = new Map<string, StoredBoard[]>();
  const uncertain = new Set<StatefulBoardType>();
  // A conditionally chosen root cannot prove which title owns an older shared value.
  if (parsed.rootExpression) for (const type of Object.keys(boardTypes) as StatefulBoardType[]) uncertain.add(type);
  function visit(value: unknown) {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!isElementNode(value)) return;
    const type = value.typeName as StatefulBoardType;
    const id = value.statementId ?? value.componentId;
    if (Object.hasOwn(boardTypes, type) && id) {
      const key = boardKey(type, id);
      if (!byKey.has(key)) {
        const old = legacyKey(type, value.props.title);
        const entry = { id, type, key, legacy: old, node: value };
        byKey.set(key, entry);
        if (old) legacy.set(old, [...legacy.get(old) ?? [], entry]);
        else uncertain.add(type);
      }
    }
    Object.values(value.props).forEach(visit);
  }
  visit(parsed.root);
  const index: BoardIndex = { visible: [...byKey.values()], byKey, legacy, uncertain };
  if (cache.size >= 16) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(code, index);
  return index;
}

export function provenLegacy(index: BoardIndex, key: string) {
  const owners = index.legacy.get(key);
  const owner = owners?.length === 1 ? owners[0] : undefined;
  return owner && !index.uncertain.has(owner.type) ? owner : undefined;
}

export function instrumentAddress(code: string, type: StatefulBoardType, id: string | undefined): BoardAddress | undefined {
  if (!id) return;
  const index = boardIndex(code), key = boardKey(type, id);
  const board = index.byKey.get(key);
  const old = board?.legacy;
  return old && provenLegacy(index, old)?.key === key ? { key, legacy: old } : { key };
}

/** Keep parsing at the host boundary: library components never import their own parser. */
export const addressReader = (code: string): ResolveBoardAddress =>
  (type, id) => instrumentAddress(code, type, id);

export function matrixBadgeSource(code: string): MatrixBadgeSource | undefined {
  const matrices = boardIndex(code).visible.filter(board => board.type === "WeightedMatrix");
  const board = matrices.length === 1 ? matrices[0] : undefined;
  if (!board) return;
  const address = instrumentAddress(code, board.type, board.id);
  if (!address) return;
  const items: unknown[] = Array.isArray(board.node.props.items) ? board.node.props.items : [];
  const baseIds = items.flatMap(item =>
    isElementNode(item) && item.typeName === "MatrixCandidate" && typeof item.props.id === "string" ? [item.props.id] : []);
  return { address, baseIds };
}

export function programBoardIndex(program: Program) {
  return boardIndex(programText(program));
}

export function availableBoardFields(program: Program) {
  const index = programBoardIndex(program);
  return new Set([...index.byKey.keys(), ...index.legacy.keys()]);
}

const programText = (program: Program) => [...program.values()].map(entry => entry.source).join("\n");

/** Named declarations survive a title edit. Inline positions have no identity if their structure has changed. */
function sameBoard(a: StoredBoard, b: StoredBoard) {
  return a.key === b.key && (!a.id.includes(".") || JSON.stringify(a.node.props) === JSON.stringify(b.node.props));
}

/** A rewrite must not reattach old edits to another board or to a newly ambiguous title. */
export function boardOwnershipErrors(previous: Program, revised: Program, state: Record<string, unknown>, removed?: ReadonlySet<string>) {
  const keys = Object.keys(state).filter(isBoardStateKey);
  if (!keys.length) return [];
  const before = programBoardIndex(previous), after = programBoardIndex(revised);
  const errors: string[] = [];
  const removal = (item: StoredBoard) => removed?.has(item.id.split(".")[0] ?? item.id) ?? false;
  for (const key of keys) {
    const prior = before.byKey.get(key), next = after.byKey.get(key);
    if (prior || next) {
      if (prior && (next ? sameBoard(prior, next) : removal(prior))) continue;
      errors.push("Keep saved rows on their original visible board: " + (prior?.id ?? next?.id) + ".");
      continue;
    }
    const a = before.legacy.get(key) ?? [], b = after.legacy.get(key) ?? [];
    if (a.length === b.length && a.every(owner => b.some(other => sameBoard(owner, other)))) continue;
    if (!b.length && a.length && a.every(removal)) continue;
    if (a.length || b.length) errors.push("Keep existing manual rows attached to their original title and board.");
  }
  return errors;
}


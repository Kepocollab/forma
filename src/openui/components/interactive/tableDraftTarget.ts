import type { TableRowWitness } from "./tableLiteralEdits";

export type TableDraftTarget = { witness: TableRowWitness; code: string };
export type TableDraftView = { code?: string; selectedId: string; visibleIds: ReadonlySet<string>; witness?: TableRowWitness };
export type TableDraftStatus = "ready" | "other" | "filtered" | "changed";
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

export function tableDraftStatus({ witness, code }: TableDraftTarget, view: TableDraftView): TableDraftStatus {
  if (code !== view.code) return "changed";
  if (!view.visibleIds.has(witness.id)) return "filtered";
  if (view.selectedId !== witness.id) return "other";
  const current = view.witness;
  return current?.table === witness.table && current?.row === witness.row && current?.id === witness.id &&
    same(current.columns, witness.columns) && same(current.cells, witness.cells) ? "ready" : "changed";
}

/** Use the original values, never the draft the user is typing. */
export function tableDraftClue(target: TableRowWitness, neighbors: readonly { id: string; cells: readonly string[] }[]): string {
  const homonyms = neighbors.filter(peer => peer.id !== target.id && peer.cells[0] === target.cells[0]);
  const columns = target.cells.slice(1).flatMap((value, i) => value.trim() && target.columns[i + 1] ?
    [{ value, label: target.columns[i + 1]!, index: i + 1 }] : []);
  const column = columns.find(candidate => homonyms.every(peer => peer.cells[candidate.index] !== candidate.value));
  return column ? column.label + " : " + column.value : "";
}

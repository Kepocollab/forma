import { useLayoutEffect, useCallback, useEffect, useId, useMemo, useState } from "react";
import { useReturningField } from "@/components/dock/useWritingField";
import type { FieldDraft } from "@/components/dock/fieldDesk";
import { canEditLiteralTableRow, type TableEditIntent, type TableRowWitness } from "./tableLiteralEdits";
import { tableDraftClue, tableDraftStatus, type TableDraftStatus } from "./tableDraftTarget";

type Permission = { code: string; commit: (intent: TableEditIntent) => boolean };
export const tableAnchor = (witness: TableRowWitness) => ({
  slot: JSON.stringify(["table", witness.table, witness.row, witness.id]),
  stamp: JSON.stringify([witness.columns, witness.cells]),
});
type Opening = {
  draft?: FieldDraft; column:number;
  witness: TableRowWitness; code: string; workspaceId: string; clue: string; rowNumber: number; closing?: TableDraftStatus;
};
type Args = {
  workspaceId: string; permission?: Permission; candidate?: TableRowWitness;
  mark: (row:{id:string;statement:string},column:number)=>void;
  selectedId: string; visibleIds: ReadonlySet<string>;
  orderById: ReadonlyMap<string, number>; rows: readonly { id: string; cells: readonly string[]; statement?:string }[];
  focusRow: (id: string) => boolean; revealRow: (id: string) => void;
};

export function useTableEditor({ mark, workspaceId, permission, candidate, selectedId, visibleIds, orderById, rows, focusRow, revealRow }: Args) {
  const editorId = useId();
  const returning = useReturningField();
  const [opening, setOpening] = useState<Opening | null>(null);
  const code = permission?.code;
  const eligible = useMemo(() => code && candidate && canEditLiteralTableRow(code, candidate) ? candidate : null, [code, candidate]);
  const selected = eligible?.id === selectedId ? eligible : null;
  const mounted = opening?.workspaceId === workspaceId ? opening : null;
  const editing = mounted && !mounted.closing;
  const view = { code, selectedId, visibleIds, witness: selected ?? undefined };
  // Save replaces the source while the old panel is still fading. Freeze its
  // last real state rather than reporting the successful edit as a conflict.
  const status = mounted ? mounted.closing ?? tableDraftStatus(mounted, view) : "changed";

  useEffect(() => {
    if (!mounted?.closing) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      setOpening(value => value === mounted ? null : value);
      if (!focusRow(mounted.witness.id)) document.getElementById(editorId + "-heading")?.focus({ preventScroll: true });
    }, reduce ? 0 : 165);
    return () => window.clearTimeout(timer);
  }, [mounted, editorId, focusRow]);

  const start = useCallback((witness:TableRowWitness, column:number, draft?: FieldDraft) => {
    if (!code) return;
    setOpening(previous => previous?.workspaceId === workspaceId && !previous.closing ? previous :
      { draft, column, witness, code, workspaceId, clue: tableDraftClue(witness, rows),
        rowNumber: (orderById.get(witness.id) ?? 0) + 1 });
  }, [code, workspaceId, rows, orderById]);
  const open = (id:string, column:number) => {
    if (!eligible || !code || mounted || !visibleIds.has(id)) return;
    const row = rows.find(entry => entry.id === id);
    if (!row?.statement || row.cells[column] === undefined) return;
    // The pencil may be used before selection. Recheck the exact mounted row,
    // not just the first candidate that established the table is editable.
    const target = { ...eligible, row:row.statement, id, cells:row.cells };
    if (!canEditLiteralTableRow(code,target)) return;
    if (selectedId !== id) revealRow(id);
    start(target, column, returning.read(tableAnchor(target)));
  };
  useLayoutEffect(() => {
    if (mounted || !selected || !visibleIds.has(selected.id)) return;
    const draft = returning.read(tableAnchor(selected));
    if (draft && draft.values.length === selected.cells.length) start(selected,draft.index,draft);
  });
  const close = () => {
    if (mounted) returning.discard(tableAnchor(mounted.witness));
    setOpening(value => value ? { ...value, closing:status } : null);
  };
  const restore = () => {
    if (mounted && (status === "filtered" || status === "other")) revealRow(mounted.witness.id);
  };

  function commit(intent: TableEditIntent, column:number) {
    if (!editing || status !== "ready" || !permission?.commit(intent)) return false;
    mark({id:intent.witness.id,statement:intent.witness.row},column);
    close();
    return true;
  }

  return { editorId, mounted, editing, status, open, close, restore, commit,
    editable: !!eligible || !!mounted };
}

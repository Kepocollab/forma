import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Search } from "lucide-react";
import { action, defineComponent, reactive, useFormName, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import type { ActionValue } from "../../types";
import { TableEditHeader, TableEditSlot } from "./TableEditHeader";
import { renderTableRows } from "./tableRowPlacement";
import { takeTableLine } from "@/components/studio/tableLine";
import { useTableEditor } from "./tableEditorControl";
import { useTablePoint } from "./tablePoint";

import { orderTable, useTableSort } from "./tableSort";
export { compareTableCells, parseTableNumber } from "./tableSort";

const sameCells = (a: string[], b: string[]): boolean => a.length === b.length && a.every((c, i) => c === b[i]);

/** A pair leaves room for units. In a wider sheet, favour the row name. */
function columnTemplate(count: number): string {
  if (count === 2) return "minmax(0, 1fr) minmax(0, 1.35fr)";
  return count <= 1 ? "minmax(0, 1fr)" : `minmax(0, 1.7fr) repeat(${count - 1}, minmax(0, 1fr))`;
}

interface TableRowEntry { id: string; cells: string[]; statement?: string; badge?: string; onSelect?: ActionValue }
interface DataTableState {
  template: string; visibleIds: ReadonlySet<string> | null;
  selectedId: string; select: (id: string, onSelect?: ActionValue) => void;
  registerRow: (entry: TableRowEntry) => void; removeRow: (id: string) => void;
  edit?: ReturnType<typeof useTablePoint> & { editorId: string; open: (id:string, column:number) => void; fr: boolean; busy:boolean; columns:readonly string[] };
}

const DataTableContext = createContext<DataTableState | null>(null);

export const TableRow = defineComponent({
  name: "TableRow",
  description: "One row inside DataTable: a stable id, one display string per column in header order, an optional quiet badge pill after the first cell, and an optional onSelect action fired on click. Do not use outside DataTable.",
  props: z.object({ id: z.string(), cells: z.array(z.string()), badge: z.string().optional(), onSelect: action().optional(), sourceRef: z.string().optional() }),
  component: ({ props, bindSource, statementId }) => {
    const ctx = useContext(DataTableContext);
    const host = useFormaHost();
    const cells = (Array.isArray(props.cells) ? props.cells : []).filter((cell) => typeof cell === "string");
    const cellsKey = cells.join("\u0001");
    const onSelectKey = JSON.stringify(props.onSelect ?? null);
    const entry = { id: props.id, cells, statement: statementId, badge: props.badge, onSelect: props.onSelect };
    const latest = useRef<TableRowEntry>(entry);
    latest.current = entry;
    const register = ctx?.registerRow;
    const remove = ctx?.removeRow;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.(latest.current); }, [register, id, cellsKey, props.badge, onSelectKey, statementId]);
    if (ctx && ctx.visibleIds !== null && !ctx.visibleIds.has(id)) return null;
    const selected = ctx?.selectedId === id;
    const template = ctx?.template ?? columnTemplate(Math.max(cells.length, 1));
    const edit = statementId && !props.onSelect && !props.sourceRef ? ctx?.edit : undefined;
    const target = selected && edit && cells[edit.column] !== undefined ? edit.column : 0;
    const label = (edit?.fr ? "Modifier la ligne : " : "Edit row: ") + cells[0] +
      (target ? " · " + edit?.columns[target] : "");
    return (
      <div data-table-line={id} data-table-active={selected || undefined}>
      <button {...(bindSource ? bindSource() : {})} type="button" aria-pressed={ctx ? selected : undefined} data-row-id={id} data-selected={selected ? "true" : "false"} data-source-ref={props.sourceRef || undefined}
        style={{ gridTemplateColumns: template }} onKeyDown={event => {
          if (edit && !edit.busy && event.key === "F2" && !event.nativeEvent.isComposing) { event.preventDefault(); edit.open(id, target); }
        }} onClick={(e) => {
          const hit = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-table-column]") : null;
          edit?.mark(entry,hit ? Number(hit.dataset.tableColumn) : target);
          ctx?.select(id, props.onSelect);
          if (props.sourceRef && host?.context?.provenanceByRef[props.sourceRef]) {
            host.context.inspectProvenance(props.sourceRef, e.currentTarget);
          }
        }}
        className={`forma-row-hover forma-focus-glow relative grid w-full cursor-pointer items-stretch text-left transition-colors duration-[180ms] ${selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"}`}>
        {selected && !edit ? <span aria-hidden="true" className="absolute inset-y-0 left-0 z-10 w-[3px] bg-[var(--signal)] shadow-[0_0_8px_var(--signal)]" /> : null}
        {cells.map((cell, index) => index === 0 ? (
          <span key={index} data-table-column={index} data-picked={!!edit && selected && target===index || undefined} className="flex min-w-0 items-center gap-1.5 px-3 py-2">
            <span className="min-w-0 truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{cell}</span>
            {props.badge ? <span className="shrink-0 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">{props.badge}</span> : null}
          </span>
        ) : (
          <span
            key={index} data-table-column={index} data-picked={!!edit && selected && target===index || undefined}
            className="min-w-0 truncate whitespace-nowrap px-3 py-2 text-right text-[13px] leading-5 tabular-nums text-[var(--fg)]"
          >
            {cell}
          </span>
        ))}
      </button>
      {edit && !edit.busy && <button type="button" data-testid={selected ? "table-edit-open" : "table-edit-quick"}
        className="table-row-pencil forma-press forma-focus-glow" aria-expanded={false} aria-label={label} title={label}
        onClick={()=>edit.open(id,target)}>
        <span aria-hidden="true" className="text-[12px] font-medium opacity-0 transition-opacity duration-150 [[data-table-line]:hover_&]:opacity-100 [[data-table-line]:focus-within_&]:opacity-100 [[data-table-active]_&]:opacity-100 [@media(pointer:coarse)]:opacity-100">
          {edit.fr ? "Éditer" : "Edit"}
        </span>
      </button>}
      </div>
    );
  },
});

export const DataTable = defineComponent({
  name: "DataTable",
  description: "A sortable, quick-filterable data table of TableRow children. Clicking a column header cycles ascending then descending with smart numeric sorting (\"$1,200\", \"8.4%\", \"42 ms\" sort as numbers); a filter box appears automatically at 5+ rows. Bind selected to a $variable: clicking a row writes its id and fires that row's onSelect.",
  props: z.object({ title: z.string(), columns: z.array(z.string()), rows: z.array(TableRow.ref), selected: reactive(z.string().optional()) }),
  component: ({ props, renderNode, bindSource, statementId }) => {
    const host = useFormaHost();
    const permission = !host?.readOnly && host?.run?.status !== "running" ? host?.tableEdit : undefined;
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [entries, setEntries] = useState<TableRowEntry[]>([]);
    const [query, setQuery] = useState("");
    const [localSelected, setLocalSelected] = useState("");
    const setFieldRef = useRef(field.setValue);
    useLayoutEffect(() => { setFieldRef.current = field.setValue; }, [field.setValue]);
    const rowsRef = useRef<HTMLDivElement | null>(null);
    const pendingTops = useRef<Map<string, number> | null>(null);
    const flipAnims = useRef(new Map<string, Animation>());
    useEffect(() => () => {
      flipAnims.current.forEach((anim) => anim.cancel());
      flipAnims.current.clear();
    }, []);
    const registerRow = useCallback((entry: TableRowEntry) => {
      setEntries((prev) => {
        const index = prev.findIndex((row) => row.id === entry.id);
        const current = prev[index];
        if (index < 0) return [...prev, entry];
        if (current && sameCells(current.cells, entry.cells) && current.badge === entry.badge && current.statement === entry.statement &&
          JSON.stringify(current.onSelect ?? null) === JSON.stringify(entry.onSelect ?? null)) return prev;
        const next = prev.slice(); next[index] = entry; return next;
      });
    }, []);
    const removeRow = useCallback((rowId: string) => {
      setEntries((prev) => (prev.some((row) => row.id === rowId) ? prev.filter((row) => row.id !== rowId) : prev));
    }, []);
    const boundRef = useRef(props.selected !== undefined);
    boundRef.current = props.selected !== undefined;
    const select = useCallback((rowId: string, onSelect?: ActionValue) => {
      setLocalSelected(rowId);
      if (boundRef.current) setFieldRef.current(rowId);
      if (onSelect) void triggerAction(`Selected ${rowId}`, formName, onSelect);
    }, [triggerAction, formName]);
    const columns = useMemo(() => (Array.isArray(props.columns) ? props.columns : []).filter((c) => typeof c === "string"), [props.columns]);
    const [sort, changeSort] = useTableSort(host?.workspaceId ?? "", statementId ?? "", columns, host?.readOnly);
    const rowCount = Math.max(Array.isArray(props.rows) ? props.rows.length : 0, entries.length);
    const columnCount = Math.max(columns.length, 1);
    const template = columnTemplate(columnCount);
    const fieldSelected = typeof field.value === "string" ? field.value : "";
    const selectedId = props.selected !== undefined && fieldSelected ? fieldSelected : localSelected;
    const visible = useMemo(() => {
      const needle = query.trim().toLowerCase();
      return needle ? entries.filter((e) => e.cells.join(" ").toLowerCase().includes(needle)) : entries;
    }, [entries, query]);
    const { rows:sortedVisible, blocked } = useMemo(() => orderTable(visible, sort, (row,col)=>row.cells[col]??""), [visible, sort]);
    const orderById = useMemo(() => new Map(sortedVisible.map((e, i) => [e.id, i])), [sortedVisible]);
    const visibleIds = useMemo<ReadonlySet<string> | null>(() => (entries.length === 0 ? null : new Set(visible.map((e) => e.id))), [entries.length, visible]);
    const locale = typeof document === "undefined" ? "" : document.documentElement.lang;
    const fr = locale ? locale.startsWith("fr") : /[àâçéèêëîïôùûüœ]|\b(offres?|d[ée]tail|devis|s[ée]ances?)\b/i.test(props.title);
    const anchor = visible.find(row => row.id === selectedId) ?? visible[0];
    const candidate = useMemo(() => statementId && anchor?.statement ? {
      table: statementId, row: anchor.statement, id: anchor.id, columns, cells: anchor.cells,
    } : undefined, [statementId, anchor, columns]);
    const focusRow = useCallback((id: string) => {
      const row = Array.from(rowsRef.current?.querySelectorAll<HTMLButtonElement>("[data-row-id]") ?? [])
        .find(button => button.dataset.rowId === id);
      row?.scrollIntoView({ block: "center", inline: "nearest" });
      row?.focus({ preventScroll: true });
      return !!row;
    }, []);
    useLayoutEffect(() => {
      if (!statementId || !selectedId || !host?.workspaceId || !visibleIds?.has(selectedId)) return;
      const frame = requestAnimationFrame(() => {
        if (takeTableLine(host.workspaceId ?? "", statementId, selectedId)) focusRow(selectedId);
      });
      return () => cancelAnimationFrame(frame);
    }, [host?.workspaceId, statementId, selectedId, visibleIds, focusRow]);
    const {column,mark}=useTablePoint({owner:host?.workspaceId ?? "",table:statementId ?? "",columns,readOnly:host?.readOnly},
      anchor?.id===selectedId ? anchor : undefined);
    const editor = useTableEditor({ mark, workspaceId: host?.workspaceId ?? "", permission, candidate, selectedId,
      visibleIds: visibleIds ?? new Set(), orderById, rows: entries, focusRow,
      revealRow: id => { if (!visibleIds?.has(id)) setQuery(""); select(id); } });
    const { editable, editorId, open } = editor;
    const busy = !!editor.mounted;
    const ctxValue = useMemo<DataTableState>(() => ({ template, visibleIds, selectedId, select, registerRow, removeRow,
      edit: editable ? { editorId, open, fr, busy, columns, column, mark } : undefined,
    }), [template, visibleIds, selectedId, select, registerRow, removeRow, editable, editorId, open, fr, busy, columns, column, mark]);
    const cycleSort = (col: number): void => {
      // FLIP pass 1 — READ only: capture row tops before the reorder commits.
      const reduceMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const list = rowsRef.current;
      if (!reduceMotion && list) {
        const tops = new Map<string, number>();
        list.querySelectorAll<HTMLElement>("[data-table-line]").forEach((row) => {
          const id = row.dataset.tableLine;
          if (id) tops.set(id, row.offsetTop);
        });
        pendingTops.current = tops;
      }
      changeSort(col,blocked && sort?.col===col);
    };
    // FLIP pass 2 — READ new tops, compute deltas, then WRITE via WAAPI only.
    useLayoutEffect(() => {
      const pending = pendingTops.current;
      if (!pending) return;
      pendingTops.current = null;
      const list = rowsRef.current;
      if (!list || (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
      const moved: { row: HTMLElement; dy: number; id: string }[] = [];
      list.querySelectorAll<HTMLElement>("[data-table-line]").forEach((row) => {
        const id = row.dataset.tableLine;
        const previous = id ? pending.get(id) : undefined;
        if (previous === undefined || !id) return;
        const dy = previous - row.offsetTop;
        if (Math.abs(dy) >= 2) moved.push({ row, dy, id });
      });
      for (const { row, dy, id } of moved) {
        if (typeof row.animate !== "function") continue;
        // Cancel the row's previous FLIP first: rapid sort clicks restart
        // clean from the measured delta instead of stacking WAAPI animations.
        flipAnims.current.get(id)?.cancel();
        const anim = row.animate(
          [{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
          { duration: 240, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
        );
        flipAnims.current.set(id, anim);
      }
    }, [sort]);
    const showFilter = rowCount >= 5;
    const noMatches = entries.length > 0 && visible.length === 0 && query.trim().length > 0;
    const countLabel = fr
      ? `${rowCount} ${rowCount === 1 ? "ligne" : "lignes"}`
      : `${rowCount} ${rowCount === 1 ? "row" : "rows"}`;
    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title} data-testid="forma-data-table"
        className={`forma-reveal flex flex-col gap-2 ${patchClass(isPatched, pulseKey)}`}>
        <TableEditHeader title={props.title} count={countLabel} fr={fr} editor={editor} />
        {showFilter ? (
          <div className="relative">
            <Search size={14} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
            <input type="text" value={query} aria-label={fr ? "Filtrer les lignes" : "Filter rows"} placeholder={fr ? "Filtrer les lignes…" : "Filter rows…"} data-testid="forma-data-table-filter"
              onChange={(event) => setQuery(event.currentTarget.value)}
              className="forma-focus-glow h-9 w-full rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] pl-8 pr-3 text-[13px] leading-5 text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]" />
          </div>
        ) : null}
        {blocked && sort && <p role="status" className="text-[13px] leading-5 text-[var(--fg)]">
          {fr ? `${columns[sort.col]} : valeurs non comparables. Vérifie les unités et les décimales.`
              : `${columns[sort.col]}: values can’t be ranked. Check units and decimal marks.`}
        </p>}
        <div data-row-editable={editable || undefined} className="table-data-scroller overflow-x-auto overscroll-contain rounded-[16px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]"
          role="region" aria-label={fr ? "Tableau : " + props.title : "Table: " + props.title} tabIndex={0}>
          <div style={{ minWidth: `${Math.min(columnCount * 102, 840) + (editable ? 44 : 0)}px` }}>
            <div role="row" style={{ gridTemplateColumns: editable ? template + " 44px" : template }} className="grid border-b border-[color:var(--line)] bg-[var(--surface-alt)]">
              {columns.map((column, index) => {
                const active = !blocked && sort?.col === index;
                const chevron = (
                  <ArrowUp size={12} strokeWidth={2.2} aria-hidden="true"
                    className={`shrink-0 transition-transform duration-[240ms] ease-[cubic-bezier(0.45,0,0.15,1)] motion-reduce:transition-none ${active ? "text-[var(--fg)]" : "text-[var(--fg-muted)] opacity-40"}`}
                    style={{ transform: `rotate(${active && sort?.dir === "desc" ? 180 : 0}deg)` }} />
                );
                return (
                  <div key={`${column}-${index}`} role="columnheader" aria-sort={active ? (sort?.dir === "asc" ? "ascending" : "descending") : "none"} className="min-w-0">
                    <button type="button" onClick={() => cycleSort(index)} aria-label={fr ? `Trier par ${column}` : `Sort by ${column}`}
                      className={`forma-focus-glow flex w-full cursor-pointer items-center gap-1 px-3 py-2 ${index === 0 ? "justify-start" : "justify-end"}`}>
                      <span className={`min-w-0 text-[12px] font-semibold leading-4 ${active ? "text-[var(--fg)]" : "text-[var(--fg-muted)]"}`}>{column}</span>
                      {chevron}
                    </button>
                  </div>
                );
              })}
            </div>
            <DataTableContext.Provider value={ctxValue}>
              <div ref={rowsRef} className="flex flex-col divide-y divide-[color:var(--line)]">
                {renderTableRows(props.rows ?? [], renderNode, orderById, editor.mounted?.witness,
                  editor.mounted && <TableEditSlot editor={editor} fr={fr} />)}
              </div>
            </DataTableContext.Provider>
            {noMatches ? <p className="px-3 py-4 text-[12px] leading-4 text-[var(--fg-muted)]">{fr ? `Aucune ligne pour « ${query.trim()} ».` : `No rows match “${query.trim()}”.`}</p> : null}
          </div>
        </div>
      </section>
    );
  },
});

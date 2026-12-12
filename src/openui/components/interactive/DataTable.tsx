import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Search } from "lucide-react";
import { action, defineComponent, reactive, useFormName, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import type { ActionValue } from "../../types";

/** Parse "$1,200", "1 135,50 €", "8.4%", or "42 ms" into a finite number, else null. */
export function parseTableNumber(cell: string): number | null {
  if (!/[0-9]/.test(cell)) return null;
  const trimmed = cell.replace(/[\s\u00a0\u202f]/g, "");
  const frenchDecimal = /^-?[0-9]+,[0-9]{1,2}(?:[^0-9.,]*)$/.test(trimmed);
  const normalized = frenchDecimal ? trimmed.replace(",", ".") : trimmed;
  const cleaned = normalized.replace(/[^0-9.+-]/g, "");
  const value = cleaned.length === 0 ? Number.NaN : Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** Numeric-aware comparison so "$1,200" sorts after "$900", not before it. */
export function compareTableCells(a: string, b: string): number {
  const left = parseTableNumber(a);
  const right = parseTableNumber(b);
  if (left !== null && right !== null) return left - right;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

const sameCells = (a: string[], b: string[]): boolean => a.length === b.length && a.every((c, i) => c === b[i]);

/** First column wider (the row name); the rest share the remaining width. */
function columnTemplate(count: number): string {
  return count <= 1 ? "minmax(0, 1fr)" : `minmax(0, 1.7fr) repeat(${count - 1}, minmax(0, 1fr))`;
}

interface TableRowEntry { id: string; cells: string[]; badge?: string; onSelect?: ActionValue }
interface DataTableState {
  template: string; orderById: ReadonlyMap<string, number>; visibleIds: ReadonlySet<string> | null;
  selectedId: string; select: (id: string, onSelect?: ActionValue) => void;
  registerRow: (entry: TableRowEntry) => void; removeRow: (id: string) => void;
}

const DataTableContext = createContext<DataTableState | null>(null);

export const TableRow = defineComponent({
  name: "TableRow",
  description: "One row inside DataTable: a stable id, one display string per column in header order, an optional quiet badge pill after the first cell, and an optional onSelect action fired on click. Do not use outside DataTable.",
  props: z.object({ id: z.string(), cells: z.array(z.string()), badge: z.string().optional(), onSelect: action().optional(), sourceRef: z.string().optional() }),
  component: ({ props, bindSource }) => {
    const ctx = useContext(DataTableContext);
    const host = useFormaHost();
    const cells = (Array.isArray(props.cells) ? props.cells : []).filter((cell) => typeof cell === "string");
    const cellsKey = cells.join("\u0001");
    const onSelectKey = JSON.stringify(props.onSelect ?? null);
    const latest = useRef<TableRowEntry>({ id: props.id, cells, badge: props.badge, onSelect: props.onSelect });
    latest.current = { id: props.id, cells, badge: props.badge, onSelect: props.onSelect };
    const register = ctx?.registerRow;
    const remove = ctx?.removeRow;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.(latest.current); }, [register, id, cellsKey, props.badge, onSelectKey]);
    if (ctx && ctx.visibleIds !== null && !ctx.visibleIds.has(id)) return null;
    const selected = ctx?.selectedId === id;
    const template = ctx?.template ?? columnTemplate(Math.max(cells.length, 1));
    const order = ctx?.orderById.get(id) ?? 0;
    return (
      <button {...(bindSource ? bindSource() : {})} type="button" data-row-id={id} data-selected={selected ? "true" : "false"} data-source-ref={props.sourceRef || undefined}
        style={{ order, gridTemplateColumns: template }} onClick={(e) => {
          ctx?.select(id, props.onSelect);
          if (props.sourceRef && host?.context?.provenanceByRef[props.sourceRef]) {
            host.context.inspectProvenance(props.sourceRef, e.currentTarget);
          }
        }}
        className={`forma-row-hover relative grid w-full cursor-pointer items-stretch text-left transition-colors duration-[180ms] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)] ${selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"}`}>
        {selected ? <span aria-hidden="true" className="absolute inset-y-0 left-0 z-10 w-[2px] bg-[var(--signal)]" /> : null}
        {cells.map((cell, index) => index === 0 ? (
          <span key={index} className="flex min-w-0 items-center gap-1.5 px-3 py-2">
            <span className="min-w-0 truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{cell}</span>
            {props.badge ? <span className="shrink-0 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">{props.badge}</span> : null}
          </span>
        ) : (
          <span
            key={index}
            className={`min-w-0 truncate whitespace-nowrap px-3 py-2 text-right text-[13px] leading-5 tabular-nums text-[var(--fg)] ${
              index === cells.length - 1 && cells.length >= 4
                ? `sticky right-0 z-[2] border-l border-[var(--line)] font-semibold ${selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)]"}`
                : ""
            }`}
          >
            {cell}
          </span>
        ))}
      </button>
    );
  },
});

type SortDir = "asc" | "desc";

export const DataTable = defineComponent({
  name: "DataTable",
  description: "A sortable, quick-filterable data table of TableRow children. Clicking a column header cycles ascending then descending with smart numeric sorting (\"$1,200\", \"8.4%\", \"42 ms\" sort as numbers); a filter box appears automatically at 5+ rows. Bind selected to a $variable: clicking a row writes its id and fires that row's onSelect.",
  props: z.object({ title: z.string(), columns: z.array(z.string()), rows: z.array(TableRow.ref), selected: reactive(z.string()).optional() }),
  component: ({ props, renderNode, bindSource }) => {
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [entries, setEntries] = useState<TableRowEntry[]>([]);
    const [sort, setSort] = useState<{ col: number; dir: SortDir } | null>(null);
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
        if (current && sameCells(current.cells, entry.cells) && current.badge === entry.badge &&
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
    const columns = (Array.isArray(props.columns) ? props.columns : []).filter((c) => typeof c === "string");
    const rowCount = Math.max(Array.isArray(props.rows) ? props.rows.length : 0, entries.length);
    const columnCount = Math.max(columns.length, 1);
    const template = columnTemplate(columnCount);
    const fieldSelected = typeof field.value === "string" ? field.value : "";
    const selectedId = props.selected !== undefined && fieldSelected ? fieldSelected : localSelected;
    const visible = useMemo(() => {
      const needle = query.trim().toLowerCase();
      return needle ? entries.filter((e) => e.cells.join(" ").toLowerCase().includes(needle)) : entries;
    }, [entries, query]);
    const sortedVisible = useMemo(() => {
      if (!sort) return visible;
      const factor = sort.dir === "asc" ? 1 : -1;
      return visible.map((entry, order) => ({ entry, order }))
        .sort((a, b) => compareTableCells(a.entry.cells[sort.col] ?? "", b.entry.cells[sort.col] ?? "") * factor || a.order - b.order)
        .map((item) => item.entry);
    }, [visible, sort]);
    const orderById = useMemo(() => new Map(sortedVisible.map((e, i) => [e.id, i])), [sortedVisible]);
    const visibleIds = useMemo<ReadonlySet<string> | null>(() => (entries.length === 0 ? null : new Set(visible.map((e) => e.id))), [entries.length, visible]);
    const ctxValue = useMemo<DataTableState>(() => ({ template, orderById, visibleIds, selectedId, select, registerRow, removeRow }),
      [template, orderById, visibleIds, selectedId, select, registerRow, removeRow]);
    const cycleSort = (col: number): void => {
      // FLIP pass 1 — READ only: capture row tops before the reorder commits.
      const reduceMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const list = rowsRef.current;
      if (!reduceMotion && list) {
        const tops = new Map<string, number>();
        list.querySelectorAll<HTMLElement>("[data-row-id]").forEach((row) => {
          const id = row.dataset.rowId;
          if (id) tops.set(id, row.offsetTop);
        });
        pendingTops.current = tops;
      }
      setSort((prev) => (!prev || prev.col !== col ? { col, dir: "asc" } : prev.dir === "asc" ? { col, dir: "desc" } : null));
    };
    // FLIP pass 2 — READ new tops, compute deltas, then WRITE via WAAPI only.
    useLayoutEffect(() => {
      const pending = pendingTops.current;
      if (!pending) return;
      pendingTops.current = null;
      const list = rowsRef.current;
      if (!list || (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
      const moved: { row: HTMLElement; dy: number; id: string }[] = [];
      list.querySelectorAll<HTMLElement>("[data-row-id]").forEach((row) => {
        const id = row.dataset.rowId;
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
    const frTable = /[àâçéèêëîïôùûüœ]|\b(offres?|d[ée]tail|devis|s[ée]ances?)\b/i.test(props.title);
    const countLabel = frTable
      ? `${rowCount} ${rowCount === 1 ? "ligne" : "lignes"}`
      : `${rowCount} ${rowCount === 1 ? "row" : "rows"}`;
    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title} data-testid="forma-data-table"
        className={`forma-reveal flex flex-col gap-2 ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-0.5">
          <h3 className="text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">{props.title}</h3>
          <span className="shrink-0 rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]">{countLabel}</span>
        </div>
        {showFilter ? (
          <div className="relative">
            <Search size={14} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
            <input type="text" value={query} aria-label="Filter rows" placeholder="Filter rows…" data-testid="forma-data-table-filter"
              onChange={(event) => setQuery(event.currentTarget.value)}
              className="h-8 w-full rounded-full bg-[var(--surface-alt)] pl-8 pr-3 text-[13px] leading-5 text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]" />
          </div>
        ) : null}
        <div className="overflow-x-auto overscroll-contain rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)]">
          <div style={{ minWidth: `${Math.min(columnCount * 108, 560)}px` }}>
            <div role="row" style={{ gridTemplateColumns: template }} className="grid border-b border-[color:var(--line)] bg-[var(--surface-alt)]">
              {columns.map((column, index) => {
                const active = sort?.col === index;
                const isStickyTotal = index === columns.length - 1 && columns.length >= 4;
                const chevron = (
                  <ArrowUp size={12} strokeWidth={2.2} aria-hidden="true"
                    className={`shrink-0 transition-transform duration-[240ms] ease-[cubic-bezier(0.45,0,0.15,1)] motion-reduce:transition-none ${active ? "text-[var(--fg)]" : "text-[var(--fg-muted)] opacity-40"}`}
                    style={{ transform: `rotate(${active && sort?.dir === "desc" ? 180 : 0}deg)` }} />
                );
                return (
                  <div key={`${column}-${index}`} role="columnheader" aria-sort={active ? (sort?.dir === "asc" ? "ascending" : "descending") : "none"} className={`min-w-0 ${isStickyTotal ? "sticky right-0 z-[2] border-l border-[var(--line)] bg-[var(--surface-alt)]" : ""}`}>
                    <button type="button" onClick={() => cycleSort(index)} aria-label={`Sort by ${column}`}
                      className={`flex w-full cursor-pointer items-center gap-1 px-3 py-2 focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)] ${index === 0 ? "justify-start" : "justify-end"}`}>
                      <span className={`truncate whitespace-nowrap text-[12px] font-semibold leading-4 ${active ? "text-[var(--fg)]" : "text-[var(--fg-muted)]"}`}>{column}</span>
                      {chevron}
                    </button>
                  </div>
                );
              })}
            </div>
            <DataTableContext.Provider value={ctxValue}>
              <div ref={rowsRef} className="flex flex-col divide-y divide-[color:var(--line)]">{renderNode(props.rows ?? [])}</div>
            </DataTableContext.Provider>
            {noMatches ? <p className="px-3 py-4 text-[12px] leading-4 text-[var(--fg-muted)]">No rows match “{query.trim()}”.</p> : null}
          </div>
        </div>
      </section>
    );
  },
});

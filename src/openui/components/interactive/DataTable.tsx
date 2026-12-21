import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Search } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import { action, defineComponent, reactive, useFormName, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import type { ActionValue } from "../../types";
import { columnTemplate, compareCells, detectNumericColumns, tableMinWidth, type SortState, type TableRowEntry } from "./dataTableHelpers";
import { LiquidValue, useListFlip } from "./interactiveMotion";

interface DataTableState {
  template: string;
  numericCols: readonly boolean[];
  visibleIds: ReadonlySet<string> | null;
  orderedIds: readonly string[];
  selectedId: string;
  select: (id: string, onSelect?: ActionValue) => void;
  registerRow: (entry: TableRowEntry) => void;
  removeRow: (id: string) => void;
}

const DataTableContext = createContext<DataTableState | null>(null);

export const TableRow = defineComponent({
  name: "TableRow",
  description:
    "Row inside DataTable: id, string cells[] in column order, optional short badge, optional onSelect, optional sourceRef.",
  props: z.object({
    id: z.string(),
    cells: z.array(z.string()),
    badge: z.string().optional(),
    onSelect: action().optional(),
    sourceRef: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const ctx = useContext(DataTableContext);
    const host = useFormaHost();
    const cells = (Array.isArray(props.cells) ? props.cells : []).filter((cell): cell is string => typeof cell === "string");
    const cellsKey = cells.join("\u0001");
    const onSelectKey = JSON.stringify(props.onSelect ?? null);
    const latest = useRef<TableRowEntry>({ id: props.id, cells, badge: props.badge, onSelect: props.onSelect });
    latest.current = { id: props.id, cells, badge: props.badge, onSelect: props.onSelect };
    const register = ctx?.registerRow;
    const remove = ctx?.removeRow;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.(latest.current); }, [register, id, cellsKey, props.badge, onSelectKey]);

    const visible = !ctx || ctx.visibleIds === null || ctx.visibleIds.has(id);
    const selected = ctx?.selectedId === id;
    const orderIdx = ctx ? ctx.orderedIds.indexOf(id) : -1;
    const template = ctx?.template ?? columnTemplate(Math.max(cells.length, 1));

    const activateRow = (el: HTMLElement) => {
      if (!visible) return;
      ctx?.select(id, props.onSelect);
      if (props.sourceRef && host?.context?.provenanceByRef[props.sourceRef]) {
        host.context.inspectProvenance(props.sourceRef, el);
      }
    };

    return (
      <div data-row-id={id} data-open={visible ? "true" : "false"} aria-hidden={!visible || undefined}
        inert={!visible || undefined} style={{ order: orderIdx >= 0 ? orderIdx : undefined }} className="forma-liquid-expand">
        <div className="forma-liquid-inner">
          <div {...(bindSource ? bindSource() : {})} role="row" tabIndex={visible ? 0 : -1}
            aria-selected={ctx ? selected : undefined} data-selected={selected ? "true" : "false"}
            data-source-ref={props.sourceRef || undefined} style={{ gridTemplateColumns: template }}
            onClick={(event) => activateRow(event.currentTarget)}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activateRow(event.currentTarget); } }}
            className={`forma-press forma-focus-glow relative grid min-h-11 w-full cursor-pointer items-center border-b border-[color:var(--line)] text-left transition-colors duration-[180ms] motion-reduce:transition-none ${
              selected ? "bg-[var(--surface-alt)]" : "forma-row-hover bg-[var(--surface)] [@media(hover:hover)]:hover:bg-[var(--surface-hover)]"
            }`}>
            {cells.map((cell, index) => {
              const numeric = ctx?.numericCols[index] === true;
              return (
                <span key={index} role="gridcell"
                  className={`min-w-0 py-2.5 text-[13px] leading-5 ${
                    index === 0 ? "flex flex-wrap items-center gap-1.5 pl-3.5 pr-2.5 font-medium break-normal [overflow-wrap:normal] text-[var(--fg)]"
                      : numeric ? "whitespace-nowrap px-2.5 text-right tabular-nums text-[var(--fg-muted)]" : "px-2.5 break-normal [overflow-wrap:break-word] tabular-nums text-[var(--fg-muted)]"
                  }`}>
                  <span>{cell}</span>
                  {index === 0 && props.badge ? (
                    <span className="inline-flex shrink-0 items-center rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">{props.badge}</span>
                  ) : null}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    );
  },
});

export const DataTable = defineComponent({
  name: "DataTable",
  description:
    "Sortable, filterable table of TableRow children (title, columns[], rows[], optional $selected). Use for CSV or structured grids.",
  props: z.object({
    title: z.string(),
    columns: z.array(z.string()),
    rows: z.array(TableRow.ref),
    selected: reactive(z.string().optional()),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const host = useFormaHost();
    const fr = host?.lang === "fr";
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [entries, setEntries] = useState<TableRowEntry[]>([]);
    const [sort, setSort] = useState<SortState>(null);
    const [query, setQuery] = useState("");
    const [localSelected, setLocalSelected] = useState("");
    const setFieldRef = useRef(field.setValue);
    const bodyRef = useRef<HTMLDivElement | null>(null);
    useLayoutEffect(() => { setFieldRef.current = field.setValue; }, [field.setValue]);

    const columns = useMemo(
      () => (Array.isArray(props.columns) ? props.columns : []).filter((c): c is string => typeof c === "string"),
      [props.columns],
    );
    const colCount = Math.max(columns.length, 1);
    const template = useMemo(() => columnTemplate(colCount), [colCount]);
    const minWidth = tableMinWidth(colCount);
    const rowGroupStyle = minWidth !== undefined ? { minWidth: `${minWidth}px` } : undefined;
    const numericCols = useMemo(() => detectNumericColumns(columns, entries), [columns, entries]);

    const registerRow = useCallback((entry: TableRowEntry) => {
      setEntries((prev) => {
        const idx = prev.findIndex((item) => item.id === entry.id);
        const current = prev[idx];
        if (idx < 0) return [...prev, entry];
        if (current && current.badge === entry.badge && current.cells.length === entry.cells.length && current.cells.every((c, i) => c === entry.cells[i])) {
          return prev;
        }
        const next = prev.slice();
        next[idx] = entry;
        return next;
      });
    }, []);
    const removeRow = useCallback((id: string) => {
      setEntries((prev) => (prev.some((item) => item.id === id) ? prev.filter((item) => item.id !== id) : prev));
    }, []);

    const hasBoundSelected = props.selected !== undefined;
    const selectedId = hasBoundSelected ? (typeof field.value === "string" ? field.value : "") : localSelected;
    const select = useCallback((id: string, onSelect?: ActionValue) => {
      if (hasBoundSelected) setFieldRef.current(id);
      else setLocalSelected(id);
      if (onSelect) void triggerAction(`Selected ${id}`, formName, onSelect);
    }, [hasBoundSelected, triggerAction, formName]);

    const trimmedQuery = query.trim().toLowerCase();
    const visibleIds = useMemo(() => {
      if (!trimmedQuery) return null;
      const set = new Set<string>();
      for (const row of entries) {
        if (row.cells.some((c) => c.toLowerCase().includes(trimmedQuery)) || (row.badge?.toLowerCase().includes(trimmedQuery) ?? false)) {
          set.add(row.id);
        }
      }
      return set;
    }, [entries, trimmedQuery]);

    const orderedIds = useMemo(() => {
      if (!sort) return entries.map((e) => e.id);
      const factor = sort.dir === "asc" ? 1 : -1;
      return entries
        .map((row, index) => ({ row, index }))
        .sort((a, b) => compareCells(a.row.cells[sort.col] ?? "", b.row.cells[sort.col] ?? "") * factor || a.index - b.index)
        .map((item) => item.row.id);
    }, [entries, sort]);

    const flipKey = `${orderedIds.join("|")}::${visibleIds ? Array.from(visibleIds).join(",") : "*"}`;
    useListFlip(bodyRef, flipKey, "[data-row-id]", "rowId", 320);

    const cycleSort = (col: number) => {
      setSort((prev) => (!prev || prev.col !== col ? { col, dir: "asc" } : prev.dir === "asc" ? { col, dir: "desc" } : null));
    };

    const value = useMemo<DataTableState>(
      () => ({ template, numericCols, visibleIds, orderedIds, selectedId, select, registerRow, removeRow }),
      [template, numericCols, visibleIds, orderedIds, selectedId, select, registerRow, removeRow],
    );

    const showFilter = entries.length >= 5 || trimmedQuery.length > 0;
    const shownCount = visibleIds ? visibleIds.size : entries.length;
    const isEmpty = shownCount === 0 && entries.length > 0;
    const showFilterCount = trimmedQuery.length > 0;
    const filterPresent = usePanelPresence(showFilter, 220);
    const countPresent = usePanelPresence(showFilterCount, 180);
    const countLabel = `${shownCount}/${entries.length}`;
    const lastCountRef = useRef(countLabel);
    if (showFilterCount) lastCountRef.current = countLabel;
    const shownCountLabel = showFilterCount ? countLabel : lastCountRef.current;

    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title} data-testid="forma-data-table" className={`forma-reveal flex flex-col gap-2 ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <h3 className="truncate font-[family-name:var(--font-display)] text-[14px] font-semibold tracking-[-0.015em] text-[var(--fg)]">{props.title}</h3>
            {countPresent ? (
              <span
                aria-hidden={!showFilterCount || undefined}
                className={`shrink-0 text-[12px] font-medium tabular-nums text-[var(--fg-muted)] transition-[opacity,transform] duration-[180ms] ease-[var(--ease-tactile)] motion-reduce:transition-none ${showFilterCount ? "opacity-100 scale-100" : "opacity-0 scale-95"}`}
              >
                <LiquidValue text={shownCountLabel} />
              </span>
            ) : null}
          </div>
          {filterPresent ? (
            <div
              data-open={showFilter ? "true" : "false"}
              aria-hidden={!showFilter || undefined}
              inert={!showFilter || undefined}
              className={`shrink-0 transition-[opacity,transform] duration-[220ms] ease-[var(--ease-morph)] motion-reduce:transition-none ${showFilter ? "opacity-100 translate-x-0 scale-100" : "pointer-events-none opacity-0 translate-x-1 scale-95"}`}
            >
              <label className="relative flex items-center">
                <Search size={12} aria-hidden="true" className="pointer-events-none absolute left-2.5 text-[var(--fg-muted)]" />
                <input
                  type="search"
                  value={query}
                  tabIndex={showFilter ? 0 : -1}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  placeholder={fr ? "Filtrer…" : "Filter…"}
                  aria-label={fr ? `Filtrer ${props.title}` : `Filter ${props.title}`}
                  className="forma-field-flat min-h-8 max-[639px]:min-h-11 w-36 rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] pl-7 pr-2.5 text-[12px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] [@media(pointer:coarse)]:min-h-11"
                />
              </label>
            </div>
          ) : null}
        </div>
        <div role="grid" aria-label={props.title} className="overflow-x-auto rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
          <div role="rowgroup" style={rowGroupStyle} className="w-full min-w-full">
            <div role="row" style={{ gridTemplateColumns: template }} className="grid border-b border-[color:var(--line)] bg-[var(--surface-alt)]">
              {columns.map((col, idx) => {
                const active = sort?.col === idx;
                const numeric = numericCols[idx] === true;
                const arrow = (
                  <ArrowUp size={11} aria-hidden="true" className={`shrink-0 overflow-hidden transition-[width,transform,opacity] duration-200 ease-[var(--ease-morph)] motion-reduce:transition-none ${active ? (sort.dir === "desc" ? "w-[11px] opacity-100 scale-100 rotate-180" : "w-[11px] opacity-100 scale-100 rotate-0") : "w-0 opacity-0 scale-75"}`} />
                );
                return (
                  <div key={`${col}-${idx}`} role="columnheader" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className="min-w-0">
                    <button type="button" onClick={() => cycleSort(idx)}
                      className={`forma-press forma-focus-glow inline-flex min-h-9 max-[639px]:min-h-11 w-full cursor-pointer items-center py-2 text-[12px] font-semibold tracking-[-0.01em] transition-colors duration-150 motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11 ${
                        active ? "gap-1" : "gap-0"
                      } ${
                        idx === 0 ? "pl-3.5 pr-2.5 text-left" : numeric ? "justify-end px-2.5 text-right" : "px-2.5 text-left"
                      } ${active ? "text-[var(--fg)]" : "text-[var(--fg-muted)] [@media(hover:hover)]:hover:text-[var(--fg)]"}`}>
                      {numeric ? arrow : null}
                      <span className="truncate">{col}</span>
                      {!numeric ? arrow : null}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          <DataTableContext.Provider value={value}>
            <div ref={bodyRef} role="rowgroup" style={rowGroupStyle} className="-mb-px flex w-full min-w-full flex-col">
              {renderNode(props.rows ?? [])}
              <div
                data-open={isEmpty ? "true" : "false"}
                aria-hidden={!isEmpty || undefined}
                inert={!isEmpty || undefined}
                className="forma-liquid-expand"
                style={{ order: orderedIds.length + 1 }}
              >
                <div className="forma-liquid-inner">
                  <p role={isEmpty ? "status" : undefined} className="m-0 px-3.5 py-4 text-[13px] text-[var(--fg-muted)]">
                    {fr ? "Aucun résultat." : "No matching rows."}
                  </p>
                </div>
              </div>
            </div>
          </DataTableContext.Provider>
        </div>
      </section>
    );
  },
});

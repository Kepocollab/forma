import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Search } from "lucide-react";
import { action, defineComponent, reactive, useFormName, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import type { ActionValue } from "../../types";

interface TableRowEntry { id: string; cells: string[]; badge?: string; onSelect?: ActionValue }
type SortState = { col: number; dir: "asc" | "desc" } | null;

interface DataTableState {
  template: string;
  visibleIds: ReadonlySet<string> | null;
  orderedIds: readonly string[];
  selectedId: string;
  select: (id: string, onSelect?: ActionValue) => void;
  registerRow: (entry: TableRowEntry) => void;
  removeRow: (id: string) => void;
}

const DataTableContext = createContext<DataTableState | null>(null);
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const NUM_RE = /^([+−-]?)([$€£¥]?)\s*((?:\d{1,3}(?:[\s\u00a0\u202f,]\d{3})+|\d+)(?:[.,]\d+)?)\s*([%€£¥$a-zA-Zµ/°]*)$/;

function parseSortNumber(raw: string): number | null {
  const clean = raw.trim();
  if (!clean || clean.length > 64) return null;
  const m = NUM_RE.exec(clean);
  if (!m) return null;
  let numPart = (m[3] ?? "").replace(/[\s\u00a0\u202f]/g, "");
  if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(numPart)) numPart = numPart.replace(/,/g, "");
  else if (numPart.includes(",") && numPart.includes(".")) numPart = numPart.replace(/\./g, "").replace(",", ".");
  else numPart = numPart.replace(",", ".");
  const value = Number(`${(m[1] ?? "").replace("−", "-")}${numPart}`);
  return Number.isFinite(value) ? value : null;
}

function compareCells(a: string, b: string): number {
  const left = a.trim();
  const right = b.trim();
  if (!left || !right) return Number(!left) - Number(!right);
  const na = parseSortNumber(left);
  const nb = parseSortNumber(right);
  if (na !== null && nb !== null) return na - nb;
  return collator.compare(left, right);
}

function columnTemplate(count: number): string {
  if (count <= 1) return "minmax(0, 1fr)";
  if (count === 2) return "minmax(0, 1fr) minmax(0, 1.35fr)";
  return `minmax(0, 1.65fr) repeat(${count - 1}, minmax(0, 1fr))`;
}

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

    if (ctx && ctx.visibleIds !== null && !ctx.visibleIds.has(id)) return null;
    const selected = ctx?.selectedId === id;
    const orderIdx = ctx ? ctx.orderedIds.indexOf(id) : -1;
    const template = ctx?.template ?? columnTemplate(Math.max(cells.length, 1));

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        type="button"
        aria-pressed={ctx ? selected : undefined}
        data-row-id={id}
        data-selected={selected ? "true" : "false"}
        data-source-ref={props.sourceRef || undefined}
        style={{ gridTemplateColumns: template, order: orderIdx >= 0 ? orderIdx : undefined }}
        onClick={(event) => {
          ctx?.select(id, props.onSelect);
          if (props.sourceRef && host?.context?.provenanceByRef[props.sourceRef]) {
            host.context.inspectProvenance(props.sourceRef, event.currentTarget);
          }
        }}
        className={`forma-row-hover forma-focus-glow relative grid min-h-11 w-full cursor-pointer items-center border-b border-[color:var(--line)] text-left transition-colors duration-[180ms] ${
          selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"
        }`}
      >
        {selected ? <span aria-hidden="true" className="absolute inset-y-2.5 left-1 w-[3px] rounded-full bg-[var(--signal)]" /> : null}
        {cells.map((cell, index) => (
          <span
            key={index}
            className={`min-w-0 px-3 py-2.5 text-[13px] leading-5 [overflow-wrap:anywhere] ${
              index === 0 ? "flex flex-wrap items-center gap-1.5 pl-3.5 font-medium text-[var(--fg)]" : "tabular-nums text-[var(--fg-muted)]"
            }`}
          >
            <span>{cell}</span>
            {index === 0 && props.badge ? (
              <span className="inline-flex shrink-0 items-center rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-2 py-0.5 text-[11px] font-medium leading-3 text-[var(--fg-muted)]">
                {props.badge}
              </span>
            ) : null}
          </span>
        ))}
      </button>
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
    useLayoutEffect(() => { setFieldRef.current = field.setValue; }, [field.setValue]);

    const columns = useMemo(
      () => (Array.isArray(props.columns) ? props.columns : []).filter((c): c is string => typeof c === "string"),
      [props.columns],
    );
    const template = useMemo(() => columnTemplate(Math.max(columns.length, 1)), [columns.length]);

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

    const cycleSort = (col: number) => {
      setSort((prev) => (!prev || prev.col !== col ? { col, dir: "asc" } : prev.dir === "asc" ? { col, dir: "desc" } : null));
    };

    const value = useMemo<DataTableState>(
      () => ({ template, visibleIds, orderedIds, selectedId, select, registerRow, removeRow }),
      [template, visibleIds, orderedIds, selectedId, select, registerRow, removeRow],
    );

    const showFilter = entries.length >= 5 || trimmedQuery.length > 0;
    const shownCount = visibleIds ? visibleIds.size : entries.length;

    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title} data-testid="forma-data-table" className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h3 className="truncate font-[family-name:var(--font-display)] text-[14px] font-semibold tracking-[-0.015em] text-[var(--fg)]">{props.title}</h3>
            <span className="shrink-0 text-[12px] font-medium tabular-nums text-[var(--fg-muted)]">{`${shownCount} ${fr ? (shownCount > 1 ? "lignes" : "ligne") : (shownCount > 1 ? "rows" : "row")}`}</span>
          </div>
          {showFilter ? (
            <label className="relative flex items-center">
              <Search size={13} aria-hidden="true" className="pointer-events-none absolute left-2.5 text-[var(--fg-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder={fr ? "Filtrer…" : "Filter…"}
                aria-label={fr ? `Filtrer ${props.title}` : `Filter ${props.title}`}
                className="forma-field-flat min-h-9 w-44 rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] pl-8 pr-3 text-[12px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]"
              />
            </label>
          ) : null}
        </div>
        <div className="overflow-x-auto rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
          <div role="row" style={{ gridTemplateColumns: template }} className="grid min-w-[20rem] border-b border-[color:var(--line)] bg-[var(--surface-alt)]">
            {columns.map((col, idx) => {
              const active = sort?.col === idx;
              return (
                <button
                  key={`${col}-${idx}`}
                  type="button"
                  onClick={() => cycleSort(idx)}
                  aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  className={`forma-focus-glow inline-flex min-h-10 cursor-pointer items-center gap-1.5 px-3 py-2 text-left text-[12px] font-semibold tracking-[-0.01em] transition-colors duration-150 ${
                    idx === 0 ? "pl-3.5" : ""
                  } ${active ? "text-[var(--fg)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}
                >
                  <span className="truncate">{col}</span>
                  <ArrowUp size={12} aria-hidden="true" className={`shrink-0 transition-[transform,opacity] duration-200 ${active ? "opacity-100" : "opacity-0"} ${active && sort.dir === "desc" ? "rotate-180" : ""}`} />
                </button>
              );
            })}
          </div>
          <DataTableContext.Provider value={value}>
            <div className="-mb-px flex min-w-[20rem] flex-col">
              {renderNode(props.rows ?? [])}
              {shownCount === 0 && entries.length > 0 ? (
                <p className="m-0 px-3.5 py-4 text-[13px] text-[var(--fg-muted)]">{fr ? "Aucun résultat." : "No matching rows."}</p>
              ) : null}
            </div>
          </DataTableContext.Provider>
        </div>
      </section>
    );
  },
});

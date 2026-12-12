import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useGetFieldValue, useSetFieldValue, useStateField } from "@openuidev/react-lang";
import { useTravelLens } from "@/hooks/useTravelLens";
import { z } from "zod";
import { CompletionCount } from "./CompletionCount";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { CustomTimelineRow, TimelineAddForm } from "./TimelineEditor";
import { TimelineItem } from "./TimelineRow";
import { TimelineBrush } from "./TimelineBrush";
import { timelineMatches, timelineScale } from "./timelineScale";
import {
  parseTimelineStored,
  TimelineContext,
  type CustomTimelineItem,
  type TimelineEntry,
  type TimelineState,
} from "./timelineContext";

export { TimelineItem };

function upsertItem(list: TimelineEntry[], entry: TimelineEntry): TimelineEntry[] {
  const index = list.findIndex((item) => item.id === entry.id);
  const current = list[index];
  if (index < 0) return [...list, entry];
  if (current && current.phase === entry.phase && current.window === entry.window && current.done === entry.done) return list;
  const next = list.slice();
  next[index] = entry;
  return next;
}

export const TimelineBoard = defineComponent({
  name: "TimelineBoard",
  description:
    'A calm phased timeline of TimelineItem milestones with a live "X / Y done" counter and segmented phase filter pills. Bind filter to a $variable; "All" shows every phase.',
  props: z.object({
    title: z.string(),
    filter: reactive(z.string()),
    items: z.array(TimelineItem.ref),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const field = useStateField("filter", props.filter);
    const getField = useGetFieldValue();
    const setFieldValue = useSetFieldValue();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [entries, setEntries] = useState<TimelineEntry[]>([]);
    const [customItems, setCustomItems] = useState<CustomTimelineItem[]>([]);
    const [renamed, setRenamed] = useState<Record<string, string>>({});
    const [ready, setReady] = useState(false);
    const [filter, setFilter] = useState<{ signature: string; period: number } | null>(null);
    const [adding, setAdding] = useState(false);
    const storageKey = `timeline:${props.title}`;
    const hydratedKey = useRef("");
    const dirty = useRef(false);

    // Render-time read: <Renderer> fills initialState in a parent effect
    // (child effects run first) and getField never changes identity, so
    // keying hydration on [storedRaw] is what catches the populated store.
    const storedRaw = getField(undefined, storageKey);
    useEffect(() => {
      if (hydratedKey.current !== storageKey) {
        dirty.current = false;
        hydratedKey.current = storageKey;
      }
      if (dirty.current) return;
      const stored = parseTimelineStored(storedRaw);
      setCustomItems(stored.customItems);
      setRenamed(stored.renamed);
      setReady(true);
    }, [storedRaw, storageKey]);
    useEffect(() => {
      if (!ready || !dirty.current || hydratedKey.current !== storageKey) return;
      setFieldValue(undefined, "TimelineBoard", storageKey, { customItems, renamed }, true);
    }, [customItems, renamed, ready, setFieldValue, storageKey]);

    const registerItem = useCallback((entry: TimelineEntry) => {
      setEntries((prev) => upsertItem(prev, entry));
    }, []);
    const removeItem = useCallback((id: string) => {
      setEntries((prev) =>
        prev.some((entry) => entry.id === id) ? prev.filter((entry) => entry.id !== id) : prev,
      );
    }, []);
    const rename = useCallback((id: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      dirty.current = true;
      setCustomItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, title: clean } : item)),
      );
      setRenamed((prev) => ({ ...prev, [id]: clean }));
    }, []);
    const toggleCustom = useCallback((id: string) => {
      dirty.current = true;
      setCustomItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item)),
      );
    }, []);
    const addCustom = useCallback((input: { title: string; phase: string; window: string }) => {
      dirty.current = true;
      setFilter(null);
      setCustomItems((prev) => [
        ...prev,
        {
          id: `custom-${Date.now().toString(36)}-${prev.length}`,
          phase: input.phase,
          title: input.title,
          window: input.window,
          note: "",
          done: false,
        },
      ]);
    }, []);

    const phases = useMemo(() => {
      const next: string[] = [];
      const add = (phase: string) => {
        if (phase !== "All" && !next.includes(phase)) next.push(phase);
      };
      for (const entry of entries) add(entry.phase);
      for (const item of customItems) add(item.phase);
      return next;
    }, [entries, customItems]);
    const options = useMemo(() => ["All", ...phases], [phases]);
    const rawFilter = typeof field.value === "string" ? field.value : "";
    const activeFilter = options.includes(rawFilter) ? rawFilter : "All";
    const lens = useTravelLens(activeFilter, options.join("|"));
    const doneCount = useMemo(
      () =>
        entries.reduce((count, entry) => count + (entry.done ? 1 : 0), 0) +
        customItems.reduce((count, item) => count + (item.done ? 1 : 0), 0),
      [entries, customItems],
    );
    const totalCount = entries.length + customItems.length;
    const scale = useMemo(() => timelineScale([...entries, ...customItems].filter(
      item => activeFilter === "All" || item.phase === activeFilter,
    )), [entries, customItems, activeFilter]);
    const period = scale && filter?.signature === scale.signature ? filter.period : null;
    const matching = useMemo(() => scale && period !== null ? timelineMatches(scale, period) : null, [scale, period]);
    const visibleCustom = customItems.filter(
      item => (activeFilter === "All" || item.phase === activeFilter) && (!matching || matching.has(item.id)),
    );
    const value: TimelineState = useMemo(
      () => ({ activeFilter, matching, entries, customItems, registerItem, removeItem, renamed, rename }),
      [activeFilter, matching, entries, customItems, registerItem, removeItem, renamed, rename],
    );
    // Gentle rows entrance only when the visible set changes (filter/patch) — never on unrelated re-renders.
    const [rowsEntering, setRowsEntering] = useState(false);
    const rowsSignatureRef = useRef<{ signature: string; populated: boolean }>({ signature: "", populated: false });
    const visibleIds = [...entries.filter((entry) => activeFilter === "All" || entry.phase === activeFilter).map((entry) => entry.id), ...customItems.filter(item => activeFilter === "All" || item.phase === activeFilter).map(item => item.id)];
    const visibleSignature = `${activeFilter}:${visibleIds.join(",")}`;
    useLayoutEffect(() => {
      const gate = rowsSignatureRef.current;
      if (gate.signature === visibleSignature) return;
      const shouldAnimate = gate.populated;
      gate.signature = visibleSignature;
      if (visibleSignature.split(":").slice(1).join(":").length > 0) gate.populated = true;
      if (!shouldAnimate) return;
      setRowsEntering(true);
      const timer = window.setTimeout(() => setRowsEntering(false), 220);
      return () => window.clearTimeout(timer);
    }, [visibleSignature]);

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title}
        className={`forma-reveal flex flex-col gap-3 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="min-w-0 truncate text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
                {props.title}
              </h3>
              <CompletionCount done={doneCount} total={totalCount} />
              <button
                type="button"
                onClick={() => setAdding((prev) => !prev)}
                className="forma-press h-7 shrink-0 cursor-pointer rounded-full bg-[var(--surface-alt)] px-2.5 text-[13px] font-medium leading-4 text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
              >
                + Add
              </button>
            </div>
            <div
              ref={lens.containerRef}
              role="radiogroup"
              aria-label="Filter by phase"
              className="forma-lens-group relative flex flex-wrap gap-1 rounded-full bg-[var(--surface-alt)] p-1"
            >
              {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} /> : null}
              {options.map((option) => {
                const active = option === activeFilter;
                return (
                  <button
                    key={option}
                    ref={lens.setItemRef(option)}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => { setFilter(null); field.setValue(option); }}
                    className={`forma-press relative z-10 cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-medium leading-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] ${
                      active
                        ? lens.lensStyle
                          ? "text-[var(--fg)]"
                          : "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]"
                        : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="forma-liquid-expand" data-open={adding ? "true" : "false"} aria-hidden={!adding} inert={!adding}>
            <div className={adding ? "forma-liquid-inner mt-2" : "forma-liquid-inner"}>
              <TimelineAddForm
                open={adding}
                phases={phases}
                onAdd={(item) => {
                  addCustom(item);
                  setAdding(false);
                }}
                onClose={() => setAdding(false)}
              />
            </div>
          </div>
        </div>
        {scale && <TimelineBrush key={scale.signature} model={scale} period={period} onChange={next => {
          if (next !== period) setFilter(next === null ? null : { signature: scale.signature, period: next });
        }} />}
        <div data-board-list="" className="overflow-hidden rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)]">
          <div className={`min-h-[168px] divide-y divide-[color:var(--line)]${rowsEntering ? " forma-home-in" : ""}`} style={rowsEntering ? { animationDuration: "200ms", animationTimingFunction: "cubic-bezier(0.22,1,0.36,1)" } : undefined}>
            <TimelineContext.Provider value={value}>
              {renderNode(props.items ?? [])}
              {visibleCustom.map((item) => (
                <CustomTimelineRow
                  key={item.id}
                  item={renamed[item.id] ? { ...item, title: renamed[item.id] ?? item.title } : item}
                  onToggle={() => toggleCustom(item.id)}
                  onRename={(title) => rename(item.id, title)}
                />
              ))}
            </TimelineContext.Provider>
          </div>
        </div>
      </section>
    );
  },
});

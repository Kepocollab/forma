import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useGetFieldValue, useSetFieldValue, useStateField } from "@openuidev/react-lang";
import { useTravelLens } from "@/hooks/useTravelLens";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { CustomTimelineRow, TimelineAddForm } from "./TimelineEditor";
import { TimelineItem } from "./TimelineRow";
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
  if (current && current.phase === entry.phase && current.done === entry.done) return list;
  const next = list.slice();
  next[index] = entry;
  return next;
}

/** Rolls only when the count changes after first mount — never on plain re-renders. */
function RollingCount({ value }: { value: number }) {
  const prevRef = useRef<number | null>(null);
  const roll = prevRef.current !== null && prevRef.current !== value;
  prevRef.current = value;
  return <span className="forma-mask-clip"><span key={value} className={roll ? "forma-mask-roll" : undefined}>{value}</span></span>;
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
      setCustomItems((prev) => [
        ...prev,
        {
          id: `custom-${Date.now().toString(36)}-${prev.length}`,
          phase: input.phase,
          title: input.title,
          window: input.window,
          note: "Added by you",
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
    const settled = totalCount > 0 && doneCount === totalCount;
    const progressRatio = totalCount > 0 ? doneCount / totalCount : 0;
    const visibleCustom = customItems.filter(
      (item) => activeFilter === "All" || item.phase === activeFilter,
    );
    const value: TimelineState = useMemo(
      () => ({ activeFilter, entries, customItems, registerItem, removeItem, renamed, rename }),
      [activeFilter, entries, customItems, registerItem, removeItem, renamed, rename],
    );
    // Gentle rows entrance only when the visible set changes (filter/patch) — never on unrelated re-renders.
    const [rowsEntering, setRowsEntering] = useState(false);
    const rowsSignatureRef = useRef<{ signature: string; populated: boolean }>({ signature: "", populated: false });
    const visibleIds = [...entries.filter((entry) => activeFilter === "All" || entry.phase === activeFilter).map((entry) => entry.id), ...visibleCustom.map((item) => item.id)];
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
        className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="min-w-0 truncate text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
                {props.title}
              </h3>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium leading-4 tabular-nums ${
                  settled
                    ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                    : "bg-[var(--surface-alt)] text-[var(--fg-muted)]"
                }`}
              >
                <RollingCount value={doneCount} /> / {totalCount} done
              </span>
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
                    onClick={() => field.setValue(option)}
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
        <div aria-hidden="true" className="mt-2 mb-3 h-[2px] overflow-hidden rounded-full bg-[var(--line)]">
          <span className="block h-full rounded-full origin-left bg-[var(--positive)] transition-transform duration-[280ms] ease-[cubic-bezier(0.45,0,0.15,1)] motion-reduce:transition-none" style={{ transform: `scaleX(${progressRatio})` }}>
            <span key={doneCount} className="forma-progress-sheen block h-full w-full" />
          </span>
        </div>
        <div className="overflow-hidden rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)]">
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

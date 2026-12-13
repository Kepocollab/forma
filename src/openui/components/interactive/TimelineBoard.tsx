import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useTravelLens } from "@/hooks/useTravelLens";
import { z } from "zod";
import { CompletionCount } from "./CompletionCount";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { CustomTimelineRow, TimelineAddForm } from "./TimelineEditor";
import { TimelineItem } from "./TimelineRow";
import { TimelineBrush } from "./TimelineBrush";
import { useImmediateInstrumentField } from "./useImmediateInstrumentField";
import { timelineMatches, timelineScale } from "./timelineScale";
import { timelineCopy, useTimelineLanguage } from "./TimelineCopy";
import { useFormaHost } from "../../hostContext";
import {
  parseTimelineStored,
  TimelineContext,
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
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [entries, setEntries] = useState<TimelineEntry[]>([]);
    const [filter, setFilter] = useState<{ signature: string; period: number } | null>(null);
    const [adding, setAdding] = useState(false);
    const [readOnlyPhase, setReadOnlyPhase] = useState<string>();
    const addButton = useRef<HTMLButtonElement>(null);
    const lang = useTimelineLanguage();
    const words = timelineCopy[lang];
    const readOnly = Boolean(useFormaHost()?.readOnly);
    const editorOpen = adding && !readOnly;
    const { value: { customItems, renamed }, edit, canEdit } =
      useImmediateInstrumentField("TimelineBoard", `timeline:${props.title}`, bind["data-openui-source"], parseTimelineStored);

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
      edit(stored => ({
        customItems: stored.customItems.map(item => item.id === id ? { ...item, title: clean } : item),
        renamed: { ...stored.renamed, [id]: clean },
      }));
    }, [edit]);
    const toggleCustom = useCallback((id: string) => {
      edit(stored => stored.customItems.some(item => item.id === id) ? {
        ...stored, customItems: stored.customItems.map(item => item.id === id ? { ...item, done: !item.done } : item),
      } : stored);
    }, [edit]);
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
    const requested = readOnly ? readOnlyPhase ?? rawFilter : rawFilter;
    const activeFilter = options.includes(requested) ? requested : "All";
    const lens = useTravelLens(activeFilter, JSON.stringify([lang, options]));
    function choosePhase(phase: string) {
      if (phase === activeFilter) return;
      if (readOnly) setReadOnlyPhase(phase);
      else if (canEdit()) field.setValue(phase);
      else return;
      setFilter(null);
    }
    function filterKeys(event: KeyboardEvent<HTMLDivElement>) {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
      const current = controls.indexOf(event.target as HTMLButtonElement);
      if (current < 0) return;
      event.preventDefault();
      event.stopPropagation();
      const reverse = event.key === "ArrowUp" || event.key === "ArrowLeft";
      const i = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
        : (current + (reverse ? -1 : 1) + options.length) % options.length;
      const phase = options[i];
      if (phase !== undefined) {
        choosePhase(phase);
        controls[i]?.focus();
      }
    }
    const closeEditor = () => {
      setAdding(false);
      addButton.current?.focus({ preventScroll: true });
    };
    function addCustom(input: { title: string; phase: string; window: string }) {
      const saved = edit(stored => ({ ...stored, customItems: [...stored.customItems, {
        id: `custom-${Date.now().toString(36)}-${stored.customItems.length}`,
        ...input, note: "", done: false,
      }] }));
      if (!saved) return false;
      // An intentionally added row must be visible, even if its phase differs
      // from the currently open filter. Do not alter the saved dates.
      if (activeFilter !== "All" && activeFilter !== input.phase) field.setValue(input.phase);
      setFilter(null);
      closeEditor();
      return true;
    }
    const doneCount = useMemo(
      () =>
        entries.reduce((count, entry) => count + (entry.done ? 1 : 0), 0) +
        customItems.reduce((count, item) => count + (item.done ? 1 : 0), 0),
      [entries, customItems],
    );
    const totalCount = entries.length + customItems.length;
    const phaseRows = useMemo(() => [...entries, ...customItems].filter(
      item => activeFilter === "All" || item.phase === activeFilter,
    ), [entries, customItems, activeFilter]);
    // An unplaced milestone belongs to the list, not to an invented place on
    // the axis. Other supplied formats still go through the strict scale.
    const scale = useMemo(() => timelineScale(phaseRows.filter(item => item.window.trim() !== "")), [phaseRows]);
    const period = scale && filter?.signature === scale.signature ? filter.period : null;
    const matching = useMemo(() => scale && period !== null ? timelineMatches(scale, period) : null, [scale, period]);
    const visible = phaseRows.filter(item => !matching || matching.has(item.id));
    const filteredDone = visible.reduce((count, item) => count + (item.done ? 1 : 0), 0);
    const filteredTotal = visible.length;
    const pct = filteredTotal > 0 ? Math.round((filteredDone / filteredTotal) * 100) : 0;
    const complete = filteredTotal > 0 && filteredDone === filteredTotal;
    const visibleCustom = customItems.filter(
      item => (activeFilter === "All" || item.phase === activeFilter) && (!matching || matching.has(item.id)),
    );
    const value: TimelineState = useMemo(
      () => ({ activeFilter, matching, entries, customItems, registerItem, removeItem, renamed, rename }),
      [activeFilter, matching, entries, customItems, registerItem, removeItem, renamed, rename],
    );
    // 2-pass READ-then-WRITE FLIP across visible milestone rows when filtered/reordered.
    const listRef = useRef<HTMLDivElement>(null);
    const prevTops = useRef(new Map<string, number>());
    const flipAnims = useRef(new Map<string, Animation>());
    useEffect(() => () => { flipAnims.current.forEach((a) => a.cancel()); flipAnims.current.clear(); }, []);
    useLayoutEffect(() => {
      const list = listRef.current;
      if (!list) return;
      const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      const nextTops = new Map<string, number>();
      const moves: Array<{ key: string; row: HTMLElement; dy: number }> = [];
      let idx = 0;
      for (const row of list.querySelectorAll<HTMLElement>(".forma-wave-row")) {
        const key = row.querySelector(".forma-strike-text")?.textContent?.trim() || String(idx);
        idx += 1;
        const top = row.offsetTop;
        nextTops.set(key, top);
        if (reduce) continue;
        const oldTop = prevTops.current.get(key);
        if (oldTop === undefined) continue;
        const dy = oldTop - top;
        if (Math.abs(dy) >= 2) moves.push({ key, row, dy });
      }
      prevTops.current = nextTops;
      for (const { key, row, dy } of moves) {
        if (typeof row.animate !== "function") continue;
        flipAnims.current.get(key)?.cancel();
        try {
          const anim = row.animate([{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }], { duration: 260, easing: "cubic-bezier(0.45, 0, 0.15, 1)" });
          flipAnims.current.set(key, anim);
        } catch { /* Ignore in JSDOM. */ }
      }
    });

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title}
        className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-col gap-2">
          <div className="fs-timeline-heading">
            <div>
              <h3>
                {props.title}
              </h3>
              <CompletionCount done={doneCount} total={totalCount} lang={lang} />
            </div>
            {!readOnly && <button
              ref={addButton}
              type="button"
              aria-label={words.addMilestone}
              aria-expanded={editorOpen}
              onClick={() => adding ? closeEditor() : setAdding(true)}
              className="forma-press forma-focus-glow min-h-11 shrink-0 cursor-pointer rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-3.5 text-[13px] font-medium leading-4 text-[var(--fg)]"
            >
              {"+ " + words.add}
            </button>}
          </div>
          <div aria-hidden="true" className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--surface-alt)]">
            <div className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-morph)] motion-reduce:transition-none" style={{ width: `${pct}%`, background: complete ? "var(--positive)" : "linear-gradient(90deg, var(--signal), var(--cyan))", boxShadow: pct > 0 ? `0 0 8px color-mix(in srgb, ${complete ? "var(--positive)" : "var(--signal)"} 45%, transparent)` : "none" }} />
          </div>
          <div className="forma-liquid-expand" data-open={editorOpen ? "true" : "false"} aria-hidden={!editorOpen} inert={!editorOpen}>
            <div className={editorOpen ? "forma-liquid-inner mt-2" : "forma-liquid-inner"}>
              <TimelineAddForm
                open={editorOpen}
                phases={phases}
                initialPhase={activeFilter === "All" ? phases[0] ?? "" : activeFilter}
                onAdd={addCustom}
                onClose={closeEditor}
              />
            </div>
          </div>
          {phases.length > 0 && <div
            ref={lens.containerRef}
            role="radiogroup"
            aria-label={words.filter}
            onKeyDown={filterKeys}
            className="forma-lens-group relative mt-1 flex w-fit max-w-full min-w-0 flex-wrap gap-1 rounded-[22px] bg-[var(--surface-alt)] p-1"
          >
            {lens.lensStyle && <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} />}
            {options.map((option) => {
              const active = option === activeFilter;
              const label = option === "All" ? words.all : option;
              return <button
                key={option}
                ref={lens.setItemRef(option)}
                type="button"
                role="radio"
                tabIndex={active ? 0 : -1}
                aria-checked={active}
                aria-label={option === "All" ? words.allPhases : undefined}
                onClick={() => choosePhase(option)}
                className={`forma-press forma-focus-glow relative z-10 min-h-11 max-w-full min-w-0 cursor-pointer rounded-[18px] px-3.5 py-2 text-left text-[13px] font-medium leading-4 [overflow-wrap:anywhere] ${active
                  ? lens.lensStyle ? "text-[var(--fg)]" : "bg-[var(--surface)] text-[var(--fg)]"
                  : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}
              >{label}</button>;
            })}
          </div>}
        </div>
        {scale && <TimelineBrush key={scale.signature} model={scale} period={period} onChange={next => {
          if (next !== period) setFilter(next === null ? null : { signature: scale.signature, period: next });
        }} />}
        <div data-board-list="" className="overflow-hidden rounded-[20px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)] [&_.forma-wave-row]:py-2">
          <div ref={listRef} className="divide-y divide-[color:var(--line)]">
            {visible.length === 0 && (totalCount > 0 || !props.items?.length) && <p className="m-0 px-3.5 py-2.5 text-[13px] leading-5 text-[var(--fg-muted)]">
              {totalCount === 0 ? words.empty : words.noMatch}
            </p>}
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

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { Check } from "lucide-react";
import { z } from "zod";
import {
  TimelineContext,
  useTimeline,
  type TimelineEntry,
  type TimelineState,
} from "./timelineContext";

function upsertItem(list: TimelineEntry[], entry: TimelineEntry): TimelineEntry[] {
  const index = list.findIndex((item) => item.id === entry.id);
  const current = list[index];
  if (index < 0) return [...list, entry];
  if (current && current.phase === entry.phase && current.done === entry.done) return list;
  const next = list.slice();
  next[index] = entry;
  return next;
}

export const TimelineItem = defineComponent({
  name: "TimelineItem",
  description:
    'One milestone inside TimelineBoard: phase, time window, title, optional note and its own boolean $variable. Clicking toggles done and writes back to $state. Hidden when the board filter names another phase. Do not use outside TimelineBoard.',
  props: z.object({
    id: z.string(),
    phase: z.string(),
    title: z.string(),
    window: z.string(),
    done: reactive(z.boolean()),
    note: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.done);
    const ctx = useTimeline();
    const done = field.value === true;
    const latest = useRef<TimelineEntry>({ id: props.id, phase: props.phase, done });
    latest.current = { id: props.id, phase: props.phase, done };
    const register = ctx?.registerItem;
    const remove = ctx?.removeItem;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      register?.(latest.current);
    }, [register, id, props.phase, done]);

    if (ctx && ctx.activeFilter !== "All" && ctx.activeFilter !== props.phase) return null;

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        type="button"
        role="checkbox"
        aria-checked={done}
        onClick={() => field.setValue(!done)}
        className="flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors duration-[180ms] hover:bg-[var(--surface-hover)] active:bg-[var(--surface-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
      >
        <span
          aria-hidden="true"
          className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color,color] duration-200 ${
            done
              ? "border-transparent bg-[var(--positive)] text-[var(--accent-fg)]"
              : "border-[color:var(--line-strong)] text-transparent"
          }`}
        >
          <Check className="h-3 w-3" strokeWidth={2.5} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[10.5px] font-medium leading-4 text-[var(--fg-muted)]">
              {props.phase}
            </span>
            <span className="text-[11.5px] leading-4 tabular-nums text-[var(--fg-muted)]">
              {props.window}
            </span>
          </span>
          <span
            className={`text-[13.5px] leading-5 transition-colors duration-200 ${
              done
                ? "text-[var(--fg-muted)] line-through decoration-[color:var(--line-strong)]"
                : "text-[var(--fg)]"
            }`}
          >
            {props.title}
          </span>
          {props.note ? (
            <span className="line-clamp-2 text-[12px] leading-4 text-[var(--fg-muted)]">{props.note}</span>
          ) : null}
        </span>
      </button>
    );
  },
});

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
    const [entries, setEntries] = useState<TimelineEntry[]>([]);
    const registerItem = useCallback((entry: TimelineEntry) => {
      setEntries((prev) => upsertItem(prev, entry));
    }, []);
    const removeItem = useCallback((id: string) => {
      setEntries((prev) =>
        prev.some((entry) => entry.id === id) ? prev.filter((entry) => entry.id !== id) : prev,
      );
    }, []);

    const phases = useMemo(() => {
      const next: string[] = [];
      for (const entry of entries) {
        if (entry.phase !== "All" && !next.includes(entry.phase)) next.push(entry.phase);
      }
      return next;
    }, [entries]);
    const options = useMemo(() => ["All", ...phases], [phases]);
    const rawFilter = typeof field.value === "string" ? field.value : "";
    const activeFilter = options.includes(rawFilter) ? rawFilter : "All";
    const doneCount = useMemo(
      () => entries.reduce((count, entry) => count + (entry.done ? 1 : 0), 0),
      [entries],
    );
    const totalCount = entries.length;
    const settled = totalCount > 0 && doneCount === totalCount;
    const value: TimelineState = useMemo(
      () => ({ activeFilter, entries, registerItem, removeItem }),
      [activeFilter, entries, registerItem, removeItem],
    );

    return (
      <section
        {...(bindSource ? bindSource() : {})}
        aria-label={props.title}
        className="forma-reveal flex flex-col gap-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="min-w-0 truncate text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
              {props.title}
            </h3>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium leading-4 tabular-nums ${
                settled
                  ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                  : "bg-[var(--surface-alt)] text-[var(--fg-muted)]"
              }`}
            >
              {doneCount} / {totalCount} done
            </span>
          </div>
          <div
            role="radiogroup"
            aria-label="Filter by phase"
            className="flex flex-wrap gap-1 rounded-full bg-[var(--surface-alt)] p-1"
          >
            {options.map((option) => {
              const active = option === activeFilter;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => field.setValue(option)}
                  className={`forma-press cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium leading-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] ${
                    active
                      ? "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        </div>
        <div className="overflow-hidden rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)]">
          <div className="divide-y divide-[color:var(--line)]">
            <TimelineContext.Provider value={value}>
              {renderNode(props.items ?? [])}
            </TimelineContext.Provider>
          </div>
        </div>
      </section>
    );
  },
});

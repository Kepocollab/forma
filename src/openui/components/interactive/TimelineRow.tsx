import { useLayoutEffect, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Check, Pencil } from "lucide-react";
import { z } from "zod";
import { InlineRename } from "./InlineRename";
import { useTimeline, type TimelineEntry } from "./timelineContext";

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
    const wave = useOpticalWave("positive");
    const done = field.value === true;
    const title = ctx?.renamed[props.id] ?? props.title;
    const [editing, setEditing] = useState(false);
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
      <div
        {...(bindSource ? bindSource() : {})}
        className="forma-wave-row group flex w-full items-start gap-3 px-3.5 py-3 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]"
      >
        {editing ? (
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span
              aria-hidden="true"
              className={`forma-check-glyph mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border ${
                done
                  ? "border-transparent bg-[var(--positive)] text-[var(--accent-fg)]"
                  : "border-[color:var(--line-strong)] text-transparent"
              }`}
            >
              <Check className="h-3 w-3" strokeWidth={2.5} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
                  {props.phase}
                </span>
                <span className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
                  {props.window}
                </span>
              </div>
              <InlineRename
                initial={title}
                ariaLabel={`Rename ${title}`}
                onCommit={(next) => {
                  ctx?.rename(props.id, next);
                  setEditing(false);
                }}
                onCancel={() => setEditing(false)}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            role="checkbox"
            aria-checked={done}
            onPointerDown={wave.onPointerDown}
            onClick={(event) => { wave.trigger(event, !done ? "positive" : "signal"); field.setValue(!done); }}
            className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
          >
            <span
              aria-hidden="true"
              className={`forma-check-glyph mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color,color] duration-200 ${
                done
                  ? "border-transparent bg-[var(--positive)] text-[var(--accent-fg)]"
                  : "border-[color:var(--line-strong)] text-transparent"
              }`}
            >
              <Check className="h-3 w-3" strokeWidth={2.5} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
                  {props.phase}
                </span>
                <span className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
                  {props.window}
                </span>
              </span>
              <span
                className={`text-[13px] leading-5 transition-colors duration-200 ${
                  done
                    ? "text-[var(--fg-muted)] line-through decoration-[color:var(--line-strong)]"
                    : "text-[var(--fg)]"
                }`}
              >
                {title}
              </span>
              {props.note ? (
                <span className="line-clamp-2 text-[12px] leading-4 text-[var(--fg-muted)]">
                  {props.note}
                </span>
              ) : null}
            </span>
          </button>
        )}
        <button
          type="button"
          aria-label={`Rename ${title}`}
          onClick={() => setEditing(true)}
          className="mt-0.5 shrink-0 cursor-pointer rounded-full p-1 text-[var(--fg-muted)] opacity-0 transition-opacity duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] group-hover:opacity-100"
        >
          <Pencil className="h-3 w-3" strokeWidth={2} />
        </button>
      </div>
    );
  },
});

import { useLayoutEffect, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Pencil } from "lucide-react";
import { z } from "zod";
import { CheckGlyph } from "./CheckGlyph";
import { InlineRename } from "./InlineRename";
import { useTimeline, type TimelineEntry } from "./timelineContext";

function shortNote(note: string | undefined): string | null {
  const clean = note?.trim() ?? "";
  return clean && clean.length <= 40 ? clean : null;
}

export const TimelineItem = defineComponent({
  name: "TimelineItem",
  description:
    'One milestone inside TimelineBoard: phase, time window, title, optional short note (<=40 chars, shown discreetly right; longer notes are omitted) and its own boolean $variable. Clicking toggles done and writes back to $state. Hidden when the board filter names another phase. Do not use outside TimelineBoard.',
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
    const noteText = shortNote(props.note);
    const [editing, setEditing] = useState(false);
    const latest = useRef<TimelineEntry>({ id: props.id, phase: props.phase, window: props.window, done });
    latest.current = { id: props.id, phase: props.phase, window: props.window, done };
    const register = ctx?.registerItem;
    const remove = ctx?.removeItem;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      register?.(latest.current);
    }, [register, id, props.phase, props.window, done]);

    if (ctx?.matching && !ctx.matching.has(id)) return null;
    if (ctx && ctx.activeFilter !== "All" && ctx.activeFilter !== props.phase) return null;

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="forma-wave-row forma-row-hover group flex w-full items-start gap-3 px-3.5 py-2.5 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]"
      >
        {editing ? (
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <CheckGlyph checked={done} shape="circle" className="mt-0.5" />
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
            <CheckGlyph checked={done} shape="circle" className="mt-0.5" />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
                  {props.phase}
                </span>
                <span className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
                  {props.window}
                </span>
              </span>
              <span className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                <span className={`min-w-0 flex-1 text-[13px] leading-5 transition-colors duration-200 ${done ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
                  <span data-done={done ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{title}</span>
                </span>
                {noteText ? (
                  <span title={noteText} className="text-[12px] leading-4 text-[var(--fg-muted)] sm:max-w-[45%] sm:shrink-0 sm:truncate sm:text-right">{noteText}</span>
                ) : null}
              </span>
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

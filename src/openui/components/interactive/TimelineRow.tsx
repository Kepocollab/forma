import { useLayoutEffect, useRef } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { z } from "zod";
import { CheckGlyph } from "./CheckGlyph";
import { InlineRename } from "./InlineRename";
import { useTimeline, type TimelineEntry } from "./timelineContext";
import { TimelineMeta } from "./TimelineEditor";
import { timelineCopy, useTimelineLanguage, useTimelineRename } from "./TimelineCopy";
import { useFormaHost } from "../../hostContext";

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
    const readOnly = Boolean(useFormaHost()?.readOnly);
    const rename = useTimelineRename();
    const lang = useTimelineLanguage();
    const renameLabel = timelineCopy[lang].rename + " " + title;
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
        className="forma-wave-row forma-row-hover group flex w-full min-w-0 items-center gap-2 px-3.5 py-2.5 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]"
      >
        {!readOnly && rename.editing ? (
          <div onKeyDownCapture={rename.keyDown} className="flex min-w-0 flex-1 items-start gap-3">
            <CheckGlyph checked={done} shape="circle" className="mt-0.5" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <TimelineMeta phase={props.phase} window={props.window} />
              <InlineRename
                initial={title}
                ariaLabel={renameLabel}
                onCommit={(next) => { ctx?.rename(props.id, next); rename.finish(); }}
                onCancel={rename.finish}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            role="checkbox"
            aria-checked={done}
            disabled={readOnly}
            onPointerDown={wave.onPointerDown}
            onClick={(event) => { wave.trigger(event, !done ? "positive" : "signal"); field.setValue(!done); }}
            className="forma-focus-glow flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 text-left disabled:cursor-default"
          >
            <CheckGlyph checked={done} shape="circle" className="mt-0.5" />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <TimelineMeta phase={props.phase} window={props.window} />
              <span className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                <span className={`min-w-0 flex-1 text-[13px] leading-5 [overflow-wrap:anywhere] transition-colors duration-200 ${done ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
                  <span data-done={done ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{title}</span>
                </span>
                {noteText ? (
                  <span title={noteText} className="text-[12px] leading-4 text-[var(--fg-muted)] [overflow-wrap:anywhere] sm:max-w-[45%] sm:shrink-0 sm:truncate sm:text-right">{noteText}</span>
                ) : null}
              </span>
            </span>
          </button>
        )}
        {!readOnly && <button ref={rename.button} type="button" aria-label={renameLabel}
          onClick={rename.start}
          className="forma-press forma-focus-glow shrink-0 cursor-pointer self-center whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12px] font-medium text-[var(--fg-muted)] opacity-0 transition-[opacity,color,background-color] duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:opacity-100 group-hover:opacity-100 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:opacity-100">
          {timelineCopy[lang].rename}
        </button>}
      </div>
    );
  },
});

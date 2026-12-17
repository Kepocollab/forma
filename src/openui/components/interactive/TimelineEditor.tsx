import { useEffect, useId, useRef, useState } from "react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Pencil } from "lucide-react";
import { CheckGlyph } from "./CheckGlyph";
import type { CustomTimelineItem } from "./timelineContext";
import { InlineRename } from "./InlineRename";
import { useFormaHost } from "../../hostContext";
import { renameTimelineClass, timelineCopy, useTimelineLanguage, useTimelineRename } from "./TimelineCopy";

const fieldClass =
  "min-h-11 w-full min-w-0 rounded-[9px] border border-[color:var(--line)] bg-[var(--surface)] px-2.5 py-1 text-base leading-5 text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--focus-ring-edge)] sm:min-h-9 sm:text-[14px]";

/** Compact Title / Phase / Window composer for user-added milestones. */
export function TimelineAddForm({
  phases,
  initialPhase = phases[0] ?? "",
  onAdd,
  onClose,
  open = true,
}: {
  phases: string[];
  initialPhase?: string;
  onAdd: (item: { title: string; phase: string; window: string }) => boolean;
  onClose: () => void;
  open?: boolean;
}) {
  const words = timelineCopy[useTimelineLanguage()];
  const [title, setTitle] = useState("");
  const [phase, setPhase] = useState(initialPhase);
  const phaseEditedRef = useRef(false);
  const [windowLabel, setWindowLabel] = useState("");
  const titleRef = useRef<HTMLInputElement | null>(null);
  const listId = `forma-timeline-phases-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  // Mirror the selected phase until the person enters a different value.
  useEffect(() => {
    if (open && !phaseEditedRef.current) setPhase(initialPhase);
  }, [open, initialPhase]);

  // Focus one frame after the liquid wrapper starts opening (1fr), never into
  // the collapsed form; cancelled on close/unmount (StrictMode-safe).
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    if (typeof requestAnimationFrame === "function") {
      raf = requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
    } else {
      titleRef.current?.focus({ preventScroll: true });
    }
    return () => { if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf); };
  }, [open]);

  const submit = () => {
    const clean = title.trim();
    if (!clean || !onAdd({ title: clean, phase: phase.trim() || words.noPhase, window: windowLabel.trim() })) return;
    setTitle("");
    setWindowLabel("");
    phaseEditedRef.current = false;
    setPhase(initialPhase);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      aria-label={words.addMilestone}
      onKeyDown={event => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
      className="grid min-w-0 grid-cols-2 gap-2 rounded-[17px] bg-[var(--surface-alt)] p-2 sm:flex sm:flex-wrap sm:items-center"
    >
      <input
        ref={titleRef}
        value={title}
        placeholder={words.title}
        aria-label={words.titleName}
        onChange={(event) => setTitle(event.currentTarget.value)}
        className={`${fieldClass} col-span-2 sm:flex-1 sm:basis-[10rem]`}
      />
      <input
        value={phase}
        placeholder={words.phase}
        aria-label={words.phaseName}
        list={listId}
        onChange={(event) => { phaseEditedRef.current = true; setPhase(event.currentTarget.value); }}
        className={`${fieldClass} sm:w-[8rem]`}
      />
      <datalist id={listId}>
        {phases.map((entry) => (
          <option key={entry} value={entry} />
        ))}
      </datalist>
      <input
        value={windowLabel}
        placeholder={words.period}
        aria-label={words.periodName}
        onChange={(event) => setWindowLabel(event.currentTarget.value)}
        className={`${fieldClass} sm:w-[8rem]`}
      />
      <button
        type="submit"
        disabled={title.trim().length === 0}
        className="forma-press min-h-11 cursor-pointer rounded-[9px] bg-[var(--accent)] px-2.5 text-[13px] font-medium leading-5 text-[var(--accent-fg)] disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--focus-ring-edge)] sm:min-h-9"
      >
        {words.add}
      </button>
      <button
        type="button"
        onClick={onClose}
        className="forma-press min-h-11 cursor-pointer rounded-[9px] px-2 py-1 text-[13px] font-medium leading-5 text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--focus-ring-edge)] sm:min-h-9"
      >
        {words.cancel}
      </button>
    </form>
  );
}

/** User-added milestone row: checkable, renameable, same rhythm as TimelineItem. */
export function CustomTimelineRow({
  item,
  onToggle,
  onRename,
}: {
  item: CustomTimelineItem;
  onToggle: () => void;
  onRename: (title: string) => void;
}) {
  const wave = useOpticalWave("positive");
  const lang = useTimelineLanguage();
  const readOnly = Boolean(useFormaHost()?.readOnly);
  const rename = useTimelineRename();
  const renameLabel = timelineCopy[lang].rename + " " + item.title;

  return (
    <div className="forma-wave-row forma-row-hover group flex w-full min-w-0 items-center gap-2 px-3.5 py-2.5 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]">
      {!readOnly && rename.editing ? (
        <div onKeyDownCapture={rename.keyDown} className="flex min-w-0 flex-1 items-start gap-3">
          <CheckGlyph checked={item.done} shape="circle" className="mt-0.5" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <TimelineMeta phase={item.phase} window={item.window} />
            <InlineRename
              initial={item.title}
              ariaLabel={renameLabel}
              onCommit={(title) => { onRename(title); rename.finish(); }}
              onCancel={rename.finish}
            />
          </div>
        </div>
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={item.done}
          disabled={readOnly}
          onPointerDown={wave.onPointerDown}
          onClick={(event) => { wave.trigger(event, !item.done ? "positive" : "signal"); onToggle(); }}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 text-left disabled:cursor-default focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--focus-ring-edge)]"
        >
          <CheckGlyph checked={item.done} shape="circle" className="mt-0.5" />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <TimelineMeta phase={item.phase} window={item.window} />
            <span className={`text-[13px] leading-5 [overflow-wrap:anywhere] transition-colors duration-200 ${item.done ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
              <span data-done={item.done ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{item.title}</span>
            </span>
            {item.note ? (
              <span className="line-clamp-2 text-[12px] leading-4 text-[var(--fg-muted)] [overflow-wrap:anywhere]">
                {item.note}
              </span>
            ) : null}
          </span>
        </button>
      )}
      {!readOnly && <button ref={rename.button} type="button" aria-label={renameLabel}
        onClick={rename.start} className={renameTimelineClass}>
        <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
      </button>}
    </div>
  );
}

/** These are original data labels: localize controls, never the supplied phase or date. */
export function TimelineMeta({ phase, window }: { phase: string; window: string }) {
  if (!phase && !window) return null;
  return <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12px] leading-4 text-[var(--fg-muted)] [overflow-wrap:anywhere]">
    {phase && <span>{phase}</span>}
    {window && <span className="tabular-nums">{window}</span>}
  </span>;
}

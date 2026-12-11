import { useEffect, useId, useRef, useState } from "react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Pencil } from "lucide-react";
import { CheckGlyph } from "./CheckGlyph";
import type { CustomTimelineItem } from "./timelineContext";
import { InlineRename } from "./InlineRename";

const fieldClass =
  "min-w-0 rounded-[7px] border border-[color:var(--line)] bg-[var(--surface)] px-2 py-1 text-[14px] leading-5 text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]";

/** Compact Title / Phase / Window composer for user-added milestones. */
export function TimelineAddForm({
  phases,
  onAdd,
  onClose,
  open = true,
}: {
  phases: string[];
  onAdd: (item: { title: string; phase: string; window: string }) => void;
  onClose: () => void;
  open?: boolean;
}) {
  const [title, setTitle] = useState("");
  const [phase, setPhase] = useState(phases[0] ?? "Custom");
  const phaseEditedRef = useRef(false);
  const [windowLabel, setWindowLabel] = useState("");
  const titleRef = useRef<HTMLInputElement | null>(null);
  const listId = `forma-timeline-phases-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  // `phases` registers after mount: until the user types their own phase, the
  // field mirrors the current first phase instead of freezing on the initial
  // "Custom" captured while the list was still empty.
  useEffect(() => {
    if (open && !phaseEditedRef.current && phases[0] && !phases.includes(phase)) setPhase(phases[0]);
  }, [open, phases, phase]);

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

  const closeForm = (): void => {
    phaseEditedRef.current = false;
    setPhase(phases[0] ?? "Custom");
    onClose();
  };

  const submit = () => {
    const clean = title.trim();
    if (!clean) return;
    onAdd({
      title: clean,
      phase: phase.trim() || "Custom",
      window: windowLabel.trim() || "TBD",
    });
    setTitle("");
    setWindowLabel("");
    phaseEditedRef.current = false;
    setPhase(phases[0] ?? "Custom");
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      aria-label="Add a milestone"
      className="flex flex-wrap items-center gap-1.5 rounded-[10px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-1.5 py-1.5"
    >
      <input
        ref={titleRef}
        value={title}
        placeholder="Title"
        aria-label="Milestone title"
        onChange={(event) => setTitle(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeForm();
          }
        }}
        className={`${fieldClass} flex-1 basis-[8rem]`}
      />
      <input
        value={phase}
        placeholder="Phase"
        aria-label="Milestone phase"
        list={listId}
        onChange={(event) => { phaseEditedRef.current = true; setPhase(event.currentTarget.value); }}
        className={`${fieldClass} w-[7.5rem]`}
      />
      <datalist id={listId}>
        {phases.map((entry) => (
          <option key={entry} value={entry} />
        ))}
      </datalist>
      <input
        value={windowLabel}
        placeholder="Window"
        aria-label="Milestone window"
        onChange={(event) => setWindowLabel(event.currentTarget.value)}
        className={`${fieldClass} w-[5.5rem]`}
      />
      <button
        type="submit"
        disabled={title.trim().length === 0}
        className="forma-press h-7 cursor-pointer rounded-[7px] bg-[var(--accent)] px-2.5 text-[13px] font-medium leading-none text-[var(--accent-fg)] disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]"
      >
        Add
      </button>
      <button
        type="button"
        onClick={closeForm}
        className="cursor-pointer rounded-[7px] px-1.5 py-1 text-[13px] font-medium leading-4 text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]"
      >
        Cancel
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
  const [editing, setEditing] = useState(false);

  return (
    <div className="forma-wave-row forma-row-hover group flex w-full items-start gap-3 px-3.5 py-3 transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]">
      {editing ? (
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <CheckGlyph checked={item.done} shape="circle" className="mt-0.5" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
                {item.phase}
              </span>
              <span className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
                {item.window}
              </span>
            </div>
            <InlineRename
              initial={item.title}
              ariaLabel={`Rename ${item.title}`}
              onCommit={(title) => {
                onRename(title);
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
          aria-checked={item.done}
          onPointerDown={wave.onPointerDown}
          onClick={(event) => { wave.trigger(event, !item.done ? "positive" : "signal"); onToggle(); }}
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]"
        >
          <CheckGlyph checked={item.done} shape="circle" className="mt-0.5" />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
                {item.phase}
              </span>
              <span className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
                {item.window}
              </span>
            </span>
            <span className={`text-[13px] leading-5 transition-colors duration-200 ${item.done ? "text-[var(--fg-muted)]" : "text-[var(--fg)]"}`}>
              <span data-done={item.done ? "true" : "false"} className="forma-strike-text w-fit max-w-full">{item.title}</span>
            </span>
            {item.note ? (
              <span className="line-clamp-2 text-[12px] leading-4 text-[var(--fg-muted)]">
                {item.note}
              </span>
            ) : null}
          </span>
        </button>
      )}
      <button
        type="button"
        aria-label={`Rename ${item.title}`}
        onClick={() => setEditing(true)}
        className="mt-0.5 shrink-0 cursor-pointer rounded-full p-1 text-[var(--fg-muted)] opacity-0 transition-opacity duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)] group-hover:opacity-100"
      >
        <Pencil className="h-3 w-3" strokeWidth={2} />
      </button>
    </div>
  );
}

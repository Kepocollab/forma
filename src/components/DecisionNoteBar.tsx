import { StickyNote } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

export interface DecisionNoteBarProps {
  note: string;
  onSave: (note: string) => void;
  disabled?: boolean;
}

const INPUT_CLASS =
  "h-8 min-w-0 flex-1 rounded-full border border-[var(--line)] bg-[var(--surface-alt)] px-3 text-[13px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] focus-visible:border-[var(--line-strong)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]";
const SAVE_CLASS =
  "forma-press forma-ghost inline-flex h-8 shrink-0 items-center rounded-full px-3 text-[12px] font-medium text-[var(--fg)] disabled:opacity-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]";
const CHIP_CLASS =
  "forma-press forma-ghost inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] text-[var(--fg-muted)] transition-colors duration-[180ms] hover:text-[var(--fg)] disabled:opacity-50";

/**
 * Slow Burn decision note (LOT 21): collapsed it is one quiet ghost chip;
 * open it stays a compact 440px field with a 1px hairline — never a
 * full-width prompt-like bar above the title.
 */
export function DecisionNoteBar({ note, onSave, disabled = false }: DecisionNoteBarProps) {
  const [open, setOpen] = useState(false);
  // The editor stays mounted for the 280ms grid close, then unmounts and the
  // chip returns — no hard `absolute invisible` cut, no height jump.
  const [present, setPresent] = useState(false);
  const [draft, setDraft] = useState(note);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const openRafRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(note);
    setOpen(false);
  }, [note]);

  // Open deferred one frame so the wrapper mounts at 0fr and the grid can
  // animate up to 1fr; cancelled on close/unmount (StrictMode-safe).
  useEffect(() => () => {
    if (openRafRef.current !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(openRafRef.current);
  }, []);

  // Focus one frame after the 1fr opening starts, never into a collapsed form.
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    if (typeof requestAnimationFrame === "function") {
      raf = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    } else {
      inputRef.current?.focus({ preventScroll: true });
    }
    return () => { if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf); };
  }, [open]);

  // After a close, keep the collapsed editor mounted until the grid settles.
  useEffect(() => {
    if (open || !present) return;
    const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => { if (openRafRef.current === null) setPresent(false); }, reduced ? 0 : 280);
    return () => window.clearTimeout(timer);
  }, [open, present]);

  function openEditor(): void {
    setDraft(note);
    setPresent(true);
    if (openRafRef.current !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(openRafRef.current);
    if (typeof requestAnimationFrame === "function") {
      openRafRef.current = requestAnimationFrame(() => { openRafRef.current = null; setOpen(true); });
    } else {
      setOpen(true);
    }
  }

  function closeEditor(): void {
    if (openRafRef.current !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(openRafRef.current);
    openRafRef.current = null;
    setDraft(note);
    setOpen(false);
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    onSave(draft);
    setOpen(false);
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      closeEditor();
    }
  }

  const hasNote = note.trim().length > 0;

  return (
    <div className={`relative ml-auto flex min-w-0 justify-end ${present ? "w-[min(440px,100%)]" : "w-fit"}`}>
      {!present ? (
        <button
          type="button"
          data-testid="forma-note-toggle"
          aria-label={hasNote ? "Edit decision note" : "Add decision note"}
          disabled={disabled}
          onClick={openEditor}
          className={CHIP_CLASS}
        >
          <StickyNote size={12} strokeWidth={1.8} aria-hidden="true" className="shrink-0 opacity-70" />
          {hasNote ? (
            <>
              <span className="shrink-0 font-medium">Note</span>
              <span aria-hidden="true" className="shrink-0 opacity-60">·</span>
              <span className="min-w-0 truncate">{note.trim()}</span>
            </>
          ) : (
            "+ Note"
          )}
        </button>
      ) : null}
      {present ? (
      <div className="forma-liquid-expand relative w-full" data-open={open ? "true" : "false"} aria-hidden={!open} inert={!open}>
        <div className="forma-liquid-inner">
          <form onSubmit={submit} className="flex w-full items-center gap-1.5 px-1.5 py-1.5">
            <StickyNote size={13} strokeWidth={1.8} aria-hidden="true" className="shrink-0 text-[var(--fg-muted)]" />
            <input
              ref={inputRef}
              type="text"
              aria-label="Decision note"
              placeholder="Why this call? e.g. Hold until rates drop below 5.8%"
              value={draft}
              maxLength={240}
              disabled={disabled}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onInputKeyDown}
              className={INPUT_CLASS}
            />
            <button type="submit" disabled={disabled} className={SAVE_CLASS}>
              Save
            </button>
          </form>
        </div>
      </div>
      ) : null}
    </div>
  );
}

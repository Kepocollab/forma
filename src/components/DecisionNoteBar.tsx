import { StickyNote } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

export interface DecisionNoteBarProps {
  note: string;
  onSave: (note: string) => void;
  disabled?: boolean;
}

const INPUT_CLASS =
  "h-8 min-w-0 flex-1 rounded-full border border-[var(--line)] bg-[var(--surface-alt)] px-3 text-[13px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] focus-visible:border-[var(--line-strong)]";
const SAVE_CLASS =
  "forma-press forma-ghost inline-flex h-8 shrink-0 items-center rounded-full px-3 text-[12px] font-medium text-[var(--fg)] disabled:opacity-50";
const CHIP_CLASS =
  "forma-press forma-ghost inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] text-[var(--fg-muted)] transition-colors duration-[180ms] hover:text-[var(--fg)] disabled:opacity-50";

/**
 * Slow Burn decision note (LOT 21): collapsed it is one quiet ghost chip;
 * open it stays a compact 440px field with a 1px hairline — never a
 * full-width prompt-like bar above the title.
 */
export function DecisionNoteBar({ note, onSave, disabled = false }: DecisionNoteBarProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(note);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(note);
    setOpen(false);
  }, [note]);

  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  function openEditor(): void {
    setDraft(note);
    setOpen(true);
  }

  function closeEditor(): void {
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
    <div className={`relative ml-auto flex min-w-0 justify-end ${open ? "w-[min(440px,100%)]" : "w-fit"}`}>
      {!open ? (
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
      <div className={`forma-liquid-expand ${open ? "relative" : "absolute inset-x-0 top-full invisible"}`} data-open={open ? "true" : "false"} aria-hidden={!open}>
        <div className="forma-liquid-inner">
          <form onSubmit={submit} className="flex w-full items-center gap-1.5 pb-0.5 pt-1">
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
    </div>
  );
}

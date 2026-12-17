import { useEffect, useRef } from "react";

/** Inline `+ Add` task composer, revealed through the liquid-expand wrapper. */
export function ChecklistAddForm({
  open,
  lang,
  draft,
  onDraftChange,
  onSubmit,
  onClose,
}: {
  open: boolean;
  lang: "fr" | "en";
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Focus one frame after the liquid wrapper starts opening (1fr), never into
  // the collapsed form; cancelled on close/unmount (StrictMode-safe).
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

  return (
    <div
      className="forma-liquid-expand"
      data-open={open ? "true" : "false"}
      aria-hidden={!open}
      inert={!open}
    >
      <div className="forma-liquid-inner">
        <div className="flex items-center gap-1.5 rounded-[12px] border border-[color:var(--line)] bg-[var(--surface)] px-1.5 py-1.5">
          <input
            ref={inputRef}
            value={draft}
            placeholder={lang === "fr" ? "Nouvelle tâche" : "New task"}
            aria-label={lang === "fr" ? "Nom de la nouvelle tâche" : "New task label"}
            onChange={(event) => onDraftChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                onSubmit();
              } else if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              }
            }}
            className="min-w-0 flex-1 bg-transparent px-1 text-[14px] leading-5 text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--focus-ring-edge)]"
          />
          <button
            type="button"
            onClick={onSubmit}
            disabled={draft.trim().length === 0}
            className="forma-press h-7 cursor-pointer rounded-full bg-[var(--accent)] px-2.5 text-[13px] font-medium leading-none text-[var(--accent-fg)] disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--focus-ring-edge)]"
          >
            {lang === "fr" ? "Ajouter la tâche" : "Add task"}
          </button>
        </div>
      </div>
    </div>
  );
}

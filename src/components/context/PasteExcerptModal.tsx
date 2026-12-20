import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import type { ContextLang } from "@/context/types";
import { getSourceCopy } from "./contextLabels";

export interface PasteExcerptModalProps {
  open: boolean;
  lang: ContextLang;
  initialText?: string;
  onClose: () => void;
  onSubmit: (text: string, meta?: { title?: string; author?: string }) => void;
}

export function PasteExcerptModal({
  open,
  lang,
  initialText = "",
  onClose,
  onSubmit,
}: PasteExcerptModalProps) {
  const copy = getSourceCopy(lang);
  const present = usePanelPresence(open, 200);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(initialText);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setBody(initialText);
    setTitle("");
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const raf = window.requestAnimationFrame(() => bodyRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeRef.current(); return; }
      const root = bodyRef.current?.form;
      if (event.key !== "Tab" || !root) return;
      const fields = root.querySelectorAll<HTMLElement>("button:enabled,input:enabled,textarea:enabled");
      const first = fields[0], last = fields[fields.length-1];
      if (!root.contains(document.activeElement) ||
          (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown, true);
      prev?.focus({ preventScroll: true });
    };
  }, [open, initialText]);

  if (!present) return null;

  function commit(): void {
    const cleaned = body.trim();
    if (!cleaned) return;
    const trimmedTitle = title.trim();
    onSubmit(cleaned, trimmedTitle ? { title: trimmedTitle, author: trimmedTitle } : undefined);
    onClose();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    commit();
  }

  function handleBodyKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
    if (!event.nativeEvent.isComposing && (event.metaKey || event.ctrlKey) && event.key === "Enter" && body.trim()) {
      event.preventDefault();
      commit();
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-3 sm:items-center sm:p-6" data-native-hit data-closing={!open || undefined} inert={!open || undefined}>
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        data-closing={!open || undefined}
        className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default"
      />
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fc-paste-modal-title"
        data-testid="paste-excerpt-modal"
        data-native-hit
        data-closing={!open || undefined}
        className="fc-modal forma-glass-modal forma-modal-sheet relative flex max-h-[92dvh] w-full max-w-[460px] overflow-y-auto overscroll-contain flex-col gap-3.5 rounded-[22px] border border-[var(--line-strong)] p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="fc-paste-modal-title" className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--fg)]">
            {copy.pasteModalTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.close}
            className="forma-close-x forma-press forma-ghost inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--fg-muted)] sm:h-9 sm:w-9"
          >
            <X size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <div>
          <label htmlFor="fc-paste-title" className="mb-1.5 block text-[12px] font-medium text-[var(--fg-muted)]">
            {copy.pasteTitleLabel}
          </label>
          <input
            id="fc-paste-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={copy.pasteTitlePlaceholder}
            className="fc-input forma-field-flat"
          />
        </div>

        <div>
          <label htmlFor="fc-paste-body" className="mb-1.5 block text-[12px] font-medium text-[var(--fg-muted)]">
            {copy.pasteBodyLabel}
          </label>
          <textarea
            ref={bodyRef}
            id="fc-paste-body"
            data-testid="paste-excerpt-textarea"
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={handleBodyKeyDown}
            placeholder={copy.pasteBodyPlaceholder}
            className="fc-textarea forma-field-flat"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="fc-btn-secondary forma-press">
            {copy.cancel}
          </button>
          <button type="submit" data-testid="paste-excerpt-submit" disabled={!body.trim()} className="fc-btn-primary forma-press">
            {copy.addSourceCta}
          </button>
        </div>
      </form>
    </div>
  );
}

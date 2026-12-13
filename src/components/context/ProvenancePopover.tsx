import { ArrowUpRight, Calculator, FileText, Paperclip, User, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { ContextLang, ProvenanceEntry } from "@/context/types";
import { formatOriginBadge } from "./contextLabels";

export interface ProvenancePopoverProps {
  entry: ProvenanceEntry | null;
  anchorRect: DOMRect | null;
  lang: ContextLang;
  onClose: () => void;
  onOpenPassage?: (sourceId: string, excerptId?: string, triggerEl?: HTMLElement | null) => void;
  onReattachSource?: (sourceId: string) => void;
  onSelectInputRef?: (refId: string) => void;
}

const POPOVER_W = 312;
const MARGIN = 12;

function placePopover(rect: DOMRect, height: number): { left: number; top: number } {
  if (typeof window === "undefined") return { left: rect.left, top: rect.bottom + 8 };
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(POPOVER_W, vw - MARGIN * 2);
  const left = Math.min(vw - width - MARGIN, Math.max(MARGIN, rect.left));
  const below = rect.bottom + 8;
  const above = rect.top - 8 - height;
  const desired = below + height > vh - MARGIN && above >= MARGIN ? above : below;
  const top = Math.max(MARGIN, Math.min(vh - height - MARGIN, desired));
  return { left, top };
}

export function ProvenancePopover({
  entry,
  anchorRect,
  lang,
  onClose,
  onOpenPassage,
  onReattachSource,
  onSelectInputRef,
}: ProvenancePopoverProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const fr = lang === "fr";

  const source = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!entry || !card || !anchorRect) return;
    const trigger = document.activeElement;
    if (trigger instanceof HTMLElement && !card.contains(trigger)) source.current = trigger;
    function reposition() {
      if (!card || !anchorRect) return;
      const pos = placePopover(anchorRect, card.offsetHeight);
      card.style.left = pos.left + "px";
      card.style.top = pos.top + "px";
    }
    reposition();
    card.focus({ preventScroll: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(reposition) : null;
    observer?.observe(card);
    window.addEventListener("resize", reposition);
    return () => { observer?.disconnect(); window.removeEventListener("resize", reposition); };
  }, [entry, anchorRect]);

  const dismiss = () => {
    source.current?.focus({ preventScroll: true });
    onClose();
  };
  useEffect(() => {
    if (!entry) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && cardRef.current?.contains(event.target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      source.current?.focus({ preventScroll: true });
      onClose();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [entry, onClose]);

  if (!entry || !anchorRect) return null;

  const badge = formatOriginBadge(entry.origin, lang);
  const hasEditDelta = Boolean(entry.originalValue && entry.originalValue !== entry.valueDisplay);
  const OriginIcon = entry.origin === "calculated" ? Calculator : entry.origin === "observed" ? FileText : User;

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={entry.label}
      data-testid="provenance-popover"
      data-origin={entry.origin}
      tabIndex={-1}
      className="fc-provenance forma-glass-popover"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="fc-origin-tag">
              <OriginIcon size={11} strokeWidth={2} aria-hidden="true" />
              <span>{badge}</span>
            </span>
            {entry.sourceTitle ? (
              <span className="min-w-0 text-[12px] text-[var(--fg-muted)]">{entry.sourceTitle}</span>
            ) : null}
          </div>
          <p className="mt-1.5 text-[13px] font-semibold tabular-nums text-[var(--fg)]">
            {entry.label} · {entry.valueDisplay}
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={fr ? "Fermer" : "Close"}
          className="forma-press forma-ghost inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]"
        >
          <X size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      {hasEditDelta ? (
        <p data-testid="provenance-edit-delta" className="mt-2 text-[12px] tabular-nums text-[var(--fg-muted)]">
          {fr ? "Valeur d’origine :" : "Original:"}{" "}
          <span className="line-through">{entry.originalValue}</span> →{" "}
          <strong className="font-medium text-[var(--fg)]">{entry.valueDisplay}</strong>
        </p>
      ) : null}

      {entry.formula ? (
        <div data-testid="provenance-formula" className="mt-2.5 space-y-2 rounded-[12px] bg-[var(--surface-alt)] p-2.5">
          <p className="text-[12px] font-medium tabular-nums text-[var(--fg)]">{entry.formula}</p>
          {entry.inputs && entry.inputs.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {entry.inputs.map((inp, idx) =>
                inp.refId && onSelectInputRef ? (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSelectInputRef(inp.refId ?? "")}
                    className="fc-input-chip forma-press tabular-nums"
                  >
                    {inp.label}: {inp.value}
                  </button>
                ) : (
                  <span key={idx} className="fc-input-chip tabular-nums">
                    {inp.label}: {inp.value}
                  </span>
                ),
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {entry.quote && entry.origin !== "calculated" ? (
        <blockquote data-testid="provenance-quote" className="mt-2.5 rounded-[12px] bg-[var(--surface-alt)] px-3 py-2 text-[12.5px] leading-snug text-[var(--fg)]">
          “{entry.quote}”
          {entry.authorLine ? (
            <span className="mt-1 block text-[12px] text-[var(--fg-muted)]">{entry.authorLine}</span>
          ) : null}
        </blockquote>
      ) : null}

      {(entry.unavailable || (entry.sourceId && onOpenPassage)) && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5">
        {entry.unavailable ? (
          <>
            <span data-testid="provenance-unavailable" className="text-[12px] text-[var(--fg-muted)]">
              {fr ? "Source oubliée ou détachée" : "Source forgotten or detached"}
            </span>
            {entry.sourceId && onReattachSource ? (
              <button
                type="button"
                data-testid="provenance-reattach-btn"
                onClick={() => { onReattachSource(entry.sourceId ?? ""); onClose(); }}
                className="fc-btn-secondary forma-press"
              >
                <Paperclip size={12} strokeWidth={2} aria-hidden="true" />
                <span>{fr ? "Rattacher" : "Reattach"}</span>
              </button>
            ) : null}
          </>
        ) : entry.sourceId && onOpenPassage ? (
          <button
            type="button"
            data-testid="provenance-open-passage"
            onClick={() => { onOpenPassage(entry.sourceId ?? "", entry.excerptId, source.current); onClose(); }}
            className="fc-btn-secondary forma-press ms-auto"
          >
            <span>{fr ? "Voir le passage" : "View passage"}</span>
            <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>}
    </div>
  );
}

import { ArrowRight, Mail, MoreHorizontal, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ImpactProposal } from "@/context/types";
import { getImpactCopy, splitHighlightQuote } from "./contextLabels";

export interface ImpactMessageCardProps {
  proposal: ImpactProposal;
  revertLabel: string;
  applying?: boolean;
  applyDisabled?: boolean;
  applyDisabledLabel?: string;
  onPreview: () => void;
  onApply: () => Promise<void> | void;
  onRevert: () => void;
  onUndo: () => void;
  onSavePlanB?: () => void;
  onRecalculate?: () => void;
}

export function ImpactMessageCard({
  proposal,
  revertLabel,
  applying = false,
  applyDisabled = false,
  applyDisabledLabel,
  onPreview,
  onApply,
  onRevert,
  onUndo,
  onSavePlanB,
  onRecalculate,
}: ImpactMessageCardProps) {
  const copy = getImpactCopy(proposal.lang);
  const [moreOpen, setMoreOpen] = useState(false);
  const [localApplying, setLocalApplying] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const busy = applying || localApplying;

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && moreRef.current?.contains(event.target)) return;
      setMoreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  const statusText =
    proposal.status === "ready"
      ? copy.statusReady
      : proposal.status === "preview"
        ? copy.statusPreview
        : proposal.status === "applied"
          ? copy.statusApplied
          : copy.statusStale;

  const rawBody = proposal.authorLine && proposal.messageText.startsWith(proposal.authorLine)
    ? proposal.messageText.slice(proposal.authorLine.length).replace(/^[\s\n:–—·-]+/, "").trim()
    : proposal.messageText.trim();
  const compactQuoteMatch = /(?:deux|trois|quatre|cinq|un|une|\d+|two|three|four|five|one)\s+(?:extra\s+)?(?:jours?|days?)(?:\s+de\s+[a-zà-ÿ]+)?(?:\s+en\s+plus|\s+de\s+plus|\s+more)?|\d[\d\s.,]*\s*€\s+de\s+[a-zà-ÿ]+/i.exec(proposal.highlightQuote);
  const focusedHighlight = compactQuoteMatch?.[0] ?? proposal.highlightQuote;
  const segments = splitHighlightQuote(rawBody, focusedHighlight);

  async function handleApplyClick(): Promise<void> {
    if (busy || proposal.status !== "preview") return;
    setLocalApplying(true);
    try {
      await onApply();
    } finally {
      setLocalApplying(false);
    }
  }

  return (
    <div data-testid="impact-message-card" className="fc-message-card">
      <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--fg-muted)]">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Mail size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          <span className="truncate font-medium text-[var(--fg-muted)]">
            {proposal.authorLine || proposal.title}
          </span>
        </span>
        <span data-testid="impact-status-label" className="shrink-0 font-medium text-[var(--fg-muted)]">
          {statusText}
        </span>
      </div>

      {rawBody ? <p className="mt-2.5 text-[13.5px] leading-relaxed text-[var(--fg)]">
        {proposal.lang === "fr" ? "«\u00a0" : "“"}
        {segments.map((seg, i) =>
          seg.highlighted ? (
            <mark key={i} className="fc-highlight-mark">
              {seg.text}
            </mark>
          ) : (
            <span key={i}>{seg.text}</span>
          ),
        )}
        {proposal.lang === "fr" ? "\u00a0»" : "”"}
      </p> : <p className="mt-2 text-[13.5px]">{proposal.summary}</p>}

      {proposal.status === "stale" ? (
        <p role="status" data-testid="impact-stale-notice" className="mt-2.5 text-[12.5px] text-[var(--warning)]">
          {copy.staleNotice}
        </p>
      ) : null}

      <div className="fc-message-actions">
        {proposal.status === "ready" ? (
          <button
            type="button"
            data-testid="impact-preview-btn"
            onClick={onPreview}
            className="fc-btn-primary forma-press ms-auto"
          >
            <span>{copy.seeImpact}</span>
            <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}

        {proposal.status === "preview" ? (
          <>
            {onSavePlanB ? (
              <div ref={moreRef} className="relative">
                <button
                  type="button"
                  data-testid="impact-more-btn"
                  aria-label={copy.moreActions}
                  aria-expanded={moreOpen}
                  aria-haspopup="menu"
                  disabled={busy}
                  onClick={() => setMoreOpen((prev) => !prev)}
                  className="fc-btn-icon forma-press forma-ghost"
                >
                  <MoreHorizontal size={16} strokeWidth={1.9} aria-hidden="true" />
                </button>
                {moreOpen ? (
                  <div role="menu" className="fc-popover fc-more-menu forma-glass-popover">
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="impact-plan-b-btn"
                      onClick={() => { setMoreOpen(false); onSavePlanB(); }}
                      className="fc-menu-item forma-press"
                    >
                      <span>{copy.savePlanB}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="ms-auto flex items-center gap-2">
              <button
                type="button"
                data-testid="impact-revert-btn"
                onClick={onRevert}
                disabled={busy}
                className="fc-btn-revert forma-press"
              >
                {revertLabel}
              </button>
              <button
                type="button"
                data-testid="impact-apply-btn"
                disabled={busy || applyDisabled}
                onClick={() => void handleApplyClick()}
                className="fc-btn-primary forma-press"
              >
                <span>{busy ? copy.applying : applyDisabled && applyDisabledLabel ? applyDisabledLabel : copy.apply}</span>
                {!applyDisabled ? <ArrowRight size={14} strokeWidth={2} aria-hidden="true" /> : null}
              </button>
            </div>
          </>
        ) : null}

        {proposal.status === "applied" && proposal.kind === "plan" &&
          <button type="button" className="fc-btn-primary forma-press" data-testid="impact-edit-plan" onClick={onRevert}>
            {proposal.lang === "fr" ? "Reprendre le planning" : "Return to schedule"}<ArrowRight size={14} aria-hidden />
          </button>}
        {proposal.status === "applied" ? (
          <button
            type="button"
            data-testid="impact-undo-btn"
            onClick={onUndo}
            className="fc-btn-secondary forma-press ms-auto"
          >
            <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>{copy.undoUpdate}</span>
          </button>
        ) : null}

        {proposal.status === "stale" ? (
          <button
            type="button"
            data-testid="impact-recalculate-btn"
            onClick={onRecalculate}
            className="fc-btn-primary forma-press ms-auto"
          >
            <span>{copy.recalculate}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

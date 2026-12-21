/* Popover Forma ancré pour le choix de réglure du carnet (portail z-index >= 2147482900, RovingPill, vignettes SVG) & spirale SVG. */
import { ChevronDown } from "lucide-react";
import { useId, useRef, useState, type JSX, type RefObject } from "react";
import { Popup } from "@/components/studio/Popup";
import type { NotebookPaper } from "@/engine/notebookIntent";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { PAPER_LABELS, PAPER_ORDER } from "./notebookModel";

export function NotebookSpine({
  wireUid,
  wiresRef,
}: {
  readonly wireUid: string;
  readonly wiresRef: RefObject<(HTMLDivElement | null)[]>;
}): JSX.Element {
  return (
    <div className="notebook-spine" aria-hidden="true">
      {Array.from({ length: 11 }, (_, i) => (
        <div key={i} ref={(el) => { wiresRef.current[i] = el; }} className="twin-wire-unit">
          <svg className="twin-wire-svg" viewBox="0 0 34 22">
            <defs>
              <linearGradient id={`nbw-${wireUid}-${i}`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#DDD7CE" /><stop offset="32%" stopColor="#9E9689" />
                <stop offset="75%" stopColor="#585148" /><stop offset="100%" stopColor="#9E9689" />
              </linearGradient>
            </defs>
            <rect className="nb-wire-hole" x="22" y="6" width="8" height="10" rx="2.5" />
            {[7.2, 11.4].map((y) => (
              <g key={y}>
                <path d={`M 2.5 ${y + 2.5} C 1.5 ${y - 2.2}, 25.5 ${y - 2.2}, 26.5 ${y + 1.2}`} fill="none" stroke={`url(#nbw-${wireUid}-${i})`} strokeWidth="2.7" strokeLinecap="round" />
                <path d={`M 5 ${y + 0.6} C 8 ${y - 1.3}, 21 ${y - 1.3}, 24.5 ${y + 0.4}`} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="0.8" strokeLinecap="round" />
              </g>
            ))}
          </svg>
        </div>
      ))}
    </div>
  );
}

export interface NotebookPaperPopupProps {
  readonly value: NotebookPaper;
  readonly lang: "fr" | "en";
  readonly onSelect: (paper: NotebookPaper) => void;
}

function PaperThumb({ paper }: { readonly paper: NotebookPaper }): JSX.Element {
  return (
    <svg className="nb-paper-thumb" viewBox="0 0 22 18" aria-hidden="true">
      <rect x="1" y="1" width="20" height="16" rx="2.5" fill="var(--paper-bg)" stroke="var(--line-strong)" strokeWidth="1" />
      {paper === "lined" ? (
        <>
          <line x1="5.5" y1="1.6" x2="5.5" y2="16.4" stroke="var(--paper-margin)" strokeWidth="1" />
          <line x1="2.2" y1="5.5" x2="19.8" y2="5.5" stroke="currentColor" strokeWidth="0.9" opacity="0.45" />
          <line x1="2.2" y1="9.5" x2="19.8" y2="9.5" stroke="currentColor" strokeWidth="0.9" opacity="0.45" />
          <line x1="2.2" y1="13.5" x2="19.8" y2="13.5" stroke="currentColor" strokeWidth="0.9" opacity="0.45" />
        </>
      ) : null}
      {paper === "grid" ? (
        <>
          <line x1="6.5" y1="1.6" x2="6.5" y2="16.4" stroke="currentColor" strokeWidth="0.85" opacity="0.38" />
          <line x1="11" y1="1.6" x2="11" y2="16.4" stroke="currentColor" strokeWidth="0.85" opacity="0.38" />
          <line x1="15.5" y1="1.6" x2="15.5" y2="16.4" stroke="currentColor" strokeWidth="0.85" opacity="0.38" />
          <line x1="1.6" y1="6.5" x2="20.4" y2="6.5" stroke="currentColor" strokeWidth="0.85" opacity="0.38" />
          <line x1="1.6" y1="11.5" x2="20.4" y2="11.5" stroke="currentColor" strokeWidth="0.85" opacity="0.38" />
        </>
      ) : null}
      {paper === "dotted" ? (
        <>
          <circle cx="6" cy="6.2" r="0.95" fill="currentColor" opacity="0.58" />
          <circle cx="11" cy="6.2" r="0.95" fill="currentColor" opacity="0.58" />
          <circle cx="16" cy="6.2" r="0.95" fill="currentColor" opacity="0.58" />
          <circle cx="6" cy="11.8" r="0.95" fill="currentColor" opacity="0.58" />
          <circle cx="11" cy="11.8" r="0.95" fill="currentColor" opacity="0.58" />
          <circle cx="16" cy="11.8" r="0.95" fill="currentColor" opacity="0.58" />
        </>
      ) : null}
      {paper === "blank" ? (
        <path d="M15.5 1.6V5.4H20.4" fill="none" stroke="currentColor" strokeWidth="0.85" opacity="0.32" />
      ) : null}
    </svg>
  );
}

export function NotebookPaperPopup({ value, lang, onSelect }: NotebookPaperPopupProps): JSX.Element {
  const fr = lang === "fr";
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();
  const roving = useRovingHighlight(".nb-paper-opt");

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="notebook-ruling-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={fr ? `Style de papier : ${PAPER_LABELS[lang][value]}` : `Paper style: ${PAPER_LABELS[lang][value]}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{PAPER_LABELS[lang][value]}</span>
        <ChevronDown className="notebook-ruling-chev" size={12} strokeWidth={2} aria-hidden="true" />
      </button>

      <Popup
        open={open}
        anchor={triggerRef}
        close={() => setOpen(false)}
        align="end"
        kind="menu"
        id={menuId}
        testId="nb-paper-menu"
        label={fr ? "Style de papier" : "Paper style"}
      >
        <div
          ref={roving.containerRef}
          className="forma-roving-host nb-paper-menu"
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
        >
          <RovingPill style={roving.pillStyle} className="nb-paper-pill" />
          {PAPER_ORDER.map((paper) => {
            const active = paper === value;
            return (
              <button
                key={paper}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className="nb-paper-opt"
                onClick={() => {
                  setOpen(false);
                  if (paper !== value) onSelect(paper);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
              >
                <PaperThumb paper={paper} />
                <span className="nb-paper-lbl">{PAPER_LABELS[lang][paper]}</span>
                <span className="nb-paper-mark" aria-hidden="true">
                  {active ? (
                    <svg viewBox="0 0 12 12" width="12" height="12" fill="none">
                      <path d="M2.5 6.2 L4.8 8.4 L9.5 3.6" pathLength={1} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className="forma-tick-draw" />
                    </svg>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </Popup>
    </>
  );
}

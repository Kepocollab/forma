/**
 * CompanionReplyBubble — Forma's liquid-glass desktop speech bubble.
 * Morphs from a compact thinking pill into a concise editorial reply, stays
 * mounted through its reverse exit via usePanelPresence, and dismisses on
 * Escape, outside click, or its quiet close button.
 */
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import "@/styles/companionSpeech.css";

export type CompanionSpeechTone = "warm" | "cannot" | "reply";
export type CompanionSpeechState = "thinking" | "ready";

export interface CompanionReplyBubbleProps {
  open: boolean;
  state: CompanionSpeechState;
  tone: CompanionSpeechTone;
  text: string;
  above: boolean;
  lang: "fr" | "en";
  onDismiss: () => void;
}

const ORB_SELECTOR = '[data-testid="desktop-companion-orb"]';
const EXIT_MS = 240;

export function CompanionReplyBubble({ open, state, tone, text, above, lang, onDismiss }: CompanionReplyBubbleProps) {
  const fr = lang === "fr";
  const present = usePanelPresence(open, EXIT_MS);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dismissRef = useRef(onDismiss);
  const prevStateRef = useRef<CompanionSpeechState>(state);
  const [morphed, setMorphed] = useState(false);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (!open || state === "thinking") setMorphed(false);
    else if (prevStateRef.current === "thinking") setMorphed(true);
    prevStateRef.current = state;
  }, [open, state]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.key !== "Escape") return;
      event.preventDefault();
      dismissRef.current();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (rootRef.current?.contains(target) || target.closest(ORB_SELECTOR)) return;
      dismissRef.current();
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open]);

  if (!present) return null;

  const thinking = state === "thinking";
  const thinkingLabel = fr ? "TRAIT réfléchit…" : "TRAIT is thinking…";
  const dismissLabel = fr ? "Fermer la réponse" : "Dismiss reply";

  return (
    <div
      ref={rootRef}
      className="wd-sp"
      data-testid="desktop-companion-reply"
      data-state={state}
      data-morphed={morphed ? "true" : undefined}
      data-tone={thinking ? undefined : tone}
      data-side={above ? "above" : "below"}
      data-closing={open ? undefined : "true"}
      role="status"
      aria-live="polite"
      aria-label={thinking ? thinkingLabel : undefined}
    >
      <div className="wd-sp-surface">
        {thinking ? (
          <div key="thinking" className="wd-sp-thinking">
            <span className="wd-sp-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="wd-sp-sr">{thinkingLabel}</span>
          </div>
        ) : (
          <div key="ready" className="wd-sp-content">
            <p className="wd-sp-text">{text}</p>
            <button
              type="button"
              className="wd-sp-close"
              data-testid="desktop-companion-dismiss"
              aria-label={dismissLabel}
              onClick={() => dismissRef.current()}
            >
              <X size={13} strokeWidth={2.1} aria-hidden="true" />
            </button>
          </div>
        )}
        <span className="wd-sp-tail" aria-hidden="true" />
      </div>
    </div>
  );
}

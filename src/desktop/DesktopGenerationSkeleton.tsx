import { useEffect, useRef, useState, type JSX } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { hasHigherPriorityEscapeTarget, type DesktopRect } from "./desktopOverlayPlacement";
import "@/styles/desktopSkeleton.css";

export type GenerationPhase = "routing" | "designing" | "wiring";

export interface DesktopGenerationSkeletonProps {
  active: boolean;
  phase: GenerationPhase;
  prompt: string;
  lang: "fr" | "en";
  onCancel: () => void;
  onBounds?: (bounds: DesktopRect | null) => void;
}

export const GENERATION_STEPS: Readonly<Record<"fr" | "en", readonly [string, string, string]>> = {
  en: [
    "Understanding your request...",
    "Designing the interface...",
    "Wiring live controls...",
  ],
  fr: [
    "Analyse de ta demande…",
    "Conception de l'interface…",
    "Connexion des contrôles…",
  ],
};

const EXIT_MS = 220;
const STEP_INTERVAL_MS = 3800;
const PHASE_INDEX: Record<GenerationPhase, 0 | 1 | 2> = {
  routing: 0,
  designing: 1,
  wiring: 2,
};

export function DesktopGenerationSkeleton({
  active,
  phase,
  prompt,
  lang,
  onCancel,
  onBounds,
}: DesktopGenerationSkeletonProps): JSX.Element | null {
  const fr = lang === "fr";
  const present = usePanelPresence(active, EXIT_MS);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const lastPromptRef = useRef(prompt);
  if (active && prompt.trim()) lastPromptRef.current = prompt.trim();
  const [stepIdx, setStepIdx] = useState<number>(PHASE_INDEX[phase]);

  useEffect(() => {
    if (!active) return;
    setStepIdx((prev) => Math.max(prev, PHASE_INDEX[phase]));
  }, [active, phase]);

  useEffect(() => {
    if (!active) return;
    setStepIdx(PHASE_INDEX[phase]);
    const id = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % 3);
    }, STEP_INTERVAL_MS);
    return () => window.clearInterval(id);
    // Rotate continuously while active; reset floor only on re-activation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.key !== "Escape") return;
      if (hasHigherPriorityEscapeTarget(false)) return;
      e.preventDefault();
      e.stopPropagation();
      onCancelRef.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [active]);

  useEffect(() => {
    if (!active || !onBounds) return;
    const node = cardRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      onBounds({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    }
    return () => onBounds(null);
  }, [active, present, onBounds]);

  if (!present) return null;
  const steps = GENERATION_STEPS[lang];
  const displayPrompt = (active && prompt.trim() ? prompt.trim() : lastPromptRef.current).slice(0, 72);

  return (
    <div
      ref={cardRef}
      className="dg-skeleton pointer-events-auto"
      data-testid="desktop-generation-skeleton"
      data-native-hit={active ? "" : undefined}
      data-closing={!active ? "true" : undefined}
      inert={!active || undefined}
      role="status"
      aria-live="polite"
      aria-label={steps[stepIdx]}
    >
      <div className="dg-head">
        <span className="dg-prompt">{displayPrompt || (fr ? "Nouvelle interface" : "New micro-app")}</span>
        <button
          type="button"
          className="dg-cancel"
          data-testid="desktop-generation-cancel"
          onClick={onCancel}
        >
          {fr ? "Annuler" : "Cancel"}
        </button>
      </div>

      <div className="dg-status-row">
        <span key={stepIdx} className="dg-step" data-testid="desktop-generation-step">
          {steps[stepIdx]}
        </span>
        <div className="dg-bars" aria-hidden="true">
          {[0, 1, 2].map((idx) => (
            <span key={idx} className="dg-bar" data-state={idx < stepIdx ? "done" : idx === stepIdx ? "active" : "idle"} />
          ))}
        </div>
      </div>

      <div className="dg-body" aria-hidden="true">
        <div className="dg-line dg-shimmer dg-title" />
        <div className="dg-metrics">
          <div className="dg-tile dg-shimmer" />
          <div className="dg-tile dg-shimmer" />
        </div>
        <div className="dg-rows">
          <div className="dg-row">
            <span className="dg-line dg-shimmer dg-w-60" />
            <span className="dg-pill dg-shimmer" />
          </div>
          <div className="dg-row">
            <span className="dg-line dg-shimmer dg-w-72" />
            <span className="dg-pill dg-shimmer" />
          </div>
          <div className="dg-row">
            <span className="dg-line dg-shimmer dg-w-48" />
            <span className="dg-pill dg-shimmer" />
          </div>
        </div>
        <div className="dg-footer">
          <span className="dg-line dg-shimmer dg-w-36" />
          <span className="dg-cta dg-shimmer" />
        </div>
      </div>
    </div>
  );
}

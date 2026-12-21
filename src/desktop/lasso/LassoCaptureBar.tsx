/* Minimal armed-state toolbar for Forma "Tracé" (Ink Lasso) with GPU exit presence. */
import { Link2, X } from "lucide-react";
import { useCallback, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { usePanelPresence } from "@/components/studio/Popup";

export interface LassoCaptureBarProps {
  readonly armed: boolean;
  readonly crossMode: boolean;
  readonly step: 1 | 2;
  readonly region1Label?: string;
  readonly lang: "fr" | "en";
  readonly hasTopBar?: boolean;
  readonly onToggleCross: () => void;
  readonly onCancel: () => void;
}

const BAR_EXIT_MS = 200;

/** Moves focus between toolbar buttons on ArrowLeft / ArrowRight (WAI-ARIA toolbar pattern). */
export function moveLassoToolbarFocus(
  key: string,
  items: readonly { readonly focus: () => void }[],
  active: unknown,
): boolean {
  if ((key !== "ArrowLeft" && key !== "ArrowRight") || items.length < 2) return false;
  const idx = items.indexOf(active as { readonly focus: () => void });
  const next = idx < 0
    ? (key === "ArrowLeft" ? items.length - 1 : 0)
    : (idx + (key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
  items[next]?.focus();
  return true;
}

/** Top floating capture pill shown while "Tracé" is armed; never hard-unmounts on Esc/cancel. */
export function LassoCaptureBar({
  armed, crossMode, step, region1Label, lang, hasTopBar = false, onToggleCross, onCancel,
}: LassoCaptureBarProps) {
  const present = usePanelPresence(armed, BAR_EXIT_MS);
  const lastStepRef = useRef<1 | 2>(step);
  const lastChipRef = useRef<string | undefined>(region1Label);
  const crossRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  if (armed) { lastStepRef.current = step; lastChipRef.current = region1Label; }

  const handleToolbarKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [crossRef.current, closeRef.current].filter((el): el is HTMLButtonElement => Boolean(el && !el.disabled));
    if (moveLassoToolbarFocus(e.key, items, document.activeElement)) e.preventDefault();
  }, []);

  if (!present) return null;

  const closing = !armed;
  const shownStep = armed ? step : lastStepRef.current;
  const shownChip = (armed ? region1Label : lastChipRef.current)?.trim() ?? "";
  const fr = lang === "fr";
  const label = fr
    ? (shownStep === 2 ? "Entoure la 2ᵉ zone" : "Entoure une zone")
    : (shownStep === 2 ? "Circle a 2nd region" : "Circle a region");
  const crossLabel = fr ? "Croiser 2 zones" : "Cross 2 regions";
  const cancelLabel = fr ? "Annuler le tracé" : "Cancel trace";

  return (
    <div
      role="toolbar"
      aria-label={fr ? "Outil Tracé" : "Trace tool"}
      data-testid="lasso-capture-bar"
      data-closing={closing ? "true" : undefined}
      data-cross={crossMode ? "true" : undefined}
      data-has-topbar={hasTopBar ? "true" : undefined}
      data-lasso-chrome="true"
      data-native-hit="true"
      inert={closing}
      onKeyDown={handleToolbarKeyDown}
      className="lasso-bar"
    >
      {shownStep === 2 && shownChip ? (
        <span className="lasso-bar-chip" data-testid="lasso-bar-chip" title={shownChip}>
          {`1 · ${shownChip}`}
        </span>
      ) : null}
      <span key={label} className="lasso-bar-label forma-tab-enter">{label}</span>
      <button
        ref={crossRef} type="button" data-testid="lasso-bar-cross"
        aria-pressed={crossMode} onClick={onToggleCross} className="lasso-bar-toggle forma-press"
      >
        <Link2 size={14} strokeWidth={1.9} aria-hidden="true" />
        <span>{crossLabel}</span>
      </button>
      <button
        ref={closeRef} type="button" data-testid="lasso-bar-close"
        aria-label={cancelLabel} title={cancelLabel} onClick={onCancel} className="lasso-bar-close forma-close-x forma-press"
      >
        <X size={14} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

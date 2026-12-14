import "@/styles/toast.css";
import { Check, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ContextLang } from "@/context/types";
import { usePanelPresence } from "./Popup";

export interface FormaToastData {
  id: number;
  message: string;
  undoable?: boolean;
  durationMs?: number;
  onUndo?: () => void;
}

export interface FormaToastProps {
  toast: FormaToastData | null;
  lang: ContextLang;
  onDismiss: () => void;
}

/**
 * Top-center frosted toast with smooth GPU enter/reverse-exit, hover-pause timer,
 * bottom progress hairline, Undo pill, and hover-rotating dismiss button.
 */
export function FormaToast({ toast, lang, onDismiss }: FormaToastProps) {
  const [displayed, setDisplayed] = useState<FormaToastData | null>(toast);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remainingRef = useRef(0);
  const lastIdRef = useRef<number | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  if (toast && toast !== displayed) setDisplayed(toast);
  const present = usePanelPresence(Boolean(toast), 220);

  useEffect(() => {
    if (!present && !toast && displayed) setDisplayed(null);
  }, [present, toast, displayed]);

  useEffect(() => {
    if (!toast) {
      lastIdRef.current = null;
      remainingRef.current = 0;
      setHovered(false);
      setFocused(false);
      return;
    }
    if (lastIdRef.current !== toast.id) {
      lastIdRef.current = toast.id;
      remainingRef.current = toast.durationMs ?? (toast.undoable ? 5000 : 2800);
    }
  }, [toast]);

  const paused = hovered || focused || !toast;

  useEffect(() => {
    if (!toast || paused) return;
    const startedAt = performance.now();
    const wait = Math.max(80, remainingRef.current);
    const timer = window.setTimeout(() => {
      remainingRef.current = 0;
      onDismissRef.current();
    }, wait);
    return () => {
      window.clearTimeout(timer);
      const elapsed = performance.now() - startedAt;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [toast, paused]);

  if (!present || !displayed) return null;

  const closing = !toast;
  const durationMs = displayed.durationMs ?? (displayed.undoable ? 5000 : 2800);
  const fr = lang === "fr";

  return (
    <div className="forma-toast-anchor forma-toast-layer">
      <div
        role="status"
        aria-live="polite"
        data-testid="forma-toast"
        data-closing={closing || undefined}
        data-paused={paused || undefined}
        className="forma-toast"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        <span className="forma-toast-icon" aria-hidden="true">
          <Check size={13} strokeWidth={2.4} />
        </span>
        <span className="forma-toast-msg">{displayed.message}</span>
        {displayed.undoable && displayed.onUndo ? (
          <button
            type="button"
            data-testid="forma-toast-undo"
            className="forma-toast-undo forma-press"
            onClick={() => displayed.onUndo?.()}
          >
            {fr ? "Annuler" : "Undo"}
          </button>
        ) : null}
        <button
          type="button"
          data-testid="forma-toast-dismiss"
          aria-label={fr ? "Fermer la notification" : "Dismiss notification"}
          className="forma-toast-close forma-close-x forma-ghost"
          onClick={() => onDismissRef.current()}
        >
          <X size={14} strokeWidth={2} aria-hidden="true" />
        </button>
        <span
          key={displayed.id}
          aria-hidden="true"
          className="forma-toast-progress"
          style={{ "--toast-duration": `${durationMs}ms` } as CSSProperties}
        />
      </div>
    </div>
  );
}

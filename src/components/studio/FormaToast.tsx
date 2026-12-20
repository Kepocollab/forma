import "@/styles/toast.css";
import { AlertCircle, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ContextLang } from "@/context/types";
import { ModelBrandIcon } from "./AiBrandIcons";
import { usePanelPresence } from "./Popup";

export interface FormaToastData {
  id: number;
  message: string;
  tone?: "ok" | "warn";
  modelId?: string;
  undoable?: boolean;
  durationMs?: number;
  onUndo?: () => void;
  actionLabel?: string;
  onAction?: () => void;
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
  const [desktopAnchor, setDesktopAnchor] = useState<boolean>(
    () => typeof document !== "undefined" && document.documentElement.dataset.formaDesktop === "on"
  );
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remainingRef = useRef(0);
  const lastIdRef = useRef<number | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  if (toast && toast !== displayed) {
    setDisplayed(toast);
    setDesktopAnchor(typeof document !== "undefined" && document.documentElement.dataset.formaDesktop === "on");
  }
  const present = usePanelPresence(Boolean(toast), 320);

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
  const fr = lang === "fr";
  const durationMs = displayed.durationMs ?? (displayed.undoable ? 5000 : 2800);

  return (
    <div
      className="forma-toast-anchor forma-toast-layer"
      data-tone={displayed.tone === "warn" ? "warn" : undefined}
      data-desktop-anchor={desktopAnchor ? "true" : undefined}
    >
      <div
        role="status"
        aria-live="polite"
        data-testid="forma-toast"
        data-tone={displayed.tone === "warn" ? "warn" : undefined}
        data-closing={closing ? "true" : undefined}
        data-paused={paused ? "true" : undefined}
        className="forma-toast"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        <span key={`icon-${displayed.id}`} className="forma-toast-icon" aria-hidden="true">
          {displayed.tone === "warn" ? (
            <AlertCircle size={14} strokeWidth={2.1} />
          ) : (
            <>
              <span className="forma-toast-sparks">
                <i style={{ transform: "rotate(0deg)" }} />
                <i style={{ transform: "rotate(60deg)" }} />
                <i style={{ transform: "rotate(120deg)" }} />
                <i style={{ transform: "rotate(180deg)" }} />
                <i style={{ transform: "rotate(240deg)" }} />
                <i style={{ transform: "rotate(300deg)" }} />
              </span>
              <svg className="forma-toast-check" width="13" height="13" viewBox="0 0 24 24" fill="none">
                <path d="M5 12.5 9.5 17 19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </>
          )}
        </span>
        {displayed.modelId ? <ModelBrandIcon modelId={displayed.modelId} size={15} /> : null}
        <span key={`msg-${displayed.id}`} className="forma-toast-msg">{displayed.message}</span>
        {displayed.undoable && displayed.onUndo ? (
          <button
            type="button"
            data-testid="forma-toast-undo"
            className="forma-toast-undo forma-press"
            onClick={() => displayed.onUndo?.()}
          >
            {fr ? "Annuler" : "Undo"}
          </button>
        ) : displayed.actionLabel && displayed.onAction ? (
          <button
            type="button"
            data-testid="forma-toast-action"
            className="forma-toast-undo forma-press"
            onClick={() => { displayed.onAction?.(); onDismissRef.current(); }}
          >
            {displayed.actionLabel}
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
        <span className="forma-toast-progress-clip" aria-hidden="true">
          <span
            key={displayed.id}
            className="forma-toast-progress"
            style={{ "--toast-dur": `${durationMs}ms` } as CSSProperties}
          />
        </span>
      </div>
    </div>
  );
}

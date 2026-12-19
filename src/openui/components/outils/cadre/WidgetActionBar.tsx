/* Subtle optical-glass top action bar shared by OutilFrame, RichSurfaceFrame, and NotebookBoard. */
import { Bookmark, Check, Code2, Maximize2, Minimize2, X } from "lucide-react";
import { useEffect, useRef, useState, type JSX } from "react";
import "@/styles/outilActionBar.css";

export type WidgetActionBarVariant = "floating" | "inset" | "inline";
export type WidgetActionBarLang = "fr" | "en";

export const WIDGET_SAVED_RESET_MS = 1600;

export interface WidgetActionBarProps {
  readonly variant?: WidgetActionBarVariant;
  readonly lang?: WidgetActionBarLang;
  readonly expanded?: boolean;
  readonly label?: string;
  readonly closeLabel?: string;
  readonly closeButtonClassName?: string;
  readonly onInspectCode?: () => void;
  readonly onSave?: () => void;
  readonly onToggleExpand?: () => void;
  readonly onClose?: () => void;
}

const COPY = {
  fr: { bar: "Actions du widget", code: "OpenUI Lang", save: "Enregistrer dans Créations", saved: "Enregistré", expand: "Agrandir", restore: "Réduire", close: "Fermer" },
  en: { bar: "Widget actions", code: "OpenUI Lang", save: "Save to Saved", saved: "Saved", expand: "Expand", restore: "Restore size", close: "Close" },
} as const;

/** Invokes onSave and shows the saved checkmark state for WIDGET_SAVED_RESET_MS (1600ms). */
export function triggerWidgetSaveFlash(
  onSave: () => void,
  timerRef: { current: ReturnType<typeof setTimeout> | null },
  setSaved: (next: boolean) => void,
): void {
  onSave();
  setSaved(true);
  if (timerRef.current !== null) globalThis.clearTimeout(timerRef.current);
  timerRef.current = globalThis.setTimeout(() => { timerRef.current = null; setSaved(false); }, WIDGET_SAVED_RESET_MS);
}

/** Shared Save / Expand / Close optical-glass toolbar for floating tools, rich surfaces, and notebooks. */
export function WidgetActionBar({
  variant = "floating", lang = "fr", expanded = false, label, closeLabel, closeButtonClassName, onInspectCode, onSave, onToggleExpand, onClose,
}: WidgetActionBarProps): JSX.Element | null {
  const [saved, setSaved] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timerRef.current !== null) globalThis.clearTimeout(timerRef.current); }, []);
  if (!onInspectCode && !onSave && !onToggleExpand && !onClose) return null;

  const copy = COPY[lang === "en" ? "en" : "fr"];
  const saveLabel = saved ? copy.saved : copy.save;
  const resizeLabel = expanded ? copy.restore : copy.expand;
  const resolvedCloseLabel = closeLabel ?? copy.close;
  const closeClasses = closeButtonClassName ? `outil-action-btn ${closeButtonClassName}` : "outil-action-btn";

  return (
    <div role="toolbar" aria-label={label ?? copy.bar} data-testid="widget-action-bar" data-variant={variant}
      data-saved={saved ? "true" : undefined} data-no-drag="" className="outil-action-bar">
      {onInspectCode ? (
        <button type="button" data-testid="widget-action-code"
          aria-label={copy.code} title={copy.code} className="outil-action-btn" onClick={onInspectCode}>
          <Code2 size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      ) : null}
      {onSave ? (
        <button type="button" data-testid="widget-action-save" data-saved={saved ? "true" : undefined}
          aria-disabled={saved || undefined} aria-label={saveLabel} title={saveLabel} className="outil-action-btn"
          onClick={() => { if (saved || timerRef.current !== null) return; triggerWidgetSaveFlash(onSave, timerRef, setSaved); }}>
          {saved ? <Check size={14} strokeWidth={2.2} aria-hidden="true" /> : <Bookmark size={14} strokeWidth={1.8} aria-hidden="true" />}
        </button>
      ) : null}
      {onToggleExpand ? (
        <button type="button" data-testid="widget-action-resize" aria-pressed={expanded}
          aria-label={resizeLabel} title={resizeLabel} className="outil-action-btn" onClick={onToggleExpand}>
          {expanded ? <Minimize2 size={14} strokeWidth={1.8} aria-hidden="true" /> : <Maximize2 size={14} strokeWidth={1.8} aria-hidden="true" />}
        </button>
      ) : null}
      {onClose ? (
        <button type="button" data-testid="widget-action-close" aria-label={resolvedCloseLabel}
          title={resolvedCloseLabel} className={closeClasses} onClick={onClose}>
          <X size={14} strokeWidth={1.9} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

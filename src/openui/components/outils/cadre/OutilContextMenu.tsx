/* Menu contextuel personnalisé : Agrandir, Rétrécir, Copier, Coller (+ OpenUI Lang / Sauvegarder / Fermer). */
import { Bookmark, ClipboardPaste, Code2, Copy, Maximize2, Minimize2, X } from "lucide-react";
import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useRef, type JSX, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { FormaHostContext } from "@/openui/hostContext";
import { clamp } from "./outilKit";

export const OUTIL_SCALE_STEPS = [0.7, 0.85, 1, 1.25, 1.5] as const;
export type OutilScale = (typeof OUTIL_SCALE_STEPS)[number];
export type OutilMenuActionId = "grow" | "shrink" | "copy" | "paste" | "code" | "save" | "close";
export type OutilMenuLang = "fr" | "en";

export interface OutilMenuAction {
  readonly id: OutilMenuActionId;
  readonly label: string;
  readonly disabled: boolean;
}

export interface BuildOutilMenuOptions {
  readonly scale: number;
  readonly hasSelection: boolean;
  readonly canPaste: boolean;
  readonly canInspectCode?: boolean;
  readonly canSave?: boolean;
  readonly canClose?: boolean;
  readonly hideTransform?: boolean;
  readonly lang?: OutilMenuLang;
}

const MENU_COPY: Record<OutilMenuLang, Record<OutilMenuActionId | "aria", string>> = {
  fr: { grow: "Agrandir", shrink: "Rétrécir", copy: "Copier", paste: "Coller", code: "OpenUI Lang", save: "Sauvegarder", close: "Fermer", aria: "Actions du widget" },
  en: { grow: "Larger", shrink: "Smaller", copy: "Copy", paste: "Paste", code: "OpenUI Lang", save: "Save", close: "Close", aria: "Widget actions" },
};

/** Computes context-menu items (4 transform actions unless hidden, plus optional OpenUI Lang / Save / Close). */
export function buildOutilMenuItems(opts: BuildOutilMenuOptions): readonly OutilMenuAction[] {
  const copy = MENU_COPY[opts.lang === "en" ? "en" : "fr"];
  const minScale = OUTIL_SCALE_STEPS[0] ?? 0.7;
  const maxScale = OUTIL_SCALE_STEPS[OUTIL_SCALE_STEPS.length - 1] ?? 1.5;
  const items: OutilMenuAction[] = opts.hideTransform ? [] : [
    { id: "grow", label: copy.grow, disabled: opts.scale >= maxScale - 0.001 },
    { id: "shrink", label: copy.shrink, disabled: opts.scale <= minScale + 0.001 },
    { id: "copy", label: copy.copy, disabled: !opts.hasSelection },
    { id: "paste", label: copy.paste, disabled: !opts.canPaste },
  ];
  if (opts.canInspectCode) items.push({ id: "code", label: copy.code, disabled: false });
  if (opts.canSave) items.push({ id: "save", label: copy.save, disabled: false });
  if (opts.canClose) items.push({ id: "close", label: copy.close, disabled: false });
  return items;
}

export interface OutilContextMenuProps {
  readonly open: boolean;
  readonly x: number;
  readonly y: number;
  readonly scale?: OutilScale;
  readonly hasSelection?: boolean;
  readonly canPaste?: boolean;
  readonly lang?: OutilMenuLang;
  readonly onGrow?: () => void;
  readonly onShrink?: () => void;
  readonly onCopy?: () => void;
  readonly onPaste?: () => void;
  readonly onInspectCode?: () => void;
  readonly onSave?: () => void;
  readonly hideTransform?: boolean;
  readonly label?: string;
  readonly onCloseWidget?: () => void;
  readonly onClose: () => void;
  readonly restoreFocusTo?: HTMLElement | null;
}

function renderIcon(id: OutilMenuActionId): JSX.Element {
  if (id === "grow") return <Maximize2 size={14} strokeWidth={1.8} aria-hidden="true" />;
  if (id === "shrink") return <Minimize2 size={14} strokeWidth={1.8} aria-hidden="true" />;
  if (id === "copy") return <Copy size={14} strokeWidth={1.8} aria-hidden="true" />;
  if (id === "code") return <Code2 size={14} strokeWidth={1.8} aria-hidden="true" />;
  if (id === "save") return <Bookmark size={14} strokeWidth={1.8} aria-hidden="true" />;
  if (id === "close") return <X size={14} strokeWidth={1.9} aria-hidden="true" />;
  return <ClipboardPaste size={14} strokeWidth={1.8} aria-hidden="true" />;
}

/** Custom Warm Vellum/Charcoal portal context menu for every Outil widget. */
export function OutilContextMenu({
  open, x, y, scale = 1, hasSelection = false, canPaste = false, lang,
  onGrow, onShrink, onCopy, onPaste, onInspectCode, onSave, hideTransform = false, label,
  onCloseWidget, onClose, restoreFocusTo,
}: OutilContextMenuProps): JSX.Element | null {
  const host = useContext(FormaHostContext);
  const docLang: OutilMenuLang | undefined = typeof document !== "undefined" && document.documentElement.lang.toLowerCase().startsWith("en") ? "en" : undefined;
  const resolvedLang: OutilMenuLang = lang ?? host?.lang ?? docLang ?? "fr";
  const resolvedLabel = label ?? MENU_COPY[resolvedLang].aria;
  const present = usePanelPresence(open, 160);
  const roving = useRovingHighlight("[role='menuitem']:not(:disabled)");
  const menuRef = roving.containerRef;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const items = buildOutilMenuItems({
    scale, hasSelection, canPaste, canInspectCode: Boolean(onInspectCode), canSave: Boolean(onSave), canClose: Boolean(onCloseWidget), hideTransform, lang: resolvedLang,
  });

  const dismiss = useCallback((restoreFocus: boolean) => {
    closeRef.current();
    if (restoreFocus && restoreFocusTo?.isConnected) restoreFocusTo.focus({ preventScroll: true });
  }, [restoreFocusTo]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu || typeof window === "undefined") return;
    const place = () => {
      const rect = menu.getBoundingClientRect();
      menu.style.left = `${clamp(x, 8, Math.max(8, window.innerWidth - (rect.width || 168) - 8)).toFixed(1)}px`;
      menu.style.top = `${clamp(y, 8, Math.max(8, window.innerHeight - (rect.height || 164) - 8)).toFixed(1)}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, x, y, items.length]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const menu = menuRef.current;
    (menu?.querySelector<HTMLButtonElement>("button[role='menuitem']:not(:disabled)") ?? menu)?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => { if (e.target instanceof Node && !menu?.contains(e.target)) dismiss(false); };
    const onBlur = () => dismiss(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dismiss(true); } };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, dismiss]);

  if (!present && !open) return null;

  const triggerAction = (id: OutilMenuActionId) => {
    if (id === "grow") onGrow?.();
    else if (id === "shrink") onShrink?.();
    else if (id === "copy") onCopy?.();
    else if (id === "code") onInspectCode?.();
    else if (id === "save") onSave?.();
    else if (id === "close") onCloseWidget?.();
    else onPaste?.();
    dismiss(id !== "close" && id !== "code");
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button[role='menuitem']:not(:disabled)") ?? []);
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(true); return; }
    if (buttons.length === 0) { if (event.key === "Tab") event.preventDefault(); return; }
    const idx = buttons.findIndex((b) => b === document.activeElement);
    if (event.key === "Tab") {
      event.preventDefault();
      const nextIdx = event.shiftKey ? (idx <= 0 ? buttons.length - 1 : idx - 1) : (idx + 1) % buttons.length;
      buttons[nextIdx]?.focus();
    } else if (event.key === "ArrowDown") { event.preventDefault(); buttons[(idx + 1) % buttons.length]?.focus(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); buttons[(idx - 1 + buttons.length) % buttons.length]?.focus(); }
    else if (event.key === "Home") { event.preventDefault(); buttons[0]?.focus(); }
    else if (event.key === "End") { event.preventDefault(); buttons[buttons.length - 1]?.focus(); }
  };

  const hasTransform = items.some((i) => i.id === "grow");
  const hasCode = items.some((i) => i.id === "code");
  const panel = (
    <div
      ref={menuRef} role="menu" tabIndex={-1} aria-label={resolvedLabel} data-testid="outil-context-menu"
      data-closing={!open || undefined} inert={!open || undefined} className="outil-ctx-menu" style={{ left: `${x}px`, top: `${y}px` }}
      onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}
      onKeyDown={onMenuKeyDown} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <RovingPill style={roving.pillStyle} />
      {items.map((item) => (
        <Fragment key={item.id}>
          {item.id === "code" && hasTransform ? <div className="outil-ctx-sep" role="separator" /> : null}
          {item.id === "save" && hasTransform && !hasCode ? <div className="outil-ctx-sep" role="separator" /> : null}
          {item.id === "close" && items.length > 2 ? <div className="outil-ctx-sep" role="separator" /> : null}
          <button type="button" role="menuitem" disabled={item.disabled}
            data-testid={`outil-ctx-${item.id}`} className="outil-ctx-item" onClick={() => triggerAction(item.id)}>
            {renderIcon(item.id)}<span>{item.label}</span>
          </button>
        </Fragment>
      ))}
    </div>
  );

  return typeof document !== "undefined" ? createPortal(panel, document.body) : panel;
}

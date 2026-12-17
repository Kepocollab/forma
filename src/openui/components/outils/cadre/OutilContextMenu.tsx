/* Menu contextuel personnalisé : Agrandir, Rétrécir, Copier, Coller (+ Sauvegarder / Fermer). */
import { Bookmark, Copy, ClipboardPaste, Maximize2, Minimize2, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, type JSX, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { clamp } from "./outilKit";

export const OUTIL_SCALE_STEPS = [0.7, 0.85, 1, 1.25, 1.5] as const;
export type OutilScale = (typeof OUTIL_SCALE_STEPS)[number];
export type OutilMenuActionId = "grow" | "shrink" | "copy" | "paste" | "save" | "close";

export interface OutilMenuAction {
  readonly id: OutilMenuActionId;
  readonly label: string;
  readonly disabled: boolean;
}

export interface BuildOutilMenuOptions {
  readonly scale: number;
  readonly hasSelection: boolean;
  readonly canPaste: boolean;
  readonly canSave?: boolean;
  readonly canClose?: boolean;
  readonly hideTransform?: boolean;
}

/** Computes context-menu items (4 transform actions unless hidden, plus Sauvegarder / Fermer). */
export function buildOutilMenuItems(opts: BuildOutilMenuOptions): readonly OutilMenuAction[] {
  const minScale = OUTIL_SCALE_STEPS[0] ?? 0.7;
  const maxScale = OUTIL_SCALE_STEPS[OUTIL_SCALE_STEPS.length - 1] ?? 1.5;
  const items: OutilMenuAction[] = opts.hideTransform ? [] : [
    { id: "grow", label: "Agrandir", disabled: opts.scale >= maxScale - 0.001 },
    { id: "shrink", label: "Rétrécir", disabled: opts.scale <= minScale + 0.001 },
    { id: "copy", label: "Copier", disabled: !opts.hasSelection },
    { id: "paste", label: "Coller", disabled: !opts.canPaste },
  ];
  if (opts.canSave) items.push({ id: "save", label: "Sauvegarder", disabled: false });
  if (opts.canClose) items.push({ id: "close", label: "Fermer", disabled: false });
  return items;
}

export interface OutilContextMenuProps {
  readonly open: boolean;
  readonly x: number;
  readonly y: number;
  readonly scale?: OutilScale;
  readonly hasSelection?: boolean;
  readonly canPaste?: boolean;
  readonly onGrow?: () => void;
  readonly onShrink?: () => void;
  readonly onCopy?: () => void;
  readonly onPaste?: () => void;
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
  if (id === "save") return <Bookmark size={14} strokeWidth={1.8} aria-hidden="true" />;
  if (id === "close") return <X size={14} strokeWidth={1.9} aria-hidden="true" />;
  return <ClipboardPaste size={14} strokeWidth={1.8} aria-hidden="true" />;
}

/** Custom Warm Vellum/Charcoal portal context menu for every Outil widget. */
export function OutilContextMenu({
  open, x, y, scale = 1, hasSelection = false, canPaste = false,
  onGrow, onShrink, onCopy, onPaste, onSave, hideTransform = false, label = "Actions du widget",
  onCloseWidget, onClose, restoreFocusTo,
}: OutilContextMenuProps): JSX.Element | null {
  const present = usePanelPresence(open, 160);
  const roving = useRovingHighlight("[role='menuitem']:not(:disabled)");
  const menuRef = roving.containerRef;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const items = buildOutilMenuItems({
    scale, hasSelection, canPaste, canSave: Boolean(onSave), canClose: Boolean(onCloseWidget), hideTransform,
  });

  const dismiss = useCallback((restoreFocus: boolean) => {
    closeRef.current();
    if (restoreFocus) restoreFocusTo?.focus({ preventScroll: true });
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
  }, [open, x, y]);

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
    else if (id === "save") onSave?.();
    else if (id === "close") onCloseWidget?.();
    else onPaste?.();
    dismiss(false);
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button[role='menuitem']:not(:disabled)") ?? []);
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(true); return; }
    if (buttons.length === 0) return;
    const idx = buttons.findIndex((b) => b === document.activeElement);
    if (event.key === "ArrowDown") { event.preventDefault(); buttons[(idx + 1) % buttons.length]?.focus(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); buttons[(idx - 1 + buttons.length) % buttons.length]?.focus(); }
    else if (event.key === "Home") { event.preventDefault(); buttons[0]?.focus(); }
    else if (event.key === "End") { event.preventDefault(); buttons[buttons.length - 1]?.focus(); }
  };

  const panel = (
    <div
      ref={menuRef} role="menu" tabIndex={-1} aria-label={label} data-testid="outil-context-menu"
      data-closing={!open || undefined} className="outil-ctx-menu" style={{ left: `${x}px`, top: `${y}px` }}
      onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}
      onKeyDown={onMenuKeyDown} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <RovingPill style={roving.pillStyle} />
      {items.map((item) => (
        <Fragment key={item.id}>
          {item.id === "save" && items.some((i) => i.id === "grow") ? <div className="outil-ctx-sep" role="separator" /> : null}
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

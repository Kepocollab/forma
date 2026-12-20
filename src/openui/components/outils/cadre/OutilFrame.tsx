/* Enveloppe épurée des outils dessinés : objet pur sans double fond, zoom FLIP, Trait, menu clic droit. */
import {
  useCallback, useContext, useEffect, useRef, useState,
  type CSSProperties, type JSX, type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent, type ReactNode,
} from "react";
import { FormaHostContext } from "@/openui/hostContext";
import "@/styles/outils.css";
import "@/styles/outils-controls.css";
import { OUTIL_SCALE_STEPS, OutilContextMenu, type OutilScale } from "./OutilContextMenu";
import { expandOutil, registerOutil, unregisterOutil, useOutilBudget } from "./outilBudgetStore";
import { clamp, emitOutilToast, prefersReduced } from "./outilKit";
import {
  computeOutilBudgetBox, createFrameResizeScheduler, dispatchOutilCloseEvent, dispatchOutilSaveEvent,
  getClipboardMirror, readClipboardIfGranted, writeClipboardSafe, type OutilBudgetBox, type OutilInk,
} from "./outilFrameHelpers";
import { cancelOutilDraw, enqueueOutilDraw, type DrawScenario, type DrawState } from "./traitDrawEngine";
import { clearOutilDragPosition, useOutilDrag } from "./useOutilDrag";
import { useOutilFrameLayout } from "./useOutilFrameLayout";
import { useOutilFramePresence } from "./useOutilFramePresence";
import { playOutilExit } from "./outilExitMotion";
import { WidgetActionBar } from "./WidgetActionBar";

export { computeOutilBudgetBox, createFrameResizeScheduler, type OutilBudgetBox, type OutilInk };

export interface OutilFrameProps {
  readonly toolId: string;
  readonly title: string;
  readonly ink: OutilInk;
  readonly children?: ReactNode;
  readonly className?: string;
  readonly activeDraw?: boolean;
  readonly drawScenario?: DrawScenario;
  readonly collapsedLabel?: string;
  readonly selectedText?: string;
  readonly canPaste?: (text: string) => boolean;
  readonly onPasteText?: (text: string) => void;
  readonly onScaleChange?: (scale: OutilScale) => void;
  readonly onSignature?: () => void;
  readonly allowSave?: boolean;
  readonly onSave?: () => void;
  readonly onClose?: () => void;
}

export function OutilFrame({
  toolId, title, ink, children, className, activeDraw = true, drawScenario,
  collapsedLabel, selectedText = "", canPaste, onPasteText, onScaleChange, onSignature, allowSave = true, onSave, onClose,
}: OutilFrameProps): JSX.Element {
  const host = useContext(FormaHostContext);
  const restored = Boolean(host?.workspaceId?.startsWith("creation-"));
  const collapsed = useOutilBudget().isCollapsed(toolId);
  const [scaleIdx, setScaleIdx] = useState<number>(2);
  const scale: OutilScale = OUTIL_SCALE_STEPS[scaleIdx] ?? 1;
  const [drawState, setDrawState] = useState<DrawState>(() => (!activeDraw || restored || prefersReduced() ? "drawn" : "pending"));
  const [drawMs, setDrawMs] = useState<number | null>(null);
  const [menu, setMenu] = useState({ open: false, x: 0, y: 0, canPaste: false });

  const frameRef = useRef<HTMLDivElement | null>(null);
  const { shownCollapsed, vignetteClosing } = useOutilFramePresence(toolId, collapsed, frameRef);
  const vignetteRef = useRef<HTMLButtonElement | null>(null);
  const drag = useOutilDrag(toolId, frameRef);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const objRef = useRef<HTMLDivElement | null>(null);
  const exitCancelRef = useRef<(() => void) | null>(null);
  const menuTriggerRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const sigRef = useRef(onSignature); sigRef.current = onSignature;
  const closingRef = useRef(false);

  const layout = useOutilFrameLayout(scale, scaleIdx, shownCollapsed, drawState, frameRef, stageRef, objRef);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      exitCancelRef.current?.();
      exitCancelRef.current = null;
    };
  }, []);

  useEffect(() => {
    exitCancelRef.current?.();
    exitCancelRef.current = null;
    closingRef.current = false;
  }, [toolId]);

  useEffect(() => {
    if (collapsed) { setMenu((p) => (p.open ? { ...p, open: false } : p)); cancelOutilDraw(toolId); }
  }, [collapsed, toolId]);

  useEffect(() => { if (shownCollapsed) { exitCancelRef.current?.(); exitCancelRef.current = null; closingRef.current = false; } }, [shownCollapsed]);

  useEffect(() => {
    registerOutil(toolId, { title, ink });
    return () => { cancelOutilDraw(toolId); unregisterOutil(toolId); };
  }, [toolId, title, ink]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onFocusTool = (e: Event) => { if ((e as CustomEvent<{ toolId?: string }>).detail?.toolId === toolId) expandOutil(toolId); };
    window.addEventListener("forma:outil-focus", onFocusTool);
    return () => window.removeEventListener("forma:outil-focus", onFocusTool);
  }, [toolId]);

  useEffect(() => {
    const frameEl = frameRef.current, stageEl = stageRef.current, objEl = objRef.current;
    if (collapsed || shownCollapsed || !activeDraw || restored || !frameEl || !stageEl || !objEl) { if (!activeDraw || restored) setDrawState("drawn"); return; }
    if (drawState === "drawn") return;
    const targetObj = objEl.querySelector<HTMLElement>(".obj") ?? objEl;
    enqueueOutilDraw({
      toolId, frameEl, stageEl, objEl: targetObj, perchEl: frameEl, scenario: drawScenario,
      onSignature: () => sigRef.current?.(),
      onStateChange: (s, ms) => { setDrawState(s); if (typeof ms === "number") setDrawMs(ms); },
    });
    return () => cancelOutilDraw(toolId);
  }, [toolId, collapsed, shownCollapsed, activeDraw, drawScenario, restored]);

  const applyScaleIdx = useCallback((nextIdx: number) => {
    const clamped = clamp(nextIdx, 0, OUTIL_SCALE_STEPS.length - 1);
    if (clamped === scaleIdx || closingRef.current) return;
    layout.capturePrevBox();
    setScaleIdx(clamped);
    onScaleChange?.(OUTIL_SCALE_STEPS[clamped] ?? 1);
  }, [scaleIdx, onScaleChange, layout.capturePrevBox]);
  const expanded = scale > 1.05;
  const toggleExpand = useCallback(() => applyScaleIdx(scaleIdx >= 3 ? 2 : 3), [applyScaleIdx, scaleIdx]);

  const openMenuAt = useCallback((x: number, y: number) => {
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    const hostEl = shownCollapsed ? vignetteRef.current : frameRef.current;
    menuTriggerRef.current = activeEl instanceof HTMLElement && hostEl?.contains(activeEl) ? activeEl : hostEl;
    const mirror = getClipboardMirror();
    const syncPaste = Boolean(mirror.trim()) && Boolean(onPasteText) && (canPaste ? canPaste(mirror) : true);
    setMenu({ open: true, x, y, canPaste: syncPaste });
    void readClipboardIfGranted().then((txt) => {
      if (!mountedRef.current || closingRef.current) return;
      const nextPaste = Boolean(txt.trim()) && Boolean(onPasteText) && (canPaste ? canPaste(txt) : true);
      setMenu((prev) => (prev.open && prev.canPaste !== nextPaste ? { ...prev, canPaste: nextPaste } : prev));
    });
  }, [canPaste, onPasteText, shownCollapsed]);

  const onContextMenu = (e: ReactMouseEvent<HTMLElement>) => { e.preventDefault(); e.stopPropagation(); openMenuAt(e.clientX, e.clientY); };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault(); e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      openMenuAt(r ? r.left + r.width / 2 : 120, r ? r.top + 36 : 120);
    }
  };

  const handleCloseClick = () => {
    if (closingRef.current || collapsed) return;
    closingRef.current = true;
    const el = frameRef.current;
    exitCancelRef.current?.();
    exitCancelRef.current = playOutilExit(toolId, el, () => {
      exitCancelRef.current = null;
      if (!mountedRef.current) return;
      clearOutilDragPosition(toolId);
      if (onClose) { onClose(); return; }
      if (dispatchOutilCloseEvent(toolId, title)) return;
      if (host) { host.stop(); return; }
      closingRef.current = false;
      if (el) { delete el.dataset.closing; el.style.pointerEvents = ""; el.getAnimations?.().forEach((a) => a.cancel()); }
    });
  };

  const handleSaveClick = () => {
    if (!allowSave || closingRef.current) return;
    if (onSave) { onSave(); return; }
    dispatchOutilSaveEvent(toolId, title, ink, frameRef.current);
  };

  const handleInspectCode = allowSave && host
    ? () => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("forma:openui-code", { detail: { toggle: true } })); }
    : undefined;
  const hasSelection = Boolean(selectedText.trim());
  const restoreTarget = menuTriggerRef.current?.isConnected ? menuTriggerRef.current : (shownCollapsed ? vignetteRef.current : frameRef.current);
  const menuNode = (
    <OutilContextMenu open={menu.open} x={menu.x} y={menu.y} scale={scale} lang={host?.lang} hasSelection={hasSelection} canPaste={menu.canPaste}
      restoreFocusTo={restoreTarget} onGrow={() => applyScaleIdx(scaleIdx + 1)} onShrink={() => applyScaleIdx(scaleIdx - 1)}
      onCopy={() => { if (!hasSelection || closingRef.current) return; void writeClipboardSafe(selectedText.trim()); emitOutilToast(host?.lang === "en" ? "Copied." : "Copié."); }}
      onPaste={() => void readClipboardIfGranted().then((txt) => { if (mountedRef.current && !closingRef.current && txt.trim() && (!canPaste || canPaste(txt))) onPasteText?.(txt); })}
      onInspectCode={handleInspectCode}
      onCloseWidget={onClose || host ? handleCloseClick : undefined}
      onSave={allowSave && (onSave || host) ? handleSaveClick : undefined}
      onClose={() => setMenu((prev) => ({ ...prev, open: false }))} />
  );

  if (shownCollapsed) {
    return (
      <>
        <button ref={vignetteRef} type="button" className={`outil-vignette ${className ?? ""}`.trim()}
          data-outil-id={toolId} data-ink={ink} data-scale={String(scale)} data-collapsed="true" data-draw-state={drawState}
          data-closing={vignetteClosing ? "true" : undefined} inert={vignetteClosing || undefined}
          onClick={() => expandOutil(toolId)} onContextMenu={onContextMenu} onKeyDown={onKeyDown}>
          <span className="outil-vignette-title">{title}</span>
          {collapsedLabel ? <span className="outil-vignette-sub">{collapsedLabel}</span> : null}
        </button>
        {menuNode}
      </>
    );
  }

  const frameStyle = {
    "--outil-scale": String(scale), "--outil-fit": String(layout.fitScale),
    maxWidth: `${layout.budgetBox.maxWidth}px`, maxHeight: `${layout.budgetBox.maxHeight}px`,
    translate: drag.pose.x || drag.pose.y ? `${drag.pose.x}px ${drag.pose.y}px 0px` : undefined,
    zIndex: drag.pose.z > 1 ? drag.pose.z : 1,
  } as CSSProperties;

  return (
    <div ref={frameRef} tabIndex={-1} className={`outil-frame ${className ?? ""}`.trim()}
      data-outil-id={toolId} data-ink={ink} data-scale={String(scale)} data-collapsed="false" data-draw-state={drawState}
      data-restored={restored ? "true" : undefined} data-dragging={drag.dragging ? "true" : undefined}
      data-draw-ms={drawMs !== null ? String(Math.round(drawMs)) : undefined} style={frameStyle}
      onPointerDown={drag.onHeaderPointerDown} onPointerMove={drag.onHeaderPointerMove}
      onPointerUp={drag.onHeaderPointerUp} onPointerCancel={drag.onHeaderPointerCancel}
      onLostPointerCapture={drag.onHeaderLostPointerCapture} onDoubleClick={drag.onHeaderDoubleClick}
      onContextMenu={onContextMenu} onKeyDown={onKeyDown}>
      <div ref={stageRef} className="outil-stage">
        <div className="outil-obj-sizer" style={layout.sizerStyle}>
          <div ref={objRef} className="outil-obj-wrap" data-scaled={layout.isScaled ? "true" : undefined} style={layout.objStyle}>{children}</div>
        </div>
      </div>
      <WidgetActionBar
        variant="floating"
        lang={host?.lang ?? "en"}
        expanded={expanded}
        onInspectCode={handleInspectCode}
        onSave={allowSave && (onSave || host) ? handleSaveClick : undefined}
        onToggleExpand={toggleExpand}
        onClose={onClose || host ? handleCloseClick : undefined}
      />
      {menuNode}
    </div>
  );
}

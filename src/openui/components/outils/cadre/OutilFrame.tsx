/* Enveloppe épurée des 20 outils : objet pur sans barre chrome ni double fond, zoom FLIP, Trait, menu clic droit. */
import {
  useCallback, useContext, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type JSX, type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent, type ReactNode,
} from "react";
import { FormaHostContext } from "@/openui/hostContext";
import "@/styles/outils.css";
import "@/styles/outils-controls.css";
import { OUTIL_SCALE_STEPS, OutilContextMenu, type OutilScale } from "./OutilContextMenu";
import { expandOutil, registerOutil, unregisterOutil, useOutilBudget } from "./outilBudgetStore";
import { EASE, clamp, emitOutilToast, prefersReduced } from "./outilKit";
import { cancelOutilDraw, enqueueOutilDraw, type DrawScenario, type DrawState } from "./traitDrawEngine";
import { clearOutilDragPosition, useOutilDrag } from "./useOutilDrag";
import { playOutilExit } from "./outilExitMotion";

export type OutilInk = "amber" | "prussian" | "terra" | "forest" | "verm";
export interface OutilBudgetBox { readonly maxWidth: number; readonly maxHeight: number; }

export function createFrameResizeScheduler(measure: () => void): { readonly schedule: () => void; readonly cancel: () => void } {
  let rafId = 0;
  const cancel = () => {
    if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    rafId = 0;
  };
  const schedule = () => {
    if (typeof requestAnimationFrame !== "function") { measure(); return; }
    cancel();
    rafId = requestAnimationFrame(() => { rafId = 0; measure(); });
  };
  return { schedule, cancel };
}

/** Computes viewport-safe screen budget (<= 480x360 at 1440px, <= 45%W / <= 60%H desktop, 0 overflow mobile). */
export function computeOutilBudgetBox(vw: number, vh: number, scale: number): OutilBudgetBox {
  const safeW = Math.max(240, vw), safeH = Math.max(320, vh);
  const baseW = safeW >= 768 ? Math.min(480, Math.floor(safeW * 0.45)) : Math.min(480, safeW - 16);
  const baseH = Math.min(360, Math.floor(safeH * 0.6));
  return {
    maxWidth: Math.max(200, Math.min(safeW - 16, Math.round(baseW * Math.max(0.7, scale)))),
    maxHeight: Math.max(180, Math.min(Math.floor(safeH * 0.82), Math.round(baseH * Math.max(0.7, scale)))),
  };
}

let clipboardMirror = "";
async function readClipboardIfGranted(): Promise<string> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.readText && navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({ name: "clipboard-read" as PermissionName });
      if (status.state === "granted") {
        const txt = await navigator.clipboard.readText();
        if (txt) return txt;
      }
    } catch { /* fallback to internal clipboard mirror */ }
  }
  return clipboardMirror;
}
async function writeClipboardSafe(text: string): Promise<void> {
  clipboardMirror = text;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); } catch { /* mirror already updated */ }
  }
}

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
  readonly onSave?: () => void;
  readonly onClose?: () => void;
}

export function OutilFrame({
  toolId, title, ink, children, className, activeDraw = true, drawScenario,
  collapsedLabel, selectedText = "", canPaste, onPasteText, onScaleChange, onSignature, onSave, onClose,
}: OutilFrameProps): JSX.Element {
  const host = useContext(FormaHostContext);
  const restored = Boolean(host?.workspaceId?.startsWith("creation-"));
  const collapsed = useOutilBudget().isCollapsed(toolId);
  const [scaleIdx, setScaleIdx] = useState<number>(2);
  const scale: OutilScale = OUTIL_SCALE_STEPS[scaleIdx] ?? 1;
  const [drawState, setDrawState] = useState<DrawState>(() => (!activeDraw || restored || prefersReduced() ? "drawn" : "pending"));
  const [drawMs, setDrawMs] = useState<number | null>(null);
  const [viewport, setViewport] = useState(() => (typeof window === "undefined" ? { w: 1440, h: 900 } : { w: window.innerWidth, h: window.innerHeight }));
  const [fitScale, setFitScale] = useState(1);
  const [menu, setMenu] = useState({ open: false, x: 0, y: 0, canPaste: false });

  const frameRef = useRef<HTMLDivElement | null>(null);
  const drag = useOutilDrag(toolId, frameRef);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const objRef = useRef<HTMLDivElement | null>(null);
  const prevBoxRef = useRef<{ w: number; h: number } | null>(null);
  const flipAnimRef = useRef<Animation | null>(null);
  const fitScaleRef = useRef(fitScale);
  fitScaleRef.current = fitScale;
  const drawStateRef = useRef(drawState);
  drawStateRef.current = drawState;
  const sigRef = useRef(onSignature);
  sigRef.current = onSignature;
  const closingRef = useRef(false);
  useEffect(() => { closingRef.current = false; }, [toolId]);

  useEffect(() => {
    registerOutil(toolId, { title, ink });
    return () => { cancelOutilDraw(toolId); unregisterOutil(toolId); };
  }, [toolId, title, ink]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onFocusTool = (e: Event) => { if ((e as CustomEvent<{ toolId?: string }>).detail?.toolId === toolId) expandOutil(toolId); };
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("forma:outil-focus", onFocusTool);
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("forma:outil-focus", onFocusTool); window.removeEventListener("resize", onResize); };
  }, [toolId]);

  useEffect(() => {
    const frameEl = frameRef.current, stageEl = stageRef.current, objEl = objRef.current;
    if (collapsed || !activeDraw || restored || !frameEl || !stageEl || !objEl) { if (!activeDraw || restored) setDrawState("drawn"); return; }
    if (drawState === "drawn") return;
    const targetObj = objEl.querySelector<HTMLElement>(".obj") ?? objEl;
    enqueueOutilDraw({
      toolId, frameEl, stageEl, objEl: targetObj, perchEl: frameEl, scenario: drawScenario,
      onSignature: () => sigRef.current?.(),
      onStateChange: (s, ms) => { setDrawState(s); if (typeof ms === "number") setDrawMs(ms); },
    });
    return () => cancelOutilDraw(toolId);
  }, [toolId, collapsed, activeDraw, drawScenario, restored]);

  const budgetBox = computeOutilBudgetBox(viewport.w, viewport.h, scale);

  useLayoutEffect(() => {
    const stageEl = stageRef.current, objEl = objRef.current;
    if (collapsed || !stageEl || !objEl) return;
    const measureFit = () => {
      if (!stageEl.isConnected || !objEl.isConnected) return;
      const cs = typeof getComputedStyle === "function" ? getComputedStyle(stageEl) : null;
      const padX = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 0;
      const padY = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
      const sw = Math.max(120, Math.max(stageEl.clientWidth, budgetBox.maxWidth) - padX);
      const frameCs = frameRef.current && typeof getComputedStyle === "function" ? getComputedStyle(frameRef.current) : null;
      const cssMaxH = frameCs ? parseFloat(frameCs.maxHeight) : NaN;
      const maxStageH = Math.max(180, budgetBox.maxHeight, Number.isFinite(cssMaxH) ? cssMaxH : 0);
      const sh = Math.max(80, Math.max(stageEl.clientHeight, maxStageH) - padY);
      const prevZoom = objEl.style.zoom;
      objEl.style.zoom = "1";
      const child = objEl.firstElementChild as HTMLElement | null;
      const nw = Math.max(objEl.offsetWidth, objEl.scrollWidth, child?.scrollWidth ?? 0);
      const nh = Math.max(objEl.offsetHeight, objEl.scrollHeight, child?.scrollHeight ?? 0);
      objEl.style.zoom = prevZoom;
      const wFits = nw * scale <= sw + 1;
      const hFits = nh * scale <= sh + 1;
      const nextFit = wFits && hFits ? 1 : clamp(Math.min(wFits ? 1 : sw / (nw * scale), hFits ? 1 : sh / (nh * scale), 1), 0.55, 1);
      if (Math.abs(nextFit - fitScaleRef.current) > 0.008) {
        const rect = frameRef.current?.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0 && drawStateRef.current === "drawn") {
          prevBoxRef.current = { w: rect.width, h: rect.height };
        }
        setFitScale(nextFit);
      }
    };
    measureFit();
    if (typeof ResizeObserver === "undefined") return;
    const scheduler = createFrameResizeScheduler(measureFit);
    const ro = new ResizeObserver(scheduler.schedule);
    ro.observe(stageEl);
    ro.observe(objEl);
    return () => { scheduler.cancel(); ro.disconnect(); };
  }, [collapsed, viewport.w, viewport.h, scale, budgetBox.maxHeight]);

  useLayoutEffect(() => {
    const frameEl = frameRef.current, prev = prevBoxRef.current;
    prevBoxRef.current = null;
    if (!frameEl || !prev || prefersReduced() || typeof frameEl.animate !== "function") return;
    const next = frameEl.getBoundingClientRect();
    if (next.width <= 0 || next.height <= 0) return;
    flipAnimRef.current?.cancel();
    flipAnimRef.current = frameEl.animate(
      [{ transform: `scale(${clamp(prev.w / next.width, 0.5, 1.8).toFixed(4)}, ${clamp(prev.h / next.height, 0.5, 1.8).toFixed(4)})` }, { transform: "scale(1, 1)" }],
      { duration: 240, easing: EASE.morph },
    );
  }, [scaleIdx, fitScale]);

  const applyScaleIdx = useCallback((nextIdx: number) => {
    const clamped = clamp(nextIdx, 0, OUTIL_SCALE_STEPS.length - 1);
    if (clamped === scaleIdx) return;
    const rect = frameRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) prevBoxRef.current = { w: rect.width, h: rect.height };
    setScaleIdx(clamped);
    onScaleChange?.(OUTIL_SCALE_STEPS[clamped] ?? 1);
  }, [scaleIdx, onScaleChange]);

  const openMenuAt = useCallback((x: number, y: number) => {
    const syncPaste = Boolean(clipboardMirror.trim()) && Boolean(onPasteText) && (canPaste ? canPaste(clipboardMirror) : true);
    setMenu({ open: true, x, y, canPaste: syncPaste });
    void readClipboardIfGranted().then((txt) => {
      const nextPaste = Boolean(txt.trim()) && Boolean(onPasteText) && (canPaste ? canPaste(txt) : true);
      setMenu((prev) => (prev.open && prev.canPaste !== nextPaste ? { ...prev, canPaste: nextPaste } : prev));
    });
  }, [canPaste, onPasteText]);

  const onContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => { e.preventDefault(); e.stopPropagation(); openMenuAt(e.clientX, e.clientY); };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault(); e.stopPropagation();
      const r = frameRef.current?.getBoundingClientRect();
      openMenuAt(r ? r.left + r.width / 2 : 120, r ? r.top + 36 : 120);
    }
  };

  if (collapsed) {
    return (
      <button type="button" className={`outil-vignette ${className ?? ""}`.trim()}
        data-outil-id={toolId} data-ink={ink} data-scale={String(scale)} data-collapsed="true" data-draw-state={drawState}
        onClick={() => expandOutil(toolId)}>
        <span className="outil-vignette-title">{title}</span>
        {collapsedLabel ? <span className="outil-vignette-sub">{collapsedLabel}</span> : null}
      </button>
    );
  }

  const handleCloseClick = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    const el = frameRef.current;
    playOutilExit(toolId, el, () => {
      clearOutilDragPosition(toolId);
      if (onClose) { onClose(); return; }
      if (typeof window !== "undefined") {
        const ev = new CustomEvent("forma:outil-close", { detail: { toolId }, cancelable: true });
        window.dispatchEvent(ev);
        if (ev.defaultPrevented) return;
      }
      if (host) { host.stop(); return; }
      closingRef.current = false;
      if (el) { el.style.pointerEvents = ""; el.getAnimations?.().forEach((a) => a.cancel()); }
    });
  };

  const handleSaveClick = () => {
    if (onSave) { onSave(); return; }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("forma:outil-save", {
        detail: { toolId, title, ink, el: frameRef.current },
        cancelable: true,
      }));
    }
  };

  const hasSelection = Boolean(selectedText.trim());
  const frameStyle = {
    "--outil-scale": String(scale), "--outil-fit": String(fitScale),
    maxWidth: `${budgetBox.maxWidth}px`, maxHeight: `${budgetBox.maxHeight}px`,
    translate: drag.pose.x || drag.pose.y ? `${drag.pose.x}px ${drag.pose.y}px 0px` : undefined,
    zIndex: drag.pose.z > 1 ? drag.pose.z : undefined,
  } as CSSProperties;

  return (
    <div ref={frameRef} tabIndex={-1} className={`outil-frame ${className ?? ""}`.trim()}
      data-outil-id={toolId} data-ink={ink} data-scale={String(scale)} data-collapsed="false" data-draw-state={drawState}
      data-restored={restored ? "true" : undefined}
      data-dragging={drag.dragging ? "true" : undefined}
      data-draw-ms={drawMs !== null ? String(Math.round(drawMs)) : undefined} style={frameStyle}
      onPointerDown={(e) => { drag.bringToFront(); drag.onHeaderPointerDown(e); }}
      onPointerMove={drag.onHeaderPointerMove} onPointerUp={drag.onHeaderPointerUp} onPointerCancel={drag.onHeaderPointerCancel}
      onDoubleClick={drag.onHeaderDoubleClick} onContextMenu={onContextMenu} onKeyDown={onKeyDown}>
      <div ref={stageRef} className="outil-stage">
        <div ref={objRef} className="outil-obj-wrap" style={{ zoom: scale * fitScale }}>{children}</div>
      </div>
      <OutilContextMenu open={menu.open} x={menu.x} y={menu.y} scale={scale} hasSelection={hasSelection} canPaste={menu.canPaste}
        restoreFocusTo={frameRef.current} onGrow={() => applyScaleIdx(scaleIdx + 1)} onShrink={() => applyScaleIdx(scaleIdx - 1)}
        onCopy={() => { if (!hasSelection) return; void writeClipboardSafe(selectedText.trim()); emitOutilToast("Copié."); }}
        onPaste={() => void readClipboardIfGranted().then((txt) => { if (txt.trim() && (!canPaste || canPaste(txt))) onPasteText?.(txt); })}
        onCloseWidget={onClose || host ? handleCloseClick : undefined}
        onSave={onSave || host ? handleSaveClick : undefined}
        onClose={() => setMenu((prev) => ({ ...prev, open: false }))} />
    </div>
  );
}

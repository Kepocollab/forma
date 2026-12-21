/**
 * Window pointer-capture drag/resize, viewport clamping (zero right-edge overflow at
 * 420x844), stuck-state cleanup (lostpointercapture/minimize/close/maximize/unmount),
 * and race-free maximize/restore FLIP morph.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { DesktopWindowState } from "./desktopTypes";

export const TASKBAR_H = 48;
const MIN_W = 460;
const MIN_H = 340;
const KEEP_VISIBLE = 140;
const SNAP_EDGE = 6;
const NARROW_VW = 640;
const MORPH = { duration: 360, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

export interface WindowBox { x: number; y: number; width: number; height: number }
interface DragState { px: number; py: number; x: number; y: number; dx: number; dy: number; w: number; h: number; raf: number }
interface ResizeState { px: number; py: number; x: number; y: number; w0: number; h0: number; w: number; h: number; raf: number }

export function readBottomInset(): number {
  return typeof document !== "undefined" && document.documentElement.dataset.shell === "native" ? 0 : TASKBAR_H;
}

export function clampWindowBox(
  win: Pick<DesktopWindowState, "x" | "y" | "width" | "height">,
  vw: number,
  vh: number,
  bottomInset = TASKBAR_H,
): WindowBox {
  const maxW = Math.max(240, vw);
  const maxH = Math.max(200, vh - bottomInset);
  const width = Math.max(Math.min(280, maxW), Math.min(win.width, maxW));
  const height = Math.max(Math.min(220, maxH), Math.min(win.height, maxH));
  if (vw < NARROW_VW) {
    return {
      x: Math.max(0, Math.min(win.x, vw - width)),
      y: Math.max(0, Math.min(win.y, Math.max(0, maxH - height))),
      width,
      height,
    };
  }
  return {
    x: Math.max(KEEP_VISIBLE - width, Math.min(win.x, vw - KEEP_VISIBLE)),
    y: Math.max(0, Math.min(win.y, Math.max(0, maxH - 44))),
    width,
    height,
  };
}

function readViewport(): { vw: number; vh: number } {
  return typeof window === "undefined" ? { vw: 1280, vh: 800 } : { vw: window.innerWidth, vh: window.innerHeight };
}

export function useWindowGestures(
  frameRef: RefObject<HTMLElement | null>,
  win: DesktopWindowState,
  onMove: (x: number, y: number) => void,
  onResize: (w: number, h: number) => void,
  onToggleMaximize: () => void,
  onDragStateChange?: (dragging: boolean) => void,
) {
  const [vp, setVp] = useState(readViewport);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  const lastRect = useRef<DOMRect | null>(null);
  const lastMax = useRef(win.maximized);
  const morphAnimRef = useRef<Animation | null>(null);
  const dragCbRef = useRef(onDragStateChange); dragCbRef.current = onDragStateChange;
  const eff = clampWindowBox(win, vp.vw, vp.vh, readBottomInset());
  const effRef = useRef(eff); effRef.current = eff;
  const moveRef = useRef(onMove); moveRef.current = onMove;
  const resizeCbRef = useRef(onResize); resizeCbRef.current = onResize;
  const winRef = useRef(win); winRef.current = win;

  const setSnap = useCallback((on: boolean) => {
    const stage = frameRef.current?.closest<HTMLElement>(".wd-stage");
    if (stage && (stage.dataset.snap === "top") !== on) stage.dataset.snap = on ? "top" : "";
  }, [frameRef]);

  const clearActiveGestures = useCallback((restoreInline: boolean) => {
    const el = frameRef.current;
    const hadDrag = Boolean(dragRef.current), hadResize = Boolean(resizeRef.current);
    if (dragRef.current?.raf) window.cancelAnimationFrame(dragRef.current.raf);
    if (resizeRef.current?.raf) window.cancelAnimationFrame(resizeRef.current.raf);
    dragRef.current = null;
    resizeRef.current = null;
    if (el) {
      if (restoreInline) { el.style.transform = ""; if (hadResize) { el.style.width = `${effRef.current.width}px`; el.style.height = `${effRef.current.height}px`; } }
      el.removeAttribute("data-dragging");
      el.removeAttribute("data-resizing");
    }
    setSnap(false);
    if (hadDrag || hadResize) dragCbRef.current?.(false);
  }, [frameRef, setSnap]);

  useEffect(() => {
    if (win.minimized || win.closing || win.maximized) clearActiveGestures(true);
  }, [win.minimized, win.closing, win.maximized, clearActiveGestures]);

  useEffect(() => () => {
    clearActiveGestures(false);
    const anim = morphAnimRef.current;
    morphAnimRef.current = null;
    anim?.cancel();
    frameRef.current?.removeAttribute("data-morphing");
  }, [clearActiveGestures, frameRef]);

  useEffect(() => {
    const onVpResize = () => {
      const next = readViewport();
      setVp(next);
      const cur = winRef.current;
      if (!cur.open || cur.maximized) return;
      const clamped = clampWindowBox(cur, next.vw, next.vh, readBottomInset());
      if (clamped.width !== cur.width || clamped.height !== cur.height) resizeCbRef.current(clamped.width, clamped.height);
      if (clamped.x !== cur.x || clamped.y !== cur.y) moveRef.current(clamped.x, clamped.y);
    };
    window.addEventListener("resize", onVpResize);
    return () => window.removeEventListener("resize", onVpResize);
  }, []);

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const before = lastRect.current;
    if (lastMax.current === win.maximized) {
      if (!morphAnimRef.current) lastRect.current = rect;
      return;
    }
    lastMax.current = win.maximized;
    morphAnimRef.current?.cancel();
    morphAnimRef.current = null;
    lastRect.current = rect;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!before || rect.width < 1 || rect.height < 1 || reduced) { el.removeAttribute("data-morphing"); return; }
    el.setAttribute("data-morphing", "true");
    let anim: Animation;
    if (win.maximized) {
      const top = Math.max(0, before.top - rect.top), left = Math.max(0, before.left - rect.left);
      const right = Math.max(0, rect.right - before.right), bottom = Math.max(0, rect.bottom - before.bottom);
      anim = el.animate([
        { clipPath: `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round 14px)`, transform: "scale(0.988)", opacity: 0.96 },
        { clipPath: "inset(0px 0px 0px 0px round 0px)", transform: "scale(1)", opacity: 1 },
      ], MORPH);
    } else {
      const cx0 = before.left + before.width / 2, cy0 = before.top + before.height / 2;
      const cx1 = rect.left + rect.width / 2, cy1 = rect.top + rect.height / 2;
      const s = Math.min(1.22, Math.max(1.06, Math.min(before.width / rect.width, before.height / rect.height)));
      anim = el.animate([
        { transform: `translate3d(${(cx0 - cx1).toFixed(1)}px, ${(cy0 - cy1).toFixed(1)}px, 0) scale(${s.toFixed(3)})`, opacity: 0.92 },
        { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
      ], MORPH);
    }
    morphAnimRef.current = anim;
    const done = () => {
      if (morphAnimRef.current !== anim) return;
      morphAnimRef.current = null;
      el.removeAttribute("data-morphing");
      lastRect.current = el.getBoundingClientRect();
    };
    anim.onfinish = done;
    anim.oncancel = done;
  }, [frameRef, win.maximized]);

  const startDrag = (e: RPointerEvent<HTMLDivElement>) => {
    if (win.maximized || win.closing || e.button !== 0) return;
    if ((e.target instanceof Element) && e.target.closest("button, input, textarea, select, a, [data-no-drag]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { px: e.clientX, py: e.clientY, x: eff.x, y: eff.y, dx: 0, dy: 0, w: eff.width, h: eff.height, raf: 0 };
    frameRef.current?.setAttribute("data-dragging", "true");
    dragCbRef.current?.(true);
  };
  const moveDrag = (e: RPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current, el = frameRef.current;
    if (!d || !el) return;
    const { vw, vh } = readViewport();
    const c = clampWindowBox({ x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py, width: d.w, height: d.h }, vw, vh, readBottomInset());
    d.dx = c.x - d.x; d.dy = c.y - d.y;
    if (!d.raf) {
      d.raf = window.requestAnimationFrame(() => {
        d.raf = 0;
        const cur = dragRef.current, target = frameRef.current;
        if (!cur || !target) return;
        target.style.transform = `translate3d(${cur.dx}px, ${cur.dy}px, 0)`;
      });
    }
    setSnap(e.clientY <= SNAP_EDGE);
  };
  const endDrag = (e: RPointerEvent<HTMLDivElement>, cancelled = false) => {
    const d = dragRef.current, el = frameRef.current;
    if (!d || !el) return;
    if (d.raf) window.cancelAnimationFrame(d.raf);
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const snapped = !cancelled && e.clientY <= SNAP_EDGE;
    setSnap(false);
    if (snapped) lastRect.current = el.getBoundingClientRect();
    dragCbRef.current?.(false);
    if (snapped) { el.style.transform = ""; el.removeAttribute("data-dragging"); onToggleMaximize(); return; }
    if (!cancelled && (d.dx !== 0 || d.dy !== 0)) {
      const commit = () => onMove(d.x + d.dx, d.y + d.dy);
      if (el.isConnected) flushSync(commit); else commit();
    }
    el.style.transform = "";
    window.requestAnimationFrame(() => { if (!dragRef.current) el.removeAttribute("data-dragging"); });
  };
  const toggleOnDoubleClick = (e: RMouseEvent<HTMLDivElement>) => {
    if ((e.target instanceof Element) && e.target.closest("button, input, textarea, select, a, [data-no-drag]")) return;
    onToggleMaximize();
  };

  const startResize = (e: RPointerEvent<HTMLDivElement>) => {
    if (win.maximized || win.closing || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { px: e.clientX, py: e.clientY, x: eff.x, y: eff.y, w0: eff.width, h0: eff.height, w: eff.width, h: eff.height, raf: 0 };
    frameRef.current?.setAttribute("data-resizing", "true");
    dragCbRef.current?.(true);
  };
  const moveResize = (e: RPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current, el = frameRef.current;
    if (!r || !el) return;
    const { vw, vh } = readViewport(), inset = readBottomInset();
    const minW = Math.min(MIN_W, Math.max(240, vw)), minH = Math.min(MIN_H, Math.max(200, vh - inset));
    r.w = Math.max(minW, Math.min(Math.max(minW, vw - r.x), Math.round(r.w0 + e.clientX - r.px)));
    r.h = Math.max(minH, Math.min(Math.max(minH, vh - inset - r.y), Math.round(r.h0 + e.clientY - r.py)));
    if (!r.raf) {
      r.raf = window.requestAnimationFrame(() => {
        r.raf = 0;
        const cur = resizeRef.current, target = frameRef.current;
        if (!cur || !target) return;
        target.style.width = `${cur.w}px`;
        target.style.height = `${cur.h}px`;
      });
    }
  };
  const endResize = (e: RPointerEvent<HTMLDivElement>, cancelled = false) => {
    const r = resizeRef.current, el = frameRef.current;
    if (!r || !el) return;
    if (r.raf) window.cancelAnimationFrame(r.raf);
    resizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    el.removeAttribute("data-resizing");
    dragCbRef.current?.(false);
    if (cancelled) { el.style.width = `${effRef.current.width}px`; el.style.height = `${effRef.current.height}px`; return; }
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
    onResize(r.w, r.h);
  };

  return { eff, startDrag, moveDrag, endDrag, toggleOnDoubleClick, startResize, moveResize, endResize };
}

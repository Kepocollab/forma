/**
 * 120 Hz HiDPI calligraphic ink canvas for Forma "Tracé" (Ink Lasso).
 * Zero `getBoundingClientRect()` / `getComputedStyle()` inside `rAF` or `pointermove`;
 * quadratic midpoint splines, speed-modulated stroke width, dt-normalized absorb/fade, reduced-motion parity.
 */
import { useEffect, useRef, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import { clamp, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import { computeLassoBounds, isValidLassoGesture } from "./lassoGeometry";
import type { LassoPoint } from "./lassoTypes";

export interface LassoCanvas2dProps {
  readonly armed: boolean;
  readonly crossMode: boolean;
  readonly accentInk?: string;
  readonly onStrokeStart?: (pt: LassoPoint) => void;
  readonly onStrokeMove?: (pt: LassoPoint) => void;
  readonly onStrokeComplete: (points: readonly LassoPoint[]) => void;
  readonly onEmptyScribble: () => void;
}

const MIN_STEP_PX = 3;
const CLOSE_FILL_DIST_PX = 70;
const ANIM_DURATION_MS = 180;

interface InkStyle { readonly color: string; readonly fillAlpha: number; }

function resolveInkStyle(canvas: HTMLCanvasElement | null, crossMode: boolean, accentInk?: string): InkStyle {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    return { color: accentInk || "#1E5A78", fillAlpha: 0.09 };
  }
  const root = document.documentElement;
  const dark = root.classList.contains("dark") || root.dataset.theme === "dark";
  const fillAlpha = dark ? 0.13 : 0.09;
  if (accentInk?.trim()) return { color: accentInk.trim(), fillAlpha };
  const cs = getComputedStyle(canvas ?? root), rootCs = getComputedStyle(root);
  const readVar = (name: string): string => cs.getPropertyValue(name).trim() || rootCs.getPropertyValue(name).trim();
  const preferred = readVar("--lasso-ink") || (crossMode ? readVar("--ink-amber") : readVar("--ink-steel")) || readVar("--ink-steel");
  return { color: preferred || (dark ? "#6CB4D9" : "#1E5A78"), fillAlpha };
}

function drawSpline(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  pts: readonly LassoPoint[], style: InkStyle, alpha: number, closeFill: boolean,
): void {
  ctx.clearRect(0, 0, w, h);
  if (pts.length < 2 || alpha <= 0.005) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (closeFill && pts.length > 6) {
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i]!.x, pts[i]!.y);
    ctx.closePath();
    ctx.fillStyle = style.color;
    ctx.globalAlpha = alpha * style.fillAlpha;
    ctx.fill();
    ctx.globalAlpha = alpha;
  }
  ctx.strokeStyle = style.color;
  for (let i = 1; i < pts.length; i += 1) {
    const p0 = pts[i - 1]!, p1 = pts[i]!;
    const mx = (p0.x + p1.x) * 0.5, my = (p0.y + p1.y) * 0.5;
    ctx.beginPath();
    ctx.lineWidth = p1.w || 2.8;
    if (i === 1) { ctx.moveTo(p0.x, p0.y); ctx.lineTo(mx, my); }
    else {
      const prev = pts[i - 2]!;
      ctx.moveTo((prev.x + p0.x) * 0.5, (prev.y + p0.y) * 0.5);
      ctx.quadraticCurveTo(p0.x, p0.y, mx, my);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function LassoCanvas2d({
  armed, crossMode, accentInk, onStrokeStart, onStrokeMove, onStrokeComplete, onEmptyScribble,
}: LassoCanvas2dProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });
  const inkRef = useRef<InkStyle>({ color: "#1E5A78", fillAlpha: 0.09 });
  const drawingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const pointsRef = useRef<LassoPoint[]>([]);
  const drawRafRef = useRef(0), animRafRef = useRef(0), resizeRafRef = useRef(0), commitRafRef = useRef(0);
  const needsDrawRef = useRef(false);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cbRef = useRef({ onStrokeStart, onStrokeMove, onStrokeComplete, onEmptyScribble });
  cbRef.current = { onStrokeStart, onStrokeMove, onStrokeComplete, onEmptyScribble };

  const cancelRaf = (id: number) => { if (id && typeof cancelAnimationFrame === "function") cancelAnimationFrame(id); };
  const stopDrawRaf = () => { cancelRaf(drawRafRef.current); drawRafRef.current = 0; needsDrawRef.current = false; };
  const stopAnim = () => { cancelRaf(animRafRef.current); animRafRef.current = 0; };
  const stopPendingCommit = () => {
    cancelRaf(commitRafRef.current); commitRafRef.current = 0;
    if (commitTimerRef.current !== null) { clearTimeout(commitTimerRef.current); commitTimerRef.current = null; }
  };
  const clearCanvas = () => { ctxRef.current?.clearRect(0, 0, sizeRef.current.w, sizeRef.current.h); };
  const clampToViewport = (rawX: number, rawY: number): { x: number; y: number } => {
    const { w, h } = sizeRef.current;
    return { x: w > 0 ? clamp(rawX, 0, w) : Math.max(0, rawX), y: h > 0 ? clamp(rawY, 0, h) : Math.max(0, rawY) };
  };
  const flushDraw = () => {
    drawRafRef.current = 0;
    if (!needsDrawRef.current || !drawingRef.current) { needsDrawRef.current = false; return; }
    needsDrawRef.current = false;
    const ctx = ctxRef.current, pts = pointsRef.current;
    if (!ctx || pts.length < 2) return;
    const first = pts[0]!, last = pts[pts.length - 1]!;
    const nearlyClosed = pts.length > 10 && Math.hypot(last.x - first.x, last.y - first.y) < CLOSE_FILL_DIST_PX;
    drawSpline(ctx, sizeRef.current.w, sizeRef.current.h, pts, inkRef.current, 1, nearlyClosed);
  };
  const scheduleDraw = () => {
    needsDrawRef.current = true;
    if (drawRafRef.current) return;
    if (typeof requestAnimationFrame === "function") drawRafRef.current = requestAnimationFrame(flushDraw);
    else flushDraw();
  };
  const scheduleStrokeComplete = (clampedPts: readonly LassoPoint[]) => {
    stopPendingCommit();
    const fire = () => { commitTimerRef.current = setTimeout(() => { commitTimerRef.current = null; cbRef.current.onStrokeComplete(clampedPts); }, 0); };
    if (typeof requestAnimationFrame === "function") commitRafRef.current = requestAnimationFrame(() => { commitRafRef.current = 0; fire(); });
    else fire();
  };
  const releaseCapture = (el: HTMLCanvasElement | null) => {
    const pid = pointerIdRef.current; pointerIdRef.current = null;
    if (!el || pid === null) return;
    try { if (typeof el.hasPointerCapture !== "function" || el.hasPointerCapture(pid)) el.releasePointerCapture(pid); } catch { /* released */ }
  };
  const abortDrawing = () => {
    stopPendingCommit();
    if (!drawingRef.current) return;
    drawingRef.current = false; pointsRef.current = [];
    releaseCapture(canvasRef.current); stopDrawRaf(); stopAnim(); clearCanvas();
  };
  const syncCanvasSize = () => {
    const el = canvasRef.current;
    if (!el || typeof window === "undefined") return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(el.clientWidth || window.innerWidth || 1));
    const h = Math.max(1, Math.round(el.clientHeight || window.innerHeight || 1));
    if (sizeRef.current.w === w && sizeRef.current.h === h && sizeRef.current.dpr === dpr) return;
    sizeRef.current = { w, h, dpr };
    el.width = Math.max(1, Math.round(w * dpr)); el.height = Math.max(1, Math.round(h * dpr));
    const ctx = ctxRef.current ?? el.getContext("2d");
    ctxRef.current = ctx;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (drawingRef.current) scheduleDraw();
  };

  useEffect(() => {
    inkRef.current = resolveInkStyle(canvasRef.current, crossMode, accentInk);
    if (armed) syncCanvasSize(); else abortDrawing();
  }, [armed, crossMode, accentInk]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    syncCanvasSize();
    inkRef.current = resolveInkStyle(canvasRef.current, crossMode, accentInk);
    const scheduleResize = () => {
      if (resizeRafRef.current) return;
      resizeRafRef.current = requestAnimationFrame(() => { resizeRafRef.current = 0; syncCanvasSize(); });
    };
    const ro = typeof ResizeObserver === "function" && canvasRef.current ? new ResizeObserver(scheduleResize) : null;
    if (ro && canvasRef.current) ro.observe(canvasRef.current);
    window.addEventListener("resize", scheduleResize, { passive: true });
    let dprMql: MediaQueryList | null = null;
    const onDprChange = () => { syncCanvasSize(); bindDprMedia(); };
    const unbindDprMedia = () => { if (dprMql && typeof dprMql.removeEventListener === "function") dprMql.removeEventListener("change", onDprChange); dprMql = null; };
    const bindDprMedia = () => {
      unbindDprMedia();
      if (typeof window.matchMedia !== "function") return;
      const dpr = window.devicePixelRatio || 1;
      dprMql = window.matchMedia(`(resolution: ${dpr}dppx)`);
      if (typeof dprMql.addEventListener === "function") dprMql.addEventListener("change", onDprChange);
    };
    bindDprMedia();
    const mo = typeof MutationObserver === "function" && typeof document !== "undefined"
      ? new MutationObserver(() => { inkRef.current = resolveInkStyle(canvasRef.current, crossMode, accentInk); }) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    window.addEventListener("blur", abortDrawing);
    return () => {
      ro?.disconnect(); mo?.disconnect(); unbindDprMedia();
      window.removeEventListener("resize", scheduleResize); window.removeEventListener("blur", abortDrawing);
      cancelRaf(resizeRafRef.current); resizeRafRef.current = 0;
      stopDrawRaf(); stopPendingCommit(); stopAnim(); releaseCapture(canvasRef.current);
    };
  }, [crossMode, accentInk]);

  const animateRelease = (pts: readonly LassoPoint[], mode: "absorb" | "fade") => {
    stopAnim();
    if (prefersReduced() || pts.length < 2 || typeof requestAnimationFrame !== "function") { clearCanvas(); return; }
    const b = mode === "absorb" ? computeLassoBounds(pts) : null;
    const cx = b ? b.x + b.w * 0.5 : 0, cy = b ? b.y + b.h * 0.5 : 0;
    const style = inkRef.current, { w, h } = sizeRef.current;
    let elapsed = 0, lastT = typeof performance !== "undefined" ? performance.now() : Date.now();
    const frame = (now: number) => {
      elapsed += Math.min(50, Math.max(1, now - lastT)); lastT = now;
      const t = Math.min(1, elapsed / ANIM_DURATION_MS), ctx = ctxRef.current;
      if (!ctx || t >= 1) { animRafRef.current = 0; clearCanvas(); return; }
      if (mode === "absorb") {
        const shrunk = pts.map((p) => ({ x: p.x + (cx - p.x) * t * 0.72, y: p.y + (cy - p.y) * t * 0.72, t: p.t, w: Math.max(1, p.w * (1 - t * 0.5)) }));
        drawSpline(ctx, w, h, shrunk, style, 1 - t, true);
      } else drawSpline(ctx, w, h, pts, style, 1 - t, false);
      animRafRef.current = requestAnimationFrame(frame);
    };
    animRafRef.current = requestAnimationFrame(frame);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!armed || e.button !== 0 || drawingRef.current || !e.isPrimary) return;
    stopPendingCommit(); stopDrawRaf(); stopAnim(); syncCanvasSize();
    drawingRef.current = true; pointerIdRef.current = e.pointerId;
    try { canvasRef.current?.setPointerCapture(e.pointerId); } catch { /* headless */ }
    const { x, y } = clampToViewport(e.clientX, e.clientY);
    const pt: LassoPoint = { x, y, t: typeof performance !== "undefined" ? performance.now() : Date.now(), w: 3.0 };
    pointsRef.current = [pt]; clearCanvas(); cbRef.current.onStrokeStart?.(pt);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || pointerIdRef.current !== e.pointerId) return;
    const pts = pointsRef.current, last = pts[pts.length - 1];
    if (!last) return;
    const { x, y } = clampToViewport(e.clientX, e.clientY), dist = Math.hypot(x - last.x, y - last.y);
    if (dist < MIN_STEP_PX) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const speed = dist / Math.max(4, now - last.t);
    const pt: LassoPoint = { x, y, t: now, w: clamp(3.9 - speed * 0.9, 2.1, 4.4) };
    pts.push(pt);
    scheduleDraw();
    cbRef.current.onStrokeMove?.(pt);
  };

  const finishStroke = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (!drawingRef.current || pointerIdRef.current !== e.pointerId) return;
    drawingRef.current = false; releaseCapture(canvasRef.current); stopDrawRaf();
    const clampedPts = pointsRef.current.map((p) => {
      const c = clampToViewport(p.x, p.y);
      return c.x === p.x && c.y === p.y ? p : { ...p, x: c.x, y: c.y };
    });
    pointsRef.current = [];
    if (cancelled) { animateRelease(clampedPts, "fade"); return; }
    if (!isValidLassoGesture(clampedPts)) { animateRelease(clampedPts, "fade"); cbRef.current.onEmptyScribble(); return; }
    animateRelease(clampedPts, "absorb");
    scheduleStrokeComplete(clampedPts);
  };

  return (
    <canvas
      ref={canvasRef}
      className="lasso-ink-canvas"
      data-armed={armed ? "true" : "false"}
      data-cross={crossMode ? "true" : "false"}
      data-lasso-chrome="true"
      aria-hidden="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishStroke(e, false)}
      onPointerCancel={(e) => finishStroke(e, true)}
    />
  );
}

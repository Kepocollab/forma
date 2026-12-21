/**
 * 120 Hz HiDPI calligraphic ink canvas for Forma "Tracé" (Ink Lasso).
 * Zero `getBoundingClientRect()` / `getComputedStyle()` inside `rAF` or `pointermove`;
 * quadratic midpoint splines, speed-modulated stroke width, live Double Lasso tether, reduced-motion parity.
 */
import { useEffect, useRef, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import { clamp, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import { isValidLassoGesture } from "./lassoGeometry";
import type { LassoPoint, LassoRect } from "./lassoTypes";

export interface LassoCanvas2dProps {
  readonly armed: boolean;
  readonly crossMode: boolean;
  readonly anchorRect?: LassoRect | null;
  readonly accentInk?: string;
  readonly onStrokeStart?: (pt: LassoPoint) => void;
  readonly onStrokeMove?: (pt: LassoPoint) => void;
  readonly onStrokeComplete: (points: readonly LassoPoint[]) => void;
  readonly onEmptyScribble: () => void;
}

const MIN_STEP_PX = 3, CLOSE_FILL_DIST_PX = 70, FADE_DURATION_MS = 180, HANDOFF_DURATION_MS = 140;
const TETHER_DASH: number[] = [5, 5], NO_DASH: number[] = [];
const CSS_VAR_RE = /^var\(\s*(--[\w-]+)(?:\s*,\s*([^)]+))?\s*\)$/;
interface InkStyle { readonly color: string; readonly fillAlpha: number; }

function concreteFallbackHex(crossMode: boolean, dark: boolean): string {
  return crossMode ? (dark ? "#E9A84C" : "#B45309") : (dark ? "#6CB4D9" : "#1E5A78");
}
function resolveConcreteColor(raw: string, readVar: (name: string) => string, fallback: string, depth = 0): string {
  const trimmed = raw.trim();
  if (!trimmed || depth > 3) return fallback;
  const m = CSS_VAR_RE.exec(trimmed);
  if (m?.[1]) {
    const next = readVar(m[1]);
    return next ? resolveConcreteColor(next, readVar, fallback, depth + 1) : (m[2] ? resolveConcreteColor(m[2], readVar, fallback, depth + 1) : fallback);
  }
  return trimmed.includes("var(") ? fallback : trimmed;
}
export function resolveInkStyle(canvas: HTMLCanvasElement | null, crossMode: boolean, accentInk?: string): InkStyle {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    const fb = concreteFallbackHex(crossMode, false), clean = accentInk?.trim();
    return { color: clean && !clean.includes("var(") ? clean : fb, fillAlpha: 0.09 };
  }
  const root = document.documentElement, dark = root.classList.contains("dark") || root.dataset.theme === "dark";
  const fillAlpha = dark ? 0.13 : 0.09, fallback = concreteFallbackHex(crossMode, dark);
  const cs = getComputedStyle(canvas ?? root), rootCs = getComputedStyle(root);
  const readVar = (name: string): string => cs.getPropertyValue(name).trim() || rootCs.getPropertyValue(name).trim();
  if (accentInk?.trim()) return { color: resolveConcreteColor(accentInk, readVar, fallback), fillAlpha };
  const raw = readVar("--lasso-ink") || (crossMode ? readVar("--ink-amber") : readVar("--ink-steel")) || readVar("--ink-steel");
  return { color: resolveConcreteColor(raw, readVar, fallback), fillAlpha };
}
function drawNibDot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, alpha = 1): void {
  ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}

function drawElasticTether(
  ctx: CanvasRenderingContext2D, anchor: LassoRect, tx: number, ty: number, color: string, alpha: number,
): void {
  const acx = anchor.x + anchor.w * 0.5, acy = anchor.y + anchor.h * 0.5;
  const dx = tx - acx, dy = ty - acy, dist = Math.hypot(dx, dy);
  if (dist < 16 || alpha <= 0.01) return;
  const rx = Math.max(6, anchor.w * 0.5 + 4), ry = Math.max(6, anchor.h * 0.5 + 4);
  if ((dx / rx) ** 2 + (dy / ry) ** 2 <= 1.05) return;
  const sx = acx + (dx / dist) * rx, sy = acy + (dy / dist) * ry;
  const sdx = tx - sx, sdy = ty - sy, segDist = Math.hypot(sdx, sdy);
  if (segDist < 12) return;
  const bow = clamp(segDist * 0.14, 12, 44);
  let nx = -sdy / segDist, ny = sdx / segDist;
  if (ny > 0) { nx = -nx; ny = -ny; }
  const cpx = (sx + tx) * 0.5 + nx * bow, cpy = (sy + ty) * 0.5 + ny * bow;
  ctx.save();
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineWidth = 1.75; ctx.lineCap = "round"; ctx.setLineDash(TETHER_DASH);
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cpx, cpy, tx, ty); ctx.stroke();
  ctx.setLineDash(NO_DASH); ctx.beginPath(); ctx.arc(sx, sy, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawSpline(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  pts: readonly LassoPoint[], style: InkStyle, alpha: number, closeFill: boolean, clear = true,
): void {
  if (clear) ctx.clearRect(0, 0, w, h);
  if (pts.length < 2 || alpha <= 0.005) return;
  ctx.save();
  ctx.globalAlpha = alpha; ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (closeFill && pts.length > 6) {
    ctx.beginPath(); ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i]!.x, pts[i]!.y);
    ctx.closePath(); ctx.fillStyle = style.color; ctx.globalAlpha = alpha * style.fillAlpha; ctx.fill(); ctx.globalAlpha = alpha;
  }
  ctx.strokeStyle = style.color;
  for (let i = 1; i < pts.length; i += 1) {
    const p0 = pts[i - 1]!, p1 = pts[i]!, mx = (p0.x + p1.x) * 0.5, my = (p0.y + p1.y) * 0.5;
    ctx.beginPath(); ctx.lineWidth = p1.w || 2.8;
    if (i === 1) { ctx.moveTo(p0.x, p0.y); ctx.lineTo(mx, my); }
    else { const prev = pts[i - 2]!; ctx.moveTo((prev.x + p0.x) * 0.5, (prev.y + p0.y) * 0.5); ctx.quadraticCurveTo(p0.x, p0.y, mx, my); }
    ctx.stroke();
  }
  const prevLast = pts[pts.length - 2]!, tip = pts[pts.length - 1]!;
  ctx.beginPath(); ctx.lineWidth = tip.w || 2.8;
  ctx.moveTo((prevLast.x + tip.x) * 0.5, (prevLast.y + tip.y) * 0.5); ctx.lineTo(tip.x, tip.y); ctx.stroke();
  ctx.restore();
}

export function LassoCanvas2d({
  armed, crossMode, anchorRect = null, accentInk, onStrokeStart, onStrokeMove, onStrokeComplete, onEmptyScribble,
}: LassoCanvas2dProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null), ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 }), inkRef = useRef<InkStyle>({ color: "#1E5A78", fillAlpha: 0.09 });
  const armedRef = useRef(armed), crossRef = useRef(crossMode), anchorRef = useRef<LassoRect | null>(anchorRect), accentRef = useRef(accentInk);
  armedRef.current = armed; crossRef.current = crossMode; anchorRef.current = anchorRect; accentRef.current = accentInk;
  const drawingRef = useRef(false), handoffRef = useRef(false), pointerIdRef = useRef<number | null>(null);
  const pointsRef = useRef<LassoPoint[]>([]), hoverRef = useRef({ active: false, x: 0, y: 0 });
  const drawRafRef = useRef(0), animRafRef = useRef(0), resizeRafRef = useRef(0);
  const needsDrawRef = useRef(false);
  const cbRef = useRef({ onStrokeStart, onStrokeMove, onStrokeComplete, onEmptyScribble });
  cbRef.current = { onStrokeStart, onStrokeMove, onStrokeComplete, onEmptyScribble };

  const cancelRaf = (id: number) => { if (id && typeof cancelAnimationFrame === "function") cancelAnimationFrame(id); };
  const stopDrawRaf = () => { cancelRaf(drawRafRef.current); drawRafRef.current = 0; needsDrawRef.current = false; };
  const stopAnim = () => { cancelRaf(animRafRef.current); animRafRef.current = 0; handoffRef.current = false; };
  const clearCanvas = () => { ctxRef.current?.clearRect(0, 0, sizeRef.current.w, sizeRef.current.h); };
  const clampToViewport = (rawX: number, rawY: number): { x: number; y: number } => {
    const { w, h } = sizeRef.current;
    return { x: w > 0 ? clamp(rawX, 0, w) : Math.max(0, rawX), y: h > 0 ? clamp(rawY, 0, h) : Math.max(0, rawY) };
  };
  const flushDraw = () => {
    drawRafRef.current = 0;
    if (!needsDrawRef.current) return;
    needsDrawRef.current = false;
    const ctx = ctxRef.current;
    if (!ctx) return;
    const { w, h } = sizeRef.current, anchor = crossRef.current ? anchorRef.current : null;
    ctx.clearRect(0, 0, w, h);
    if (drawingRef.current) {
      const pts = pointsRef.current;
      if (anchor && pts.length >= 1) drawElasticTether(ctx, anchor, pts[0]!.x, pts[0]!.y, inkRef.current.color, 0.82);
      if (pts.length === 1) { drawNibDot(ctx, pts[0]!.x, pts[0]!.y, inkRef.current.color, 1); return; }
      if (pts.length < 2) return;
      const first = pts[0]!, last = pts[pts.length - 1]!;
      const nearlyClosed = pts.length > 10 && Math.hypot(last.x - first.x, last.y - first.y) < CLOSE_FILL_DIST_PX;
      drawSpline(ctx, w, h, pts, inkRef.current, 1, nearlyClosed, false);
      return;
    }
    if (armedRef.current && anchor && hoverRef.current.active) {
      drawElasticTether(ctx, anchor, hoverRef.current.x, hoverRef.current.y, inkRef.current.color, 0.68);
    }
  };
  const scheduleDraw = () => {
    needsDrawRef.current = true;
    if (drawRafRef.current) return;
    if (typeof requestAnimationFrame === "function") drawRafRef.current = requestAnimationFrame(flushDraw);
    else flushDraw();
  };
  const releaseCapture = (el: HTMLCanvasElement | null) => {
    const pid = pointerIdRef.current; pointerIdRef.current = null;
    if (!el || pid === null) return;
    try { if (typeof el.hasPointerCapture !== "function" || el.hasPointerCapture(pid)) el.releasePointerCapture(pid); } catch { /* released */ }
  };
  const abortDrawing = (preserveHandoff = false) => {
    hoverRef.current.active = false;
    if (!drawingRef.current) { stopDrawRaf(); if (!(preserveHandoff && handoffRef.current)) { stopAnim(); clearCanvas(); } return; }
    drawingRef.current = false; pointsRef.current = []; releaseCapture(canvasRef.current); stopDrawRaf(); stopAnim(); clearCanvas();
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
    if (drawingRef.current || (armedRef.current && crossRef.current && anchorRef.current && hoverRef.current.active)) scheduleDraw();
  };

  useEffect(() => {
    inkRef.current = resolveInkStyle(canvasRef.current, crossMode, accentInk);
    if (armed) { syncCanvasSize(); if (!crossMode || !anchorRect) { hoverRef.current.active = false; if (!drawingRef.current && !handoffRef.current) clearCanvas(); } }
    else abortDrawing(true);
  }, [armed, crossMode, anchorRect, accentInk]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    syncCanvasSize();
    inkRef.current = resolveInkStyle(canvasRef.current, crossRef.current, accentRef.current);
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
      dprMql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      if (typeof dprMql.addEventListener === "function") dprMql.addEventListener("change", onDprChange);
    };
    bindDprMedia();
    const mo = typeof MutationObserver === "function" && typeof document !== "undefined"
      ? new MutationObserver(() => { inkRef.current = resolveInkStyle(canvasRef.current, crossRef.current, accentRef.current); }) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    const onBlur = () => abortDrawing(false);
    window.addEventListener("blur", onBlur);
    return () => {
      ro?.disconnect(); mo?.disconnect(); unbindDprMedia();
      window.removeEventListener("resize", scheduleResize); window.removeEventListener("blur", onBlur);
      cancelRaf(resizeRafRef.current); resizeRafRef.current = 0;
      stopDrawRaf(); stopAnim(); releaseCapture(canvasRef.current);
    };
  }, []);

  const animateRelease = (pts: readonly LassoPoint[], mode: "handoff" | "fade") => {
    stopAnim();
    if (prefersReduced() || pts.length < 2 || typeof requestAnimationFrame !== "function") { clearCanvas(); return; }
    const duration = mode === "handoff" ? HANDOFF_DURATION_MS : FADE_DURATION_MS;
    handoffRef.current = mode === "handoff";
    const style = inkRef.current, { w, h } = sizeRef.current;
    if (ctxRef.current) drawSpline(ctxRef.current, w, h, pts, style, 1, mode === "handoff");
    let elapsed = 0, lastT = typeof performance !== "undefined" ? performance.now() : Date.now();
    const frame = (now: number) => {
      elapsed += Math.min(50, Math.max(1, now - lastT)); lastT = now;
      const t = Math.min(1, elapsed / duration), ctx = ctxRef.current;
      if (!ctx || t >= 1) { animRafRef.current = 0; handoffRef.current = false; clearCanvas(); return; }
      drawSpline(ctx, w, h, pts, style, 1 - t, mode === "handoff");
      animRafRef.current = requestAnimationFrame(frame);
    };
    animRafRef.current = requestAnimationFrame(frame);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!armed || e.button !== 0 || drawingRef.current || !e.isPrimary) return;
    stopDrawRaf(); stopAnim(); syncCanvasSize();
    inkRef.current = resolveInkStyle(canvasRef.current, crossRef.current, accentInk);
    drawingRef.current = true; pointerIdRef.current = e.pointerId; hoverRef.current.active = false;
    try { canvasRef.current?.setPointerCapture(e.pointerId); } catch { /* headless */ }
    const { x, y } = clampToViewport(e.clientX, e.clientY);
    const pt: LassoPoint = { x, y, t: typeof performance !== "undefined" ? performance.now() : Date.now(), w: 3.0 };
    pointsRef.current = [pt];
    needsDrawRef.current = true; flushDraw();
    cbRef.current.onStrokeStart?.(pt);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) {
      if (!armed || !crossRef.current || !anchorRef.current) return;
      const { x, y } = clampToViewport(e.clientX, e.clientY);
      hoverRef.current = { active: true, x, y }; scheduleDraw(); return;
    }
    if (pointerIdRef.current !== e.pointerId) return;
    const pts = pointsRef.current, last = pts[pts.length - 1];
    if (!last) return;
    const { x, y } = clampToViewport(e.clientX, e.clientY), dist = Math.hypot(x - last.x, y - last.y);
    if (dist < MIN_STEP_PX) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const pt: LassoPoint = { x, y, t: now, w: clamp(3.9 - (dist / Math.max(4, now - last.t)) * 0.9, 2.1, 4.4) };
    pts.push(pt);
    if (pts.length === 2) { needsDrawRef.current = true; flushDraw(); } else scheduleDraw();
    cbRef.current.onStrokeMove?.(pt);
  };

  const handlePointerLeave = () => {
    if (drawingRef.current || !hoverRef.current.active) return;
    hoverRef.current.active = false; stopDrawRaf(); clearCanvas();
  };

  const finishStroke = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (!drawingRef.current || pointerIdRef.current !== e.pointerId) return;
    drawingRef.current = false; releaseCapture(canvasRef.current); stopDrawRaf();
    const clampedPts = pointsRef.current.map((p) => { const c = clampToViewport(p.x, p.y); return c.x === p.x && c.y === p.y ? p : { ...p, x: c.x, y: c.y }; });
    pointsRef.current = [];
    if (cancelled) { animateRelease(clampedPts, "fade"); return; }
    if (!isValidLassoGesture(clampedPts)) { animateRelease(clampedPts, "fade"); cbRef.current.onEmptyScribble(); return; }
    animateRelease(clampedPts, "handoff");
    cbRef.current.onStrokeComplete(clampedPts);
  };

  return (
    <canvas
      ref={canvasRef} className="lasso-ink-canvas" data-armed={armed ? "true" : "false"} data-cross={crossMode ? "true" : "false"}
      data-lasso-chrome="true" aria-hidden="true" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave} onPointerUp={(e) => finishStroke(e, false)} onPointerCancel={(e) => finishStroke(e, true)}
    />
  );
}

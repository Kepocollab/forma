/**
 * Pure geometry, gesture validation, SVG path synthesis, and 0-px occlusion placement for "Tracé".
 * Zero DOM measurements and zero `getPointAtLength()` calls — safe at 120 Hz.
 */
import {
  LASSO_MIN_SPAN_PX,
  type LassoPlacement,
  type LassoPlacementSide,
  type LassoPoint,
  type LassoRect,
  type LassoSafeInsets,
  type LassoViewport,
} from "./lassoTypes";

const MIN_POINTS = 3;
const MIN_PERIMETER_PX = LASSO_MIN_SPAN_PX * 3;
const MOBILE_BREAKPOINT = 639;
const SURFACE_GAP = 16;
const WIRE_EDGE_PAD = 12;
const KAPPA = 0.55228475;

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));
const round1 = (n: number): number => Math.round(n * 10) / 10;

export type Point2D = Pick<LassoPoint, "x" | "y">;

/** Computes the tight axis-aligned bounding box of a stroke; returns `null` if empty. */
export function computeLassoBounds(points: readonly Point2D[]): LassoRect | null {
  let minX = Number.POSITIVE_INFINITY, minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY, maxY = Number.NEGATIVE_INFINITY;
  let count = 0;
  for (const pt of points) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
    count += 1;
  }
  return count > 0 ? { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) } : null;
}

/** Total Euclidean path length of a gesture stroke in pixels. */
export function computeLassoPerimeter(points: readonly Point2D[]): number {
  let length = 0;
  let prev: Point2D | null = null;
  for (const pt of points) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (prev) length += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    prev = pt;
  }
  return length;
}

/**
 * Validates that a gesture encloses a real region (`>= 24px` wide AND tall, diagonal & perimeter
 * above micro-scribble threshold). Rejected gestures trigger Trait `hmm` with zero network call.
 */
export function isValidLassoGesture(points: readonly Point2D[]): boolean {
  if (points.length < MIN_POINTS) return false;
  const b = computeLassoBounds(points);
  if (!b || b.w < LASSO_MIN_SPAN_PX || b.h < LASSO_MIN_SPAN_PX) return false;
  if (Math.hypot(b.w, b.h) < LASSO_MIN_SPAN_PX * Math.SQRT2) return false;
  return computeLassoPerimeter(points) >= MIN_PERIMETER_PX;
}

/** Exact overlap area in square pixels between two axis-aligned rectangles. */
export function rectIntersectionArea(a: LassoRect, b: LassoRect): number {
  if (a.w <= 0 || a.h <= 0 || b.w <= 0 || b.h <= 0) return 0;
  const ow = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ow > 0 && oh > 0 ? ow * oh : 0;
}

/** Ratio of `blockRect` area covered by `lassoRect` (`0..1`). Include when `>= 0.20`. */
export function rectIntersectionRatio(blockRect: LassoRect, lassoRect: LassoRect): number {
  const area = blockRect.w * blockRect.h;
  return area > 0 && Number.isFinite(area) ? rectIntersectionArea(blockRect, lassoRect) / area : 0;
}

/** Clamps a rectangle inside the viewport with optional edge padding. */
export function clampRectToViewport(rect: LassoRect, viewport: LassoViewport, pad = 0): LassoRect {
  const maxW = Math.max(0, viewport.vw - pad * 2);
  const maxH = Math.max(0, viewport.vh - pad * 2);
  const x0 = clamp(rect.x, pad, pad + maxW);
  const y0 = clamp(rect.y, pad, pad + maxH);
  const x1 = clamp(rect.x + Math.max(0, rect.w), x0, pad + maxW);
  const y1 = clamp(rect.y + Math.max(0, rect.h), y0, pad + maxH);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Shifts a floating panel's `(x, y)` origin inside safe viewport insets without clipping under TopBar/taskbar. */
export function shiftRectIntoSafeBounds(
  rect: LassoRect,
  viewport: LassoViewport,
  safe: LassoSafeInsets,
): { x: number; y: number } {
  const left = Math.max(0, safe.left ?? 0);
  const right = Math.max(0, safe.right ?? 0);
  const top = Math.max(0, safe.top ?? 0);
  const bottom = Math.max(0, safe.bottom ?? 0);
  const w = Number.isFinite(rect.w) ? Math.max(0, rect.w) : 0;
  const h = Number.isFinite(rect.h) ? Math.max(0, rect.h) : 0;
  const maxX = Math.max(left, viewport.vw - right - w);
  const maxY = Math.max(top, viewport.vh - bottom - h);
  const rx = Number.isFinite(rect.x) ? rect.x : left;
  const ry = Number.isFinite(rect.y) ? rect.y : top;
  return { x: clamp(rx, left, maxX), y: clamp(ry, top, maxY) };
}

/**
 * Generates a closed, hand-drawn organic oval SVG path around `rect` padded by `pad` px.
 * Compatible with SVG `pathLength="1"` (`stroke-dasharray: 1`) for 120 Hz GPU reveal/exit.
 */
export function organicOvalPath(rect: LassoRect, pad = 6): string {
  const p = Math.max(0, pad);
  const rx = Math.max(6, rect.w / 2 + p);
  const ry = Math.max(6, rect.h / 2 + p);
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const skewX = Math.sin(cx * 0.031 + cy * 0.017 + rx * 0.013) * Math.min(3.5, rx * 0.035);
  const skewY = Math.cos(cx * 0.019 - cy * 0.029) * Math.min(3.5, ry * 0.035);

  const top = { x: cx + skewX, y: cy - ry - skewY * 0.4 };
  const right = { x: cx + rx + skewX * 0.4, y: cy + skewY };
  const bottom = { x: cx - skewX * 0.7, y: cy + ry + skewY * 0.35 };
  const left = { x: cx - rx - skewX * 0.35, y: cy - skewY * 0.7 };
  const kx = rx * KAPPA, ky = ry * KAPPA;
  const f = (pt: Point2D) => `${round1(pt.x)} ${round1(pt.y)}`;

  return [
    `M ${f(top)}`,
    `C ${f({ x: top.x + kx * 1.03, y: top.y })} ${f({ x: right.x, y: right.y - ky * 0.96 })} ${f(right)}`,
    `C ${f({ x: right.x, y: right.y + ky * 1.04 })} ${f({ x: bottom.x + kx * 0.97, y: bottom.y })} ${f(bottom)}`,
    `C ${f({ x: bottom.x - kx * 1.02, y: bottom.y })} ${f({ x: left.x, y: left.y + ky * 0.98 })} ${f(left)}`,
    `C ${f({ x: left.x, y: left.y - ky * 1.03 })} ${f({ x: top.x - kx * 0.97, y: top.y })} ${f(top)}`,
    "Z",
  ].join(" ");
}

/** Pure analytic cubic Bézier sampler (`0 <= t <= 1`) — avoids SVG `getPointAtLength()`. */
export function sampleCubicBezier(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, t: number): Point2D {
  const u = clamp(t, 0, 1), inv = 1 - u, inv2 = inv * inv, u2 = u * u;
  return {
    x: inv2 * inv * p0.x + 3 * inv2 * u * p1.x + 3 * inv * u2 * p2.x + u2 * u * p3.x,
    y: inv2 * inv * p0.y + 3 * inv2 * u * p1.y + 3 * inv * u2 * p2.y + u2 * u * p3.y,
  };
}

function edgeAnchor(from: LassoRect, toward: Point2D): Point2D {
  const cx = from.x + from.w / 2, cy = from.y + from.h / 2;
  const dx = toward.x - cx, dy = toward.y - cy;
  if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) return { x: from.x + from.w, y: cy };
  const scale = 1 / Math.max(Math.abs(dx) / Math.max(1, from.w / 2), Math.abs(dy) / Math.max(1, from.h / 2));
  return { x: cx + dx * scale, y: cy + dy * scale };
}

/** Smooth cubic Bézier ink wire connecting two circled regions, bounded strictly within the viewport. */
export function doubleLassoWirePath(rectA: LassoRect, rectB: LassoRect, viewportW: number, viewportH?: number): string {
  const cxA = rectA.x + rectA.w / 2, cyA = rectA.y + rectA.h / 2;
  const cxB = rectB.x + rectB.w / 2, cyB = rectB.y + rectB.h / 2;
  const gapX = Math.max(rectB.x - (rectA.x + rectA.w), rectA.x - (rectB.x + rectB.w));
  const sameRow = Math.abs(cyA - cyB) < Math.max(rectA.h, rectB.h) * 0.65 && gapX > 24;
  const p0 = sameRow ? { x: cxA, y: rectA.y } : edgeAnchor(rectA, { x: cxB, y: cyB });
  const p3 = sameRow ? { x: cxB, y: rectB.y } : edgeAnchor(rectB, { x: cxA, y: cyA });
  const dx = p3.x - p0.x, dy = p3.y - p0.y, dist = Math.hypot(dx, dy);
  const bow = sameRow ? Math.min(48, Math.max(24, dist * 0.12)) : Math.min(54, Math.max(18, dist * 0.16));
  const nx = sameRow ? 0 : (dist > 1 ? -dy / dist : 0);
  const ny = sameRow ? -1 : (dist > 1 ? dx / dist : -1);
  const sign = sameRow ? 1 : (ny <= 0 ? 1 : -1);

  const minX = Math.min(WIRE_EDGE_PAD, viewportW / 2);
  const maxX = Math.max(minX, viewportW - WIRE_EDGE_PAD);
  const cx = (x: number) => round1(clamp(x, minX, maxX));
  const cy = (y: number) =>
    viewportH !== undefined ? round1(clamp(y, WIRE_EDGE_PAD, Math.max(WIRE_EDGE_PAD, viewportH - WIRE_EDGE_PAD))) : round1(Math.max(WIRE_EDGE_PAD, y));

  const s0 = { x: cx(p0.x), y: cy(p0.y) }, s3 = { x: cx(p3.x), y: cy(p3.y) };
  const c1 = { x: cx(s0.x + dx * 0.33 + nx * bow * sign), y: cy(s0.y + dy * 0.33 + ny * bow * sign) };
  const c2 = { x: cx(s0.x + dx * 0.67 + nx * bow * sign), y: cy(s0.y + dy * 0.67 + ny * bow * sign) };
  return `M ${s0.x} ${s0.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${s3.x} ${s3.y}`;
}

interface PlacementCandidate {
  readonly rect: LassoRect;
  readonly side: LassoPlacementSide;
  readonly priority: number;
  readonly shrunk: boolean;
}

const totalOverlap = (rect: LassoRect, obstacles: readonly LassoRect[]): number =>
  obstacles.reduce((sum, obs) => sum + rectIntersectionArea(rect, obs), 0);

function buildSafeBox(viewport: LassoViewport, insets?: LassoSafeInsets): LassoRect {
  const isMobile = viewport.vw <= MOBILE_BREAKPOINT;
  const top = Math.max(0, insets?.top ?? (isMobile ? 64 : 58));
  const bottom = Math.max(0, insets?.bottom ?? (isMobile ? 16 : 66));
  const left = Math.max(0, insets?.left ?? 16);
  const right = Math.max(0, insets?.right ?? 16);
  return { x: left, y: top, w: Math.max(120, viewport.vw - left - right), h: Math.max(120, viewport.vh - top - bottom) };
}

/**
 * Places the Lasso result surface with strict `0 px` occlusion against `targetRect`, `TopBar`,
 * `NativeDock`, `WindowsTaskbar`, and any caller-provided obstacles across desktop and mobile.
 */
export function computeLassoSurfacePlacement(
  targetRect: LassoRect,
  panelSize: { readonly w: number; readonly h: number },
  viewport: LassoViewport,
  safeInsets?: LassoSafeInsets,
  minSlotH = 200,
): LassoPlacement {
  const safe = buildSafeBox(viewport, safeInsets);
  const obstacles: LassoRect[] = [targetRect, ...(safeInsets?.obstacles ?? [])];
  const fullW = Math.min(Math.max(220, panelSize.w), safe.w);
  const fullH = Math.min(Math.max(160, panelSize.h), safe.h);

  if (viewport.vw <= MOBILE_BREAKPOINT) {
    const sheetW = safe.w;
    const sheetH = Math.min(fullH, Math.max(160, Math.floor(safe.h * 0.56)));
    const belowY = targetRect.y + targetRect.h + SURFACE_GAP;
    const belowMaxH = safe.y + safe.h - belowY;
    const aboveMaxH = targetRect.y - SURFACE_GAP - safe.y;
    const opts: LassoRect[] = [
      { x: safe.x, y: safe.y + safe.h - sheetH, w: sheetW, h: sheetH },
      ...(belowMaxH >= 140 ? [{ x: safe.x, y: belowY, w: sheetW, h: Math.min(sheetH, belowMaxH) }] : []),
      ...(aboveMaxH >= 140 ? [{ x: safe.x, y: Math.max(safe.y, targetRect.y - SURFACE_GAP - Math.min(sheetH, aboveMaxH)), w: sheetW, h: Math.min(sheetH, aboveMaxH) }] : []),
      { x: safe.x, y: safe.y, w: sheetW, h: sheetH },
    ];
    let best = opts[0]!, bestHit = totalOverlap(best, obstacles);
    for (const c of opts) {
      const hit = totalOverlap(c, obstacles);
      if (hit < bestHit) { best = c; bestHit = hit; }
      if (bestHit === 0) break;
    }
    return { ...best, side: "sheet", occluded: bestHit > 0 };
  }

  const sR = safe.x + safe.w, sB = safe.y + safe.h;
  const clampX = (x: number, w: number) => clamp(Math.round(x), safe.x, Math.max(safe.x, sR - w));
  const clampY = (y: number, h: number) => clamp(Math.round(y), safe.y, Math.max(safe.y, sB - h));
  const yAnchors = (h: number) => [clampY(targetRect.y, h), safe.y, clampY(sB - h, h)];
  const xAnchors = (w: number) => [clampX(targetRect.x, w), safe.x, clampX(sR - w, w)];

  const cands: PlacementCandidate[] = [];
  const push = (side: LassoPlacementSide, priority: number, avail: number, minSpan: number, build: (span: number) => LassoRect[]) => {
    if (avail < minSpan) return;
    const full = side === "right" || side === "left" ? fullW : fullH;
    const span = Math.min(full, Math.floor(avail));
    for (const rect of build(span)) cands.push({ rect, side, priority, shrunk: span < full });
  };

  const minVertSlot = Math.max(200, minSlotH);
  push("right", 0, sR - (targetRect.x + targetRect.w + SURFACE_GAP), 220, (w) =>
    yAnchors(fullH).map((y) => ({ x: Math.round(targetRect.x + targetRect.w + SURFACE_GAP), y, w, h: fullH })));
  push("left", 1, targetRect.x - SURFACE_GAP - safe.x, 220, (w) =>
    yAnchors(fullH).map((y) => ({ x: Math.round(targetRect.x - SURFACE_GAP - w), y, w, h: fullH })));
  push("bottom", 2, sB - (targetRect.y + targetRect.h + SURFACE_GAP), minVertSlot, (h) =>
    xAnchors(fullW).map((x) => ({ x, y: Math.round(targetRect.y + targetRect.h + SURFACE_GAP), w: fullW, h })));
  push("top", 3, targetRect.y - SURFACE_GAP - safe.y, minVertSlot, (h) =>
    xAnchors(fullW).map((x) => ({ x, y: Math.round(targetRect.y - SURFACE_GAP - h), w: fullW, h })));
  cands.push({ rect: { x: clampX(sR - fullW, fullW), y: safe.y, w: fullW, h: fullH }, side: "right", priority: 4, shrunk: false });

  const MIN_COMFORTABLE_SIDE_W = 360;
  let winner = cands[0]!, winnerScore = Number.POSITIVE_INFINITY;
  for (const c of cands) {
    const isSide = c.side === "left" || c.side === "right";
    const narrowSidePenalty = isSide && c.rect.w < Math.min(MIN_COMFORTABLE_SIDE_W, fullW) ? 25 : 0;
    const score = totalOverlap(c.rect, obstacles) * 10_000 + narrowSidePenalty + (c.shrunk ? 10 : 0) + c.priority;
    if (score < winnerScore) { winner = c; winnerScore = score; }
  }
  return { ...winner.rect, side: winner.side, occluded: totalOverlap(winner.rect, obstacles) > 0 };
}

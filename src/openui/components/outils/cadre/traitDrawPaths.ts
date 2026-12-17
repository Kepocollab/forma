/* Échantillonnage unique des chemins de tracé AVANT la boucle rAF (zéro reflow/DOM read en rAF). */
import { clamp, lerp } from "./outilKit";

export interface SampledStroke {
  readonly pts: Float32Array;
  readonly cum: Float32Array;
  readonly len: number;
  readonly d: string;
  readonly kind: string;
  el?: SVGPathElement;
  L?: number;
}

export interface RectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Pen target anticipation constant (k = 24 s^-1) so the exponentially damped
 * Trait nib (`1 - exp(-dt * 24)`) lands directly on the drawing tip without trailing behind.
 */
export function computePenLead(speed: number): number {
  const safe = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  return safe / 24;
}

/** Samples a rounded rectangle outline into a flat `[x0, y0, x1, y1, ...]` array. */
export function rrPts(x: number, y: number, w: number, h: number, radius: number): number[] {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const pts: number[] = [x + r, y];
  const pushLine = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 8));
    for (let i = 1; i <= n; i += 1) {
      pts.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
    }
  };
  const pushArc = (cx: number, cy: number, a0: number) => {
    if (!r) return;
    for (let i = 1; i <= 6; i += 1) {
      const a = a0 + (Math.PI / 2) * (i / 6);
      pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  };
  pushLine(x + r, y, x + w - r, y);
  pushArc(x + w - r, y + r, -Math.PI / 2);
  pushLine(x + w, y + r, x + w, y + h - r);
  pushArc(x + w - r, y + h - r, 0);
  pushLine(x + w - r, y + h, x + r, y + h);
  pushArc(x + r, y + h - r, Math.PI / 2);
  pushLine(x, y + h - r, x, y + r);
  pushArc(x + r, y + r, Math.PI);
  return pts;
}

/** Samples a straight line segment into a flat `[x0, y0, ...]` coordinate list. */
export function linePts(x0: number, y0: number, x1: number, y1: number): number[] {
  const pts: number[] = [x0, y0];
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 8));
  for (let i = 1; i <= n; i += 1) {
    pts.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
  }
  return pts;
}

/** Samples an SVG geometry element in object-local coordinates once before animation starts. */
export function svgPts(el: SVGGeometryElement, rect: Pick<RectLike, "left" | "top">): number[] | null {
  const len = typeof el.getTotalLength === "function" ? el.getTotalLength() : 0;
  const ctm = typeof el.getScreenCTM === "function" ? el.getScreenCTM() : null;
  if (!len || !ctm) return null;
  const scale = Math.hypot(ctm.a, ctm.b) || 1;
  const n = clamp(Math.ceil(len / 3), 24, 900);
  const stepPx = (len / n) * scale;
  const jump = Math.max(5, stepPx * 2.6);
  const out: number[] = [];
  let px: number | null = null;
  let py: number | null = null;
  for (let i = 0; i <= n; i += 1) {
    const pt = el.getPointAtLength((len * i) / n);
    const lx = pt.x * ctm.a + pt.y * ctm.c + ctm.e - rect.left;
    const ly = pt.x * ctm.b + pt.y * ctm.d + ctm.f - rect.top;
    if (px !== null && py !== null && Math.hypot(lx - px, ly - py) > jump) {
      out.push(NaN, NaN);
    }
    out.push(lx, ly);
    px = lx;
    py = ly;
  }
  return out;
}

/** Compiles flat points into cumulative arc-length tables and an SVG `d` string. */
export function buildStroke(flat: readonly number[], kind = "struct"): SampledStroke {
  const pts = new Float32Array(flat);
  const count = Math.floor(pts.length / 2);
  const cum = new Float32Array(count);
  let total = 0;
  let d = "";
  let pen: "M" | "L" = "M";
  for (let i = 0; i < count; i += 1) {
    const x = pts[i * 2] ?? NaN;
    const y = pts[i * 2 + 1] ?? NaN;
    if (Number.isNaN(x) || Number.isNaN(y)) {
      cum[i] = total;
      pen = "M";
      continue;
    }
    const prevX = i > 0 ? (pts[i * 2 - 2] ?? NaN) : NaN;
    const prevY = i > 0 ? (pts[i * 2 - 1] ?? NaN) : NaN;
    if (i > 0 && !Number.isNaN(prevX) && !Number.isNaN(prevY)) {
      total += Math.hypot(x - prevX, y - prevY);
    }
    cum[i] = total;
    d += `${pen}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = "L";
  }
  return { pts, cum, len: total, d, kind };
}

/** Evaluates `[x, y]` along a pre-sampled stroke at normalized progress `u in [0, 1]`. */
export function sampleStrokeAt(stroke: SampledStroke, u: number): [number, number] {
  if (stroke.cum.length === 0) return [0, 0];
  const target = clamp(u, 0, 1) * stroke.len;
  let lo = 0;
  let hi = stroke.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((stroke.cum[mid] ?? 0) < target) lo = mid + 1;
    else hi = mid;
  }
  let i = lo;
  while (i > 0 && Number.isNaN(stroke.pts[i * 2] ?? NaN)) i -= 1;
  let j = Math.max(0, i - 1);
  while (j > 0 && Number.isNaN(stroke.pts[j * 2] ?? NaN)) j -= 1;
  const ci = stroke.cum[i] ?? 0;
  const cj = stroke.cum[j] ?? 0;
  const span = ci - cj;
  const f = span > 0 ? clamp((target - cj) / span, 0, 1) : 1;
  const x = lerp(stroke.pts[j * 2] ?? 0, stroke.pts[i * 2] ?? 0, f);
  const y = lerp(stroke.pts[j * 2 + 1] ?? 0, stroke.pts[i * 2 + 1] ?? 0, f);
  return [x, y];
}

function isSvgGeometry(el: Element): el is SVGGeometryElement {
  return (
    (typeof SVGGeometryElement !== "undefined" && el instanceof SVGGeometryElement) ||
    ("getTotalLength" in el && "getPointAtLength" in el)
  );
}

/** Collects contour + `[data-sk]` strokes once before rAF using a pre-measured `objRect`. */
export function collectStrokes(objEl: HTMLElement, objRect: RectLike): SampledStroke[] {
  const out: SampledStroke[] = [];
  const push = (flat: readonly number[] | null, kind: string) => {
    if (!flat || flat.length < 4) return;
    const stroke = buildStroke(flat, kind);
    if (stroke.len > 6) out.push(stroke);
  };
  if (!objEl.hasAttribute("data-sk-nocontour")) {
    const r = parseFloat(getComputedStyle(objEl).borderTopLeftRadius) || 10;
    push(rrPts(0.5, 0.5, Math.max(2, objRect.width - 1), Math.max(2, objRect.height - 1), r), "contour");
  }
  objEl.querySelectorAll<HTMLElement | SVGElement>("[data-sk]").forEach((el) => {
    if (el.getClientRects().length === 0) return;
    const kind = el.getAttribute("data-sk") || "struct";
    if (isSvgGeometry(el)) {
      push(svgPts(el, objRect), kind);
      return;
    }
    const r = el.getBoundingClientRect();
    const x = r.left - objRect.left;
    const y = r.top - objRect.top;
    const w = r.width;
    const h = r.height;
    const shape = el.getAttribute("data-sk-shape") || "box";
    if (shape === "top") push(linePts(x, y, x + w, y), kind);
    else if (shape === "bottom") push(linePts(x, y + h, x + w, y + h), kind);
    else if (shape === "left") push(linePts(x, y, x, y + h), kind);
    else if (shape === "right") push(linePts(x + w, y, x + w, y + h), kind);
    else push(rrPts(x, y, w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0), kind);
  });
  return out;
}

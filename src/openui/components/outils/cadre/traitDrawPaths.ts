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

export interface SvgAlignContext {
  readonly pCx: number;
  readonly pCy: number;
  readonly ownerCx: number;
  readonly ownerCy: number;
  readonly z: number;
}

/**
 * Pen target anticipation constant (k = 24 s^-1) so the exponentially damped
 * Trait nib (`1 - exp(-dt * 24)`) lands directly on the drawing tip without trailing behind.
 */
export function computePenLead(speed: number): number {
  const safe = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  return safe / 24;
}

/** Reads effective ancestor CSS zoom factor for `objEl`, falling back to rect/offsetWidth ratio. */
export function resolveEffectiveZoom(objEl: HTMLElement, objRect: Pick<RectLike, "width">): number {
  let prod = 1;
  let foundZoom = false;
  if (typeof getComputedStyle === "function") {
    let cur: HTMLElement | null = objEl;
    while (cur) {
      const raw = (getComputedStyle(cur) as CSSStyleDeclaration & { zoom?: string }).zoom;
      const trimmed = raw ? raw.trim() : "";
      const num = trimmed && trimmed !== "normal" ? Number.parseFloat(trimmed) : NaN;
      const parsed = Number.isFinite(num) ? (trimmed.endsWith("%") ? num / 100 : num) : NaN;
      if (Number.isFinite(parsed) && parsed > 0.1 && Math.abs(parsed - 1) > 0.001) {
        prod *= parsed;
        foundZoom = true;
      }
      cur = cur.parentElement;
    }
  }
  if (foundZoom && Number.isFinite(prod) && prod > 0.1) return prod;
  if (objEl.offsetWidth > 0 && objRect.width > 0) {
    const ratio = objRect.width / objEl.offsetWidth;
    if (Number.isFinite(ratio) && ratio > 0.1 && Math.abs(ratio - 1) > 0.01) return ratio;
  }
  return 1;
}

/** Computes a zoom-safe affine correction aligning SVG `getScreenCTM()` points onto `ownerRect`. */
export function computeSvgAlignContext(
  vb: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null,
  ownerCtm: DOMMatrix | null,
  ownerRect: RectLike,
  preserveAspectRatio = "xMidYMid meet",
): SvgAlignContext | null {
  if (!vb || !ownerCtm || vb.width <= 0 || vb.height <= 0 || ownerRect.width <= 0 || ownerRect.height <= 0) return null;
  const corners = [
    [vb.x, vb.y],
    [vb.x + vb.width, vb.y],
    [vb.x, vb.y + vb.height],
    [vb.x + vb.width, vb.y + vb.height],
  ] as const;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [cx, cy] of corners) {
    const px = cx * ownerCtm.a + cy * ownerCtm.c + ownerCtm.e;
    const py = cx * ownerCtm.b + cy * ownerCtm.d + ownerCtm.f;
    if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const pW = maxX - minX, pH = maxY - minY;
  if (pW <= 0 || pH <= 0) return null;
  const ratioX = ownerRect.width / pW, ratioY = ownerRect.height / pH;
  const mode = preserveAspectRatio.toLowerCase();
  const zRaw = mode.includes("slice") ? Math.max(ratioX, ratioY) : mode.includes("none") ? (ratioX + ratioY) / 2 : Math.min(ratioX, ratioY);
  const z = Number.isFinite(zRaw) && zRaw > 0.1 && Math.abs(zRaw - 1) > 0.015 ? zRaw : 1;
  return { pCx: (minX + maxX) / 2, pCy: (minY + maxY) / 2, ownerCx: ownerRect.left + ownerRect.width / 2, ownerCy: ownerRect.top + ownerRect.height / 2, z };
}

/** Projects a raw `getScreenCTM()` screen point through an optional zoom-correction context. */
export function alignSvgPointToRect(rawX: number, rawY: number, ctx: SvgAlignContext | null): [number, number] {
  if (!ctx) return [rawX, rawY];
  const needsShift = ctx.z !== 1 || Math.abs(ctx.ownerCx - ctx.pCx) > 1.5 || Math.abs(ctx.ownerCy - ctx.pCy) > 1.5;
  if (!needsShift) return [rawX, rawY];
  return [ctx.ownerCx + (rawX - ctx.pCx) * ctx.z, ctx.ownerCy + (rawY - ctx.pCy) * ctx.z];
}

/** Samples a rounded rectangle outline into a flat `[x0, y0, x1, y1, ...]` array. */
export function rrPts(x: number, y: number, w: number, h: number, radius: number): number[] {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const pts: number[] = [x + r, y];
  const pushLine = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 8));
    for (let i = 1; i <= n; i += 1) pts.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
  };
  const pushArc = (cx: number, cy: number, a0: number) => {
    if (!r) return;
    for (let i = 1; i <= 6; i += 1) {
      const a = a0 + (Math.PI / 2) * (i / 6);
      pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  };
  pushLine(x + r, y, x + w - r, y); pushArc(x + w - r, y + r, -Math.PI / 2);
  pushLine(x + w, y + r, x + w, y + h - r); pushArc(x + w - r, y + h - r, 0);
  pushLine(x + w - r, y + h, x + r, y + h); pushArc(x + r, y + h - r, Math.PI / 2);
  pushLine(x, y + h - r, x, y + r); pushArc(x + r, y + r, Math.PI);
  return pts;
}

/** Samples a straight line segment into a flat `[x0, y0, ...]` coordinate list. */
export function linePts(x0: number, y0: number, x1: number, y1: number): number[] {
  const pts: number[] = [x0, y0];
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 8));
  for (let i = 1; i <= n; i += 1) pts.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
  return pts;
}

/** Samples an SVG geometry element in object-local coordinates once before animation starts. */
export function svgPts(el: SVGGeometryElement, rect: Pick<RectLike, "left" | "top">): number[] | null {
  let len = 0;
  let ctm: DOMMatrix | null = null;
  try {
    len = typeof el.getTotalLength === "function" ? el.getTotalLength() : 0;
    ctm = typeof el.getScreenCTM === "function" ? el.getScreenCTM() : null;
  } catch {
    return null;
  }
  if (!Number.isFinite(len) || len <= 0 || !ctm) return null;
  let alignCtx: SvgAlignContext | null = null;
  try {
    const owner = el.ownerSVGElement;
    if (owner && typeof owner.getBoundingClientRect === "function" && typeof owner.getScreenCTM === "function") {
      const vb = owner.viewBox?.baseVal ?? null;
      alignCtx = computeSvgAlignContext(vb, owner.getScreenCTM(), owner.getBoundingClientRect(), owner.getAttribute("preserveAspectRatio") || "xMidYMid meet");
    }
  } catch { alignCtx = null; }
  const z = alignCtx?.z ?? 1;
  const scale = Math.max(Math.hypot(ctm.a, ctm.b), Math.hypot(ctm.c, ctm.d)) * z || 1;
  const visLen = len * scale;
  const n = clamp(Math.ceil(visLen / 3), 24, 900);
  const jump = Math.max(2.5, (visLen / n) * 2.6);
  const out: number[] = [];
  let px: number | null = null, py: number | null = null;
  for (let i = 0; i <= n; i += 1) {
    let pt: DOMPoint;
    try { pt = el.getPointAtLength((len * i) / n); } catch { return null; }
    const rawX = pt.x * ctm.a + pt.y * ctm.c + ctm.e;
    const rawY = pt.x * ctm.b + pt.y * ctm.d + ctm.f;
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue;
    const [sx, sy] = alignSvgPointToRect(rawX, rawY, alignCtx);
    const lx = sx - rect.left, ly = sy - rect.top;
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue;
    if (px !== null && py !== null && Math.hypot(lx - px, ly - py) > jump) out.push(NaN, NaN);
    out.push(lx, ly);
    px = lx; py = ly;
  }
  return out.length >= 4 ? out : null;
}

/** Compiles flat points into cumulative arc-length tables and an SVG `d` string. */
export function buildStroke(flat: readonly number[], kind = "struct"): SampledStroke {
  const pts = new Float32Array(flat);
  const count = Math.floor(pts.length / 2);
  const cum = new Float32Array(count);
  let total = 0, d = "";
  let pen: "M" | "L" = "M";
  for (let i = 0; i < count; i += 1) {
    const x = pts[i * 2] ?? NaN, y = pts[i * 2 + 1] ?? NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y)) { cum[i] = total; pen = "M"; continue; }
    const prevX = i > 0 ? (pts[i * 2 - 2] ?? NaN) : NaN, prevY = i > 0 ? (pts[i * 2 - 1] ?? NaN) : NaN;
    if (i > 0 && Number.isFinite(prevX) && Number.isFinite(prevY)) total += Math.hypot(x - prevX, y - prevY);
    cum[i] = total;
    d += `${pen}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = "L";
  }
  return { pts, cum, len: total, d, kind };
}

const isFinitePair = (pts: Float32Array, idx: number): boolean =>
  idx >= 0 && idx * 2 + 1 < pts.length && Number.isFinite(pts[idx * 2]!) && Number.isFinite(pts[idx * 2 + 1]!);

/** Evaluates finite `[x, y]` along a pre-sampled stroke at normalized progress `u in [0, 1]`. */
export function sampleStrokeAt(stroke: SampledStroke, u: number): [number, number] {
  const count = Math.min(stroke.cum.length, Math.floor(stroke.pts.length / 2));
  if (count === 0) return [0, 0];
  let firstFinite = -1;
  for (let k = 0; k < count; k += 1) if (isFinitePair(stroke.pts, k)) { firstFinite = k; break; }
  if (firstFinite === -1) return [0, 0];
  const target = clamp(Number.isFinite(u) ? u : 0, 0, 1) * (Number.isFinite(stroke.len) ? stroke.len : 0);
  let lo = firstFinite, hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((stroke.cum[mid] ?? 0) < target) lo = mid + 1;
    else hi = mid;
  }
  let i = lo;
  while (i > firstFinite && !isFinitePair(stroke.pts, i)) i -= 1;
  if (!isFinitePair(stroke.pts, i)) i = firstFinite;
  let j = i - 1;
  while (j >= firstFinite && !isFinitePair(stroke.pts, j)) j -= 1;
  if (!isFinitePair(stroke.pts, j)) return [stroke.pts[i * 2]!, stroke.pts[i * 2 + 1]!];
  const ci = stroke.cum[i] ?? 0, cj = stroke.cum[j] ?? 0, span = ci - cj;
  const f = span > 0 ? clamp((target - cj) / span, 0, 1) : 1;
  const x = lerp(stroke.pts[j * 2]!, stroke.pts[i * 2]!, f);
  const y = lerp(stroke.pts[j * 2 + 1]!, stroke.pts[i * 2 + 1]!, f);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : [stroke.pts[i * 2]!, stroke.pts[i * 2 + 1]!];
}

function isSvgGeometry(el: Element): el is SVGGeometryElement {
  return (typeof SVGGeometryElement !== "undefined" && el instanceof SVGGeometryElement) || ("getTotalLength" in el && "getPointAtLength" in el);
}

/** Collects contour + `[data-sk]` strokes once before rAF using a pre-measured `objRect`. */
export function collectStrokes(objEl: HTMLElement, objRect: RectLike, zoomOverride?: number): SampledStroke[] {
  const out: SampledStroke[] = [];
  const effZoom = zoomOverride && Number.isFinite(zoomOverride) && zoomOverride > 0.1 ? zoomOverride : resolveEffectiveZoom(objEl, objRect);
  const push = (flat: readonly number[] | null, kind: string) => {
    if (!flat || flat.length < 4) return;
    const stroke = buildStroke(flat, kind);
    if (stroke.len > 6) out.push(stroke);
  };
  if (!objEl.hasAttribute("data-sk-nocontour")) {
    const rawR = typeof getComputedStyle === "function" ? parseFloat(getComputedStyle(objEl).borderTopLeftRadius) : NaN;
    const r = (Number.isFinite(rawR) && rawR > 0 ? rawR : 10) * effZoom;
    push(rrPts(0.5, 0.5, Math.max(2, objRect.width - 1), Math.max(2, objRect.height - 1), r), "contour");
  }
  objEl.querySelectorAll<HTMLElement | SVGElement>("[data-sk]").forEach((el) => {
    if (el.getClientRects().length === 0) return;
    const kind = el.getAttribute("data-sk") || "struct";
    if (isSvgGeometry(el)) { push(svgPts(el, objRect), kind); return; }
    const r = el.getBoundingClientRect();
    const x = r.left - objRect.left, y = r.top - objRect.top, w = r.width, h = r.height;
    const shape = el.getAttribute("data-sk-shape") || "box";
    if (shape === "top") push(linePts(x, y, x + w, y), kind);
    else if (shape === "bottom") push(linePts(x, y + h, x + w, y + h), kind);
    else if (shape === "left") push(linePts(x, y, x, y + h), kind);
    else if (shape === "right") push(linePts(x + w, y, x + w, y + h), kind);
    else {
      const rawR = typeof getComputedStyle === "function" ? parseFloat(getComputedStyle(el).borderTopLeftRadius) : NaN;
      push(rrPts(x, y, w, h, Number.isFinite(rawR) && rawR > 0 ? rawR * effZoom : 0), kind);
    }
  });
  return out;
}

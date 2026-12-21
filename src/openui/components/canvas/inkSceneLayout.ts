/**
 * Pure SVG path bounding-box fitter and callout anti-collision solver for `InkScene`.
 * Guarantees AI strokes never bleed outside `viewBox` and overlapping SVG labels separate cleanly.
 */
import { clampNum } from "./canvasKit";

export interface InkViewBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PlacedInkCallout {
  readonly key: string;
  readonly partId: string;
  readonly label: string;
  readonly detail: string;
  readonly num: number;
  readonly x: number;
  readonly y: number;
  readonly safeX: number;
  readonly anchor: "start" | "middle" | "end";
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  hasPoint: boolean;
}

const includePt = (b: Bounds, x: number, y: number): void => {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (!b.hasPoint) { b.minX = x; b.maxX = x; b.minY = y; b.maxY = y; b.hasPoint = true; return; }
  if (x < b.minX) b.minX = x;
  if (x > b.maxX) b.maxX = x;
  if (y < b.minY) b.minY = y;
  if (y > b.maxY) b.maxY = y;
};

/** Samples an SVG elliptical arc (W3C SVG F.6.5 endpoint-to-center) to include true curve extrema. */
function includeArcBounds(
  b: Bounds, x1: number, y1: number, rawRx: number, rawRy: number,
  rotDeg: number, largeArc: number, sweep: number, x2: number, y2: number,
): void {
  includePt(b, x2, y2);
  let rx = Math.abs(rawRx), ry = Math.abs(rawRy);
  if (rx < 1e-6 || ry < 1e-6 || (Math.abs(x1 - x2) < 1e-6 && Math.abs(y1 - y2) < 1e-6)) return;
  const phi = (rotDeg * Math.PI) / 180, cosP = Math.cos(phi), sinP = Math.sin(phi);
  const dx2 = (x1 - x2) / 2, dy2 = (y1 - y2) / 2;
  const x1p = cosP * dx2 + sinP * dy2, y1p = -sinP * dx2 + cosP * dy2;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const rx2 = rx * rx, ry2 = ry * ry, x1p2 = x1p * x1p, y1p2 = y1p * y1p;
  const denom = rx2 * y1p2 + ry2 * x1p2;
  if (denom < 1e-9) return;
  const sq = Math.max(0, (rx2 * ry2 - denom) / denom);
  const coef = (largeArc === sweep ? -1 : 1) * Math.sqrt(sq);
  const cxp = coef * ((rx * y1p) / ry), cyp = coef * (-(ry * x1p) / rx);
  const cx = cosP * cxp - sinP * cyp + (x1 + x2) / 2;
  const cy = sinP * cxp + cosP * cyp + (y1 + y2) / 2;
  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy, len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const a = Math.acos(clampNum(len > 0 ? dot / len : 1, -1, 1));
    return ux * vy - uy * vx < 0 ? -a : a;
  };
  const ux = (x1p - cxp) / rx, uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx, vy = (-y1p - cyp) / ry;
  const t1 = vecAngle(1, 0, ux, uy);
  let dt = vecAngle(ux, uy, vx, vy);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  for (let k = 1; k <= 7; k += 1) {
    const t = t1 + (dt * k) / 8, ct = Math.cos(t), st = Math.sin(t);
    includePt(b, cx + rx * cosP * ct - ry * sinP * st, cy + rx * sinP * ct + ry * cosP * st);
  }
}

/** Walks sanitized space-delimited SVG `d` strings and computes a tight bounding box. */
export function computePathsBounds(paths: readonly string[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const b: Bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0, hasPoint: false };
  for (const d of paths) {
    const toks = d.trim().split(/\s+/);
    let i = 0, cmd = "", cx = 0, cy = 0, sx = 0, sy = 0;
    const nextN = (): number => Number(toks[i++] ?? NaN);
    while (i < toks.length) {
      const tok = toks[i]!;
      if (/^[MmLlHhVvCcSsQqTtAaZz]$/.test(tok)) { cmd = tok; i += 1; if (cmd === "Z" || cmd === "z") { cx = sx; cy = sy; } continue; }
      const up = cmd.toUpperCase(), rel = cmd !== up;
      if (up === "M" || up === "L" || up === "T") {
        const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
        cx = x; cy = y;
        if (up === "M") { sx = x; sy = y; cmd = rel ? "l" : "L"; }
        includePt(b, cx, cy);
      } else if (up === "H") { cx = nextN() + (rel ? cx : 0); includePt(b, cx, cy); }
      else if (up === "V") { cy = nextN() + (rel ? cy : 0); includePt(b, cx, cy); }
      else if (up === "Q" || up === "S") {
        const x1 = nextN() + (rel ? cx : 0), y1 = nextN() + (rel ? cy : 0);
        const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
        includePt(b, x1, y1); includePt(b, x, y); cx = x; cy = y;
      } else if (up === "C") {
        const x1 = nextN() + (rel ? cx : 0), y1 = nextN() + (rel ? cy : 0);
        const x2 = nextN() + (rel ? cx : 0), y2 = nextN() + (rel ? cy : 0);
        const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
        includePt(b, x1, y1); includePt(b, x2, y2); includePt(b, x, y); cx = x; cy = y;
      } else if (up === "A") {
        const rx = nextN(), ry = nextN(), rot = nextN(), la = nextN(), sw = nextN();
        const x = nextN() + (rel ? cx : 0), y = nextN() + (rel ? cy : 0);
        includeArcBounds(b, cx, cy, rx, ry, rot, la, sw, x, y); cx = x; cy = y;
      } else break;
    }
  }
  return b.hasPoint ? { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY } : null;
}

/** Auto-expands nominal `[0..w, 0..h]` viewBox (with safe margin) whenever paths overflow it. */
export function fitInkViewBox(w: number, h: number, paths: readonly string[], pad = 12): InkViewBox {
  const pb = computePathsBounds(paths);
  if (!pb) return { x: 0, y: 0, w, h };
  const minX = pb.minX < 0 ? Math.floor(pb.minX - pad) : 0;
  const minY = pb.minY < 0 ? Math.floor(pb.minY - pad) : 0;
  const maxX = pb.maxX > w ? Math.ceil(pb.maxX + pad) : w;
  const maxY = pb.maxY > h ? Math.ceil(pb.maxY + pad) : h;
  return { x: minX, y: minY, w: Math.max(w, maxX - minX), h: Math.max(h, maxY - minY) };
}

/** Places SVG callouts inside `vb` and vertically repels overlapping labels (`|dx| < 68 && |dy| < 15`) by `>= 15` units. */
export function layoutInkCallouts(
  callouts: ReadonlyArray<{ readonly key: string; readonly partId: string; readonly label: string; readonly detail: string; readonly x: number; readonly y: number; readonly num: number }>,
  vb: InkViewBox,
): PlacedInkCallout[] {
  const minY = vb.y + 16, maxY = Math.max(minY, vb.y + vb.h - 8);
  const items = callouts.map((c, idx) => {
    const x = clampNum(c.x, vb.x + 10, vb.x + vb.w - 10);
    const y = clampNum(c.y, minY, maxY);
    const relX = (x - vb.x) / Math.max(1, vb.w);
    const anchor: "start" | "middle" | "end" = relX > 0.64 ? "end" : relX < 0.34 ? "start" : "middle";
    const safeX = anchor === "start"
      ? Math.max(vb.x + 10, x)
      : anchor === "end"
        ? Math.min(vb.x + vb.w - 10, x)
        : clampNum(x, vb.x + 48, vb.x + vb.w - 48);
    return { ...c, idx, x, y, safeX, anchor };
  });

  const order = items.map((_, i) => i).sort((a, b) => items[a]!.y - items[b]!.y || a - b);
  const MIN_SEP = 16;
  const overlapsX = (a: (typeof items)[number], b: (typeof items)[number]): boolean =>
    Math.min(Math.abs(b.safeX - a.safeX), Math.abs(b.x - a.x)) < 68;
  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false;
    for (let b = 1; b < order.length; b += 1) {
      const lo = items[order[b]!]!;
      let floorY = lo.y;
      for (let a = 0; a < b; a += 1) {
        const hi = items[order[a]!]!;
        if (overlapsX(hi, lo) && hi.y + MIN_SEP > floorY) floorY = hi.y + MIN_SEP;
      }
      const nextLo = clampNum(floorY, minY, maxY);
      if (Math.abs(nextLo - lo.y) > 0.01) { lo.y = nextLo; moved = true; }
    }
    for (let a = order.length - 2; a >= 0; a -= 1) {
      const hi = items[order[a]!]!;
      let ceilY = hi.y;
      for (let b = a + 1; b < order.length; b += 1) {
        const lo = items[order[b]!]!;
        if (overlapsX(hi, lo) && lo.y - MIN_SEP < ceilY) ceilY = lo.y - MIN_SEP;
      }
      const nextHi = clampNum(ceilY, minY, maxY);
      if (Math.abs(nextHi - hi.y) > 0.01) { hi.y = nextHi; moved = true; }
    }
    if (!moved) break;
  }

  return items.map(({ idx: _idx, ...rest }) => rest);
}

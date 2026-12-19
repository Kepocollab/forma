/**
 * Geometry for the hostless liquid skin used on real OS windows.
 * Real windows cannot be DOM-scaled (no jelly): instead a thin liquid rim wraps
 * their whole frame, outside the clip that still removes the window interior.
 */

/** Outward offset (CSS px) of the liquid path when a real window is linked. */
export const REAL_RIM_LINKED = 3.2;
/** Outward offset while hovering a real window: the rim swells to invite the drop. */
export const REAL_RIM_HOVER = 4;
/** Share of the rim kept visible under a ripple trough, so the ring never breaks. */
export const REAL_RIM_FLOOR = 0.3;
/** Rim spring: quick swell, one small bounce on impact, then sleeps at rest. */
export const REAL_RIM_SPRING = { k: 320, c: 26 } as const;

export interface RoundedBox { w: number; h: number; r: number }

export interface PerimeterSamples {
  P: number;
  N: number;
  S: Float32Array;
  PX: Float32Array;
  PY: Float32Array;
  NX: Float32Array;
  NY: Float32Array;
}

/** Sanitizes width, height, and corner radius so SVG paths never invert or emit NaN. */
export function clampRoundedBox(w: number, h: number, r: number): RoundedBox {
  const cw = Number.isFinite(w) && w > 0 ? w : 0;
  const ch = Number.isFinite(h) && h > 0 ? h : 0;
  const cr = Number.isFinite(r) ? Math.max(0, Math.min(r, cw / 2, ch / 2)) : 0;
  return { w: cw, h: ch, r: cr };
}

/** Even-odd clip: the whole svg area minus the window's own rounded box. */
export function windowClipPath(w: number, h: number, r: number): string {
  const b = clampRoundedBox(w, h, r);
  if (b.r === 0) {
    return `M-60,-110H${b.w + 60}V${b.h + 60}H-60Z M0,0H${b.w}V${b.h}H0Z`;
  }
  const { w: cw, h: ch, r: cr } = b;
  return `M-60,-110H${cw + 60}V${ch + 60}H-60Z M${cr},0H${cw - cr}A${cr},${cr} 0 0 1 ${cw},${cr}V${ch - cr}A${cr},${cr} 0 0 1 ${cw - cr},${ch}H${cr}A${cr},${cr} 0 0 1 0,${ch - cr}V${cr}A${cr},${cr} 0 0 1 ${cr},0Z`;
}

/** Effective rim offset: positive only for hostless (real) skins, never negative. */
export function realRim(hostless: boolean, rim: number): number {
  return hostless && Number.isFinite(rim) ? Math.max(0, rim) : 0;
}

/**
 * Outward displacement of the liquid path.
 * DOM windows only rise beyond their edges (exact previous behaviour);
 * real windows keep a continuous rim around the frame even in a ripple trough.
 */
export function realDisplacement(hostless: boolean, rim: number, rise: number): number {
  const safeRise = Number.isFinite(rise) ? rise : 0;
  if (!hostless) return safeRise;
  const base = realRim(true, rim);
  const total = base + safeRise;
  return base > 0.05 ? Math.max(base * REAL_RIM_FLOOR, total) : total;
}

/**
 * Corner-weighted perimeter sampler for a rounded rectangle.
 * Anchors every arc tangent (or sharp-corner miter when r = 0), keeps fine arc steps
 * so quadratic B-spline midpoints never clip inside the window at 1440px-5K sizes,
 * and samples the top edge densely for meniscus & ripple fidelity.
 */
export function sampleRoundedPerimeter(rawW: number, rawH: number, rawR: number): PerimeterSamples {
  const { w, h, r } = clampRoundedBox(rawW, rawH, rawR);
  if (w === 0 || h === 0) {
    const z = new Float32Array(0);
    return { P: 0, N: 0, S: z, PX: z, PY: z, NX: z, NY: z };
  }
  const L = Math.max(0, w - 2 * r), Mh = Math.max(0, h - 2 * r), Q = (Math.PI * r) / 2;
  const sArr: number[] = [], pxArr: number[] = [], pyArr: number[] = [], nxArr: number[] = [], nyArr: number[] = [];
  const push = (s: number, x: number, y: number, nx: number, ny: number) => {
    sArr.push(s); pxArr.push(x); pyArr.push(y); nxArr.push(nx); nyArr.push(ny);
  };
  let acc = 0;
  const addEdge = (len: number, top: boolean, pt: (t: number) => [number, number, number, number]) => {
    if (len <= 0) return;
    if (r === 0) {
      const flank = Math.min(0.5, len / 4);
      const inner = len - 2 * flank;
      const stepCap = top ? Math.max(5, len / 280) : Math.max(10, len / 90);
      const segs = inner > 0 ? Math.max(1, Math.ceil(inner / stepCap)) : 0;
      const [fx, fy, fnx, fny] = pt(flank);
      push(acc + flank, fx, fy, fnx, fny);
      for (let i = 1; i < segs; i++) {
        const t = flank + (inner * i) / segs, [x, y, nx, ny] = pt(t);
        push(acc + t, x, y, nx, ny);
      }
      if (len > 2 * flank) {
        const [ex, ey, enx, eny] = pt(len - flank);
        push(acc + len - flank, ex, ey, enx, eny);
      }
    } else {
      const step = top ? Math.max(5, len / 280) : Math.max(10, len / 90);
      const segs = Math.max(1, Math.ceil(len / step));
      for (let i = 0; i < segs; i++) {
        const t = (len * i) / segs, [x, y, nx, ny] = pt(t);
        push(acc + t, x, y, nx, ny);
      }
    }
    acc += len;
  };
  const addCorner = (cx: number, cy: number, a0: number, mx: number, my: number) => {
    if (r === 0) { push(acc, cx, cy, mx, my); return; }
    const arcSegs = Math.min(16, Math.max(6, Math.ceil(Q / 8)));
    for (let i = 0; i < arcSegs; i++) {
      const a = ((a0 + (90 * i) / arcSegs) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      push(acc + (Q * i) / arcSegs, cx + r * c, cy + r * s, c, s);
    }
    acc += Q;
  };
  if (r === 0) addCorner(0, 0, 180, -1, -1);
  addEdge(L, true, (t) => [r + t, 0, 0, -1]);
  addCorner(w - r, r, -90, 1, -1);
  addEdge(Mh, false, (t) => [w, r + t, 1, 0]);
  addCorner(w - r, h - r, 0, 1, 1);
  addEdge(L, false, (t) => [w - r - t, h, 0, 1]);
  addCorner(r, h - r, 90, -1, 1);
  addEdge(Mh, false, (t) => [0, h - r - t, -1, 0]);
  if (r > 0) addCorner(r, r, 180, -1, -1);
  return {
    P: acc,
    N: sArr.length,
    S: Float32Array.from(sArr),
    PX: Float32Array.from(pxArr),
    PY: Float32Array.from(pyArr),
    NX: Float32Array.from(nxArr),
    NY: Float32Array.from(nyArr),
  };
}

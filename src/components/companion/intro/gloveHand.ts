/**
 * The Trait's cartoon glove: a thumb, three fingers, a cuff. Each finger is a
 * bent capsule; the silhouette is drawn as one ink outline, then filled, then the
 * fingers that cross in front are redrawn on top so they stay readable.
 */
export type GlovePose = "pinch" | "snap" | "wave";
export type Paint = "ink" | "fill";
export type GloveOp =
  | { el: "path"; d: string; paint: Paint; width: number; faint?: boolean }
  | { el: "rect"; x: number; y: number; w: number; h: number; rx: number; paint: Paint; outline?: number };

type Pt = readonly [number, number];
type Curve = readonly [Pt, Pt, Pt];
type Finger = readonly [number, number] | "curl" | "meet";
interface PoseSpec { thumb: readonly [number, number]; index: Finger; middle: Finger; ring: Finger; front: readonly string[] }

const W = 22, H = 19, RX = 9, FW = 8.2, TW = 8.8, OUT = 1.7;
const L: Pt = [8.5, 7.5];
const TL: Pt = [8, 6.5];
const TOP = -H / 2;
const BASES: Record<"index" | "middle" | "ring", Pt> = { index: [-W * 0.31, TOP + 2.6], middle: [0, TOP + 1.4], ring: [W * 0.31, TOP + 2.6] };
const THUMB_BASE: Pt = [-W / 2 + 2.4, 1.5];

const POSES: Record<GlovePose, PoseSpec> = {
  pinch: { thumb: [-46, 58], index: "meet", middle: [3, 3], ring: [16, 7], front: ["index"] },
  snap: { thumb: [-52, 14], index: [2, -2], middle: "curl", ring: "curl", front: ["thumb"] },
  wave: { thumb: [-64, -14], index: [-14, -3], middle: [0, 0], ring: [15, 5], front: [] },
};

const STITCHES = ["M-4 -3v6", "M0 -4v7", "M4 -3v6"] as const;

const rad = (d: number): number => (d * Math.PI) / 180;
const r2 = (n: number): string => n.toFixed(2);
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function chain(base: Pt, a1: number, a2: number, l1: number, l2: number): Curve {
  const p1: Pt = [base[0] + l1 * Math.sin(rad(a1)), base[1] - l1 * Math.cos(rad(a1))];
  const p2: Pt = [p1[0] + l2 * Math.sin(rad(a1 + a2)), p1[1] - l2 * Math.cos(rad(a1 + a2))];
  return [base, p1, p2];
}

const quad = (c: Curve): string => `M${r2(c[0][0])} ${r2(c[0][1])}Q${r2(c[1][0])} ${r2(c[1][1])} ${r2(c[2][0])} ${r2(c[2][1])}`;
/** The fingertip half of a curve, redrawn in front of its neighbours. */
const tipHalf = (c: Curve): Curve => [lerp(lerp(c[0], c[1], 0.5), lerp(c[1], c[2], 0.5), 0.5), lerp(c[1], c[2], 0.5), c[2]];

/** Bend the index until its tip rests on the thumb's. */
function meet(base: Pt, tip: Pt): Curve {
  let best: { d: number; c: Curve } | null = null;
  for (let a1 = -50; a1 <= 15; a1 += 1) {
    for (let a2 = -150; a2 <= 0; a2 += 2) {
      const c = chain(base, a1, a2, L[0], L[1]);
      const d = Math.abs(Math.hypot(c[2][0] - tip[0], c[2][1] - tip[1]) - ((FW + TW) / 2) * 0.72);
      if (!best || d < best.d) best = { d, c };
    }
  }
  return best ? best.c : chain(base, 0, 0, L[0], L[1]);
}

/** Where the snap happens, between the thumb and the index tips. */
export function snapPoint(): Pt {
  const t = chain(THUMB_BASE, POSES.snap.thumb[0], POSES.snap.thumb[1], TL[0], TL[1])[2];
  return [t[0] + 3, t[1] - 1];
}

export function glovePose(pose: GlovePose): GloveOp[] {
  const spec = POSES[pose];
  const thumb = chain(THUMB_BASE, spec.thumb[0], spec.thumb[1], TL[0], TL[1]);
  const parts: { c: Curve; w: number; front: boolean }[] = [];
  const creases: GloveOp[] = [];
  for (const name of ["index", "middle", "ring"] as const) {
    const finger = spec[name], b = BASES[name];
    if (finger === "curl") {
      parts.push({ c: [[b[0], b[1] + 1.4], [b[0], b[1] - 0.2], [b[0] + 0.5, b[1] - 1.4]], w: FW, front: false });
      creases.push({ el: "path", paint: "ink", width: 1.4, d: `M${r2(b[0] - FW * 0.4)} ${r2(b[1] + 3.6)}q${r2(FW * 0.4)} 2.6 ${r2(FW * 0.8)} 0` });
      continue;
    }
    const c = finger === "meet" ? meet(b, thumb[2]) : chain(b, finger[0], finger[1], L[0], L[1]);
    parts.push({ c, w: FW, front: spec.front.includes(name) });
  }
  parts.push({ c: thumb, w: TW, front: spec.front.includes("thumb") });

  const cuff = { x: -W / 2 - 2.5, y: H / 2 - 3, w: W + 5, h: 8, rx: 4 };
  const palm = { x: -W / 2, y: TOP, w: W, h: H, rx: RX };
  const ops: GloveOp[] = [
    { el: "rect", ...cuff, paint: "ink", outline: OUT }, { el: "rect", ...palm, paint: "ink", outline: OUT },
    ...parts.map((p): GloveOp => ({ el: "path", d: quad(p.c), paint: "ink", width: p.w + 2 * OUT })),
    { el: "rect", ...cuff, paint: "fill" }, { el: "rect", ...palm, paint: "fill" },
    ...parts.map((p): GloveOp => ({ el: "path", d: quad(p.c), paint: "fill", width: p.w })),
  ];
  for (const p of parts.filter((q) => q.front)) {
    const d = quad(tipHalf(p.c));
    ops.push({ el: "path", d, paint: "ink", width: p.w + 2 * OUT }, { el: "path", d, paint: "fill", width: p.w });
  }
  ops.push(...creases, { el: "path", paint: "ink", width: 1.4, d: `M${r2(-W / 2 + 0.5)} ${r2(H / 2 - 1.2)}h${r2(W - 1)}` });
  // Three stitches on the back of the open glove.
  if (pose === "wave") ops.push(...STITCHES.map((d): GloveOp => ({ el: "path", paint: "ink", width: 1.2, d, faint: true })));
  return ops;
}

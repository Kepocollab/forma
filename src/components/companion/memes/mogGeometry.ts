import {
  clamp, easeInOutCubic, easeOutBack, easeOutCubic, invLerp, lerp, smooth, type MemeStageBox,
} from "./memeMath";

export const MOG_DUR = 4.9;
export const MOG_REDUCED_T = 2.75;
export const MOG_REDUCED_MS = 1100;

interface CubicNode {
  readonly x: number; readonly y: number; readonly cInX: number; readonly cInY: number;
  readonly cOutX: number; readonly cOutY: number;
}

export interface MogRaySpec { readonly d: string; readonly cls: string; readonly sw: string; readonly op: string; }
export interface ChiselHit { readonly t0: number; readonly x: number; readonly y: number; readonly dir: -1 | 0 | 1; }

export interface MogKinematics {
  readonly bodyD: string; readonly turn34: number; readonly sx: number; readonly sy: number;
  readonly rot: number; readonly baseScale: number; readonly heroX: number; readonly heroY: number;
  readonly camScale: number; readonly shakeX: number; readonly shakeY: number;
  readonly nibVisible: boolean; readonly nibX: number; readonly nibY: number;
  readonly handMode: "none" | "shhh" | "trace"; readonly handOp: number;
  readonly handX: number; readonly handY: number; readonly handRot: number; readonly handScale: number;
}

export const mogWin = (t: number, a: number, b: number, c: number, d: number): number =>
  smooth(invLerp(a, b, t)) * (1 - smooth(invLerp(c, d, t)));

function buildCircleSegments(): readonly CubicNode[] {
  const cx = 50, cy = 50, r = 43, k = r * (4 / 3) * Math.tan(Math.PI / 16);
  const pts: CubicNode[] = [];
  for (let i = 0; i < 8; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, tx = -Math.sin(a), ty = Math.cos(a);
    pts.push({ x, y, cInX: x - tx * k, cInY: y - ty * k, cOutX: x + tx * k, cOutY: y + ty * k });
  }
  return pts;
}

const CIRCLE_PTS = buildCircleSegments();
const CHAD_PTS: readonly CubicNode[] = [
  { x: 50, y: 6, cInX: 34, cInY: 6, cOutX: 66, cOutY: 6 },
  { x: 88, y: 18, cInX: 80, cInY: 8, cOutX: 93, cOutY: 28 },
  { x: 96, y: 46, cInX: 96, cInY: 36, cOutX: 87, cOutY: 60 },
  { x: 90, y: 81, cInX: 89, cInY: 75, cOutX: 86, cOutY: 89 },
  { x: 50, y: 101, cInX: 76, cInY: 101, cOutX: 24, cOutY: 101 },
  { x: 10, y: 81, cInX: 14, cInY: 89, cOutX: 11, cOutY: 75 },
  { x: 4, y: 46, cInX: 13, cInY: 60, cOutX: 4, cOutY: 36 },
  { x: 12, y: 18, cInX: 7, cInY: 28, cOutX: 20, cOutY: 8 },
];

/** Morphs the 8-segment circle into a chiseled 3/4 Gigachad silhouette. */
export function morphPathD(mLeft: number, mRight: number, mChin: number, turn34: number): string {
  const pts: CubicNode[] = CIRCLE_PTS.map((a, i) => {
    const b = CHAD_PTS[i] ?? a;
    const m = i >= 5 ? mLeft : i >= 1 && i <= 3 ? mRight : i === 4 ? mChin : Math.max(mLeft, mRight);
    const dx = i === 2 || i === 3 ? turn34 * 2.4 : i === 4 ? turn34 * 3.0 : i === 5 || i === 6 ? turn34 * 2.8 : 0;
    return {
      x: lerp(a.x, b.x, m) + dx, y: lerp(a.y, b.y, m),
      cInX: lerp(a.cInX, b.cInX, m) + dx, cInY: lerp(a.cInY, b.cInY, m),
      cOutX: lerp(a.cOutX, b.cOutX, m) + dx, cOutY: lerp(a.cOutY, b.cOutY, m),
    };
  });
  const first = pts[0];
  if (!first) return "";
  let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let i = 0; i < 8; i += 1) {
    const p0 = pts[i], p1 = pts[(i + 1) % 8];
    if (!p0 || !p1) continue;
    d += ` C ${p0.cOutX.toFixed(2)} ${p0.cOutY.toFixed(2)}, ${p1.cInX.toFixed(2)} ${p1.cInY.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }
  return `${d} Z`;
}

export const INITIAL_CIRCLE_D = morphPathD(0, 0, 0, 0);

export const MOG_RAYS: readonly MogRaySpec[] = Array.from({ length: 24 }, (_, i) => {
  const angle = (i / 24) * Math.PI * 2 + (i % 2 ? 0.04 : -0.02);
  const r0 = 128 + (i % 3) * 14, r1 = 238 + (i % 4) * 28;
  return {
    d: `M ${(300 + Math.cos(angle) * r0).toFixed(1)} ${(174 + Math.sin(angle) * r0).toFixed(1)} L ${(300 + Math.cos(angle) * r1).toFixed(1)} ${(174 + Math.sin(angle) * r1).toFixed(1)}`,
    cls: i % 5 === 0 ? "tm-steel" : "tm-ink", sw: i % 3 === 0 ? "2.0" : "1.3", op: i % 3 === 0 ? "0.52" : "0.26",
  };
});

export const CHISEL_HITS: readonly ChiselHit[] = [
  { t0: 1.06, x: 9, y: 76, dir: -1 }, { t0: 1.42, x: 91, y: 76, dir: 1 }, { t0: 1.74, x: 50, y: 102, dir: 0 },
];

export const MOG_HAIR_STROKES: ReadonlyArray<readonly [string, string, string]> = [
  ["hairS1", "2.9", "M11 30 C6 16, 7 -3, 18 -13 C28 -22, 46 -26, 65 -21 C74 -19, 81 -14, 87 -18 C88 -9, 93 -4, 95 6 C96 14, 93 23, 89 31"],
  ["hairS2", "2.4", "M14 22 C21 13, 32 10, 44 12 L50 17 L56 12 C69 10, 80 13, 86 21"],
  ["hairS3", "2.0", "M18 4 C32 -12, 56 -16, 80 -8"],
  ["hairS4", "1.8", "M27 -8 C43 -18, 63 -18, 84 -12"],
  ["sbL", "2.5", "M12 23 L9 43"],
  ["sbR", "2.5", "M88 23 L91 43"],
];

export const MOG_NECK_STROKES: ReadonlyArray<readonly [string, string, string, string]> = [
  ["neckL", "3.0", "M31 95 L27 114", "tm-trait-ink"], ["neckR", "3.0", "M69 95 L73 114", "tm-trait-ink"],
  ["trapL", "2.7", "M28 111 Q17 114 8 119", "tm-ink"], ["trapR", "2.7", "M72 111 Q83 114 92 119", "tm-ink"],
];

export function computeMogKinematics(t: number, box: MemeStageBox, reduced: boolean): MogKinematics {
  const back = t >= 3.96 ? Math.max(0, 1 - easeOutCubic(invLerp(3.96, 4.56, t))) : 0;
  const mL = t < 3.96 ? easeOutBack(invLerp(0.90, 1.24, t), 1.3) : back;
  const mR = t < 3.96 ? easeOutBack(invLerp(1.25, 1.58, t), 1.3) : back;
  const mC = t < 3.96 ? easeOutBack(invLerp(1.56, 1.94, t), 1.5) : back;

  let sx = 1, sy = 1, rot = 0, ty = 0;
  if (t < 0.34) { const u = Math.sin(clamp(t / 0.34, 0, 1) * Math.PI); sx = 1 + u * 0.08; sy = 1 - u * 0.075; ty = u * 4.5; }
  if (t >= 0.28 && t < 0.90) rot = -4.5 * mogWin(t, 0.28, 0.54, 0.76, 0.90);
  if (t >= 0.94 && t < 1.24) rot = -Math.sin(((t - 0.94) / 0.30) * Math.PI) * 5.2;
  else if (t >= 1.28 && t < 1.58) rot = Math.sin(((t - 1.28) / 0.30) * Math.PI) * 5.2;

  if (t >= 1.66 && t < 1.88) {
    const u = smooth(invLerp(1.66, 1.88, t)); sx = 1 + u * 0.12; sy = 1 - u * 0.11; ty = u * 6.5;
  } else if (t >= 1.88 && t < 2.34) {
    const u = (t - 1.88) / 0.46, damp = Math.exp(-u * 6.2) * Math.cos(u * 14);
    sx = 1 - damp * 0.15; sy = 1 + damp * 0.16; ty = -damp * 8.5;
  }
  const turn34 = mogWin(t, 2.38, 3.00, 3.76, 3.98);
  if (t >= 1.94 && t < 3.96) { rot = lerp(0, -6.8, turn34) + Math.sin((t - 1.94) * 2.2) * 0.9; ty += Math.sin((t - 1.94) * 2.4) * -2.4; }
  if (t >= 3.96 && t <= 4.86) {
    const u = (t - 3.96) / 0.90, b = Math.exp(-u * 5.2) * Math.sin(u * Math.PI * 3.1) * (1 - smooth(invLerp(4.78, 4.86, t)));
    sx = 1 + b * 0.14; sy = 1 - b * 0.13; ty = Math.abs(b) * -6.5;
  }

  const camScale = reduced ? 1 : 1 + mogWin(t, 1.78, 2.12, 3.84, 4.30) * 0.11;
  let shakeX = 0, shakeY = 0;
  if (!reduced && t >= 1.88 && t < 2.14) {
    const d = Math.exp(-(t - 1.88) * 18); shakeX = Math.sin(t * 155) * 3.6 * d; shakeY = Math.cos(t * 135) * 3.0 * d;
  }
  const edgeReturn = reduced ? 0 : 1 - mogWin(t, 0, 0.35, 4.45, 4.90);
  const edgeScale = lerp(1, box.startScale, edgeReturn);
  const baseScale = (1 + mogWin(t, 1.68, 2.08, 3.84, 4.30) * 0.32) * edgeScale;
  const heroX = box.heroOriginX + box.shiftX * edgeReturn, heroY = box.heroOriginY + box.shiftY * edgeReturn + ty;
  const bodyD = morphPathD(clamp(mL, 0, 1.06), clamp(mR, 0, 1.06), clamp(mC, 0, 1.06), turn34);

  let nibVisible = false, nibX = 50, nibY = 7;
  if (t >= 0.88 && t < 1.25) {
    nibVisible = true; const u = easeInOutCubic((t - 0.88) / 0.37);
    nibX = lerp(12, 10, u) - Math.sin(u * Math.PI) * 5; nibY = lerp(28, 84, u);
  } else if (t >= 1.25 && t < 1.58) {
    nibVisible = true; const u = easeInOutCubic((t - 1.25) / 0.33);
    nibX = lerp(88, 90, u) + Math.sin(u * Math.PI) * 5; nibY = lerp(28, 84, u);
  } else if (t >= 1.58 && t <= 1.92) {
    nibVisible = true; const u = easeInOutCubic((t - 1.58) / 0.34);
    nibX = lerp(22, 82, u); nibY = lerp(99, 101, Math.sin(u * Math.PI));
  }

  let handMode: "none" | "shhh" | "trace" = "none", handOp = 0, handX = 60, handY = 114, handRot = 0, handScale = 1.06;
  if (t >= 0.14 && t <= 0.94) {
    handMode = "shhh";
    const hIn = easeOutBack(invLerp(0.14, 0.46, t), 1.35), hOut = 1 - Math.pow(invLerp(0.78, 0.94, t), 3);
    handX = lerp(84, 51, clamp(hIn, 0, 1.05)); handY = lerp(96, 75, clamp(hIn, 0, 1.05)) + (1 - hOut) * 18;
    handRot = lerp(24, -3, clamp(hIn, 0, 1)) + Math.sin(t * 8) * 1.2; handOp = clamp(hIn * 1.6, 0, 1) * hOut;
  } else if (t >= 2.06 && t <= 3.86) {
    handMode = "trace"; handScale = 1.04; handOp = mogWin(t, 2.06, 2.24, 3.60, 3.86);
    if (t < 3.04) {
      const u = easeInOutCubic(invLerp(2.16, 3.02, t));
      if (u < 0.56) {
        const f = u / 0.56;
        handX = lerp(62, 102, f) + turn34 * 2.4; handY = lerp(114, 97, f) - Math.sin(f * Math.PI) * 3; handRot = lerp(24, -8, f);
      } else {
        const f = (u - 0.56) / 0.44;
        handX = lerp(102, 110, f) + turn34 * 2.4; handY = lerp(97, 64, f); handRot = lerp(-8, -28, f);
      }
    } else {
      const u = invLerp(3.04, 3.64, t);
      handX = 112 + Math.sin(u * Math.PI * 2.6) * 3.8; handY = 63 - u * 4; handRot = -26 + Math.sin(u * Math.PI * 3.2) * 18;
    }
  }

  return {
    bodyD, turn34, sx, sy, rot, baseScale, heroX, heroY, camScale, shakeX, shakeY,
    nibVisible, nibX, nibY, handMode, handOp, handX, handY, handRot, handScale,
  };
}

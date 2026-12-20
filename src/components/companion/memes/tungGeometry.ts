import {
  clamp, easeInOutCubic, easeOutBack, easeOutCubic, invLerp, lerp, smooth, type MemeStageBox,
} from "./memeMath";

export const TUNG_DUR = 5.35;
export const TUNG_REDUCED_T = 3.95;
export const TUNG_REDUCED_MS = 1200;
export const TUNG_CALM_START = 3.46;
export const TUNG_RETURN_START = 4.55;

interface CubicNode {
  readonly x: number; readonly y: number;
  readonly cInX: number; readonly cInY: number;
  readonly cOutX: number; readonly cOutY: number;
}

export interface TungChiselHit {
  readonly t0: number; readonly x: number; readonly y: number; readonly dir: -1 | 0 | 1;
}

export interface TungStrikeSpec {
  readonly wind0: number; readonly hold0: number; readonly hit: number; readonly end: number;
  readonly idx: 0 | 1 | 2; readonly power: number; readonly massive?: boolean;
}

export interface TungKinematics {
  readonly bodyD: string; readonly woodBlend: number; readonly limbFillOp: number;
  readonly sx: number; readonly sy: number; readonly rot: number;
  readonly baseScale: number; readonly heroX: number; readonly heroY: number;
  readonly camScale: number; readonly shakeX: number; readonly shakeY: number;
  readonly armLeftRot: number; readonly armRightRot: number; readonly batRot: number;
  readonly smearAlpha: number; readonly waveProgress: number; readonly waveAlpha: number;
  readonly waveMassive: boolean; readonly burstAlpha: number; readonly cracksProg: number;
  readonly echoU: number; readonly echoAlpha: number;
  readonly raysAlpha: number; readonly vignetteAlpha: number;
  readonly impactFace: boolean; readonly shoutFace: boolean;
  readonly nibVisible: boolean; readonly nibX: number; readonly nibY: number;
}

export const TUNG_CHISEL_HITS: readonly TungChiselHit[] = [
  { t0: 0.50, x: 16, y: 50, dir: -1 },
  { t0: 0.76, x: 84, y: 50, dir: 1 },
  { t0: 0.98, x: 50, y: -54, dir: 0 },
];

export const TUNG_STRIKES: readonly TungStrikeSpec[] = [
  { wind0: 1.38, hold0: 1.54, hit: 1.60, end: 1.92, idx: 0, power: 1.0 },
  { wind0: 1.94, hold0: 2.08, hit: 2.14, end: 2.46, idx: 1, power: 1.12 },
  { wind0: 2.48, hold0: 2.74, hit: 2.94, end: 3.42, idx: 2, power: 1.44, massive: true },
];

const REST_ARM = -56;
const REST_BAT = 54;
const REST_LEFT_ARM = 6;

export const tungWin = (t: number, a: number, b: number, c: number, d: number): number =>
  smooth(invLerp(a, b, t)) * (1 - smooth(invLerp(c, d, t)));

function buildCircleNodes(): readonly CubicNode[] {
  const cx = 50, cy = 50, r = 43, k = r * (4 / 3) * Math.tan(Math.PI / 16);
  const pts: CubicNode[] = [];
  for (let i = 0; i < 8; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, tx = -Math.sin(a), ty = Math.cos(a);
    pts.push({ x, y, cInX: x - tx * k, cInY: y - ty * k, cOutX: x + tx * k, cOutY: y + ty * k });
  }
  return pts;
}

const CIRCLE_PTS = buildCircleNodes();

const CARVED_PTS: readonly CubicNode[] = [
  { x: 50, y: 6, cInX: 34, cInY: 6, cOutX: 66, cOutY: 6 },
  { x: 80, y: 16, cInX: 74, cInY: 8, cOutX: 82, cOutY: 28 },
  { x: 82, y: 50, cInX: 83, cInY: 34, cOutX: 83, cOutY: 66 },
  { x: 80, y: 84, cInX: 82, cInY: 72, cOutX: 74, cOutY: 92 },
  { x: 50, y: 94, cInX: 66, cInY: 94, cOutX: 34, cOutY: 94 },
  { x: 20, y: 84, cInX: 26, cInY: 92, cOutX: 18, cOutY: 72 },
  { x: 18, y: 50, cInX: 17, cInY: 66, cOutX: 17, cOutY: 34 },
  { x: 20, y: 16, cInX: 18, cInY: 28, cOutX: 26, cOutY: 8 },
];

/** Tall sculptural wooden Kentongan trunk (width 62, height 180 => ~2.9:1 iconic ratio). */
const TRUNK_PTS: readonly CubicNode[] = [
  { x: 50, y: -58, cInX: 32, cInY: -58, cOutX: 68, cOutY: -58 },
  { x: 80, y: -46, cInX: 75, cInY: -56, cOutX: 82, cOutY: -30 },
  { x: 81, y: 36, cInX: 82, cInY: -2, cOutX: 82, cOutY: 74 },
  { x: 80, y: 109, cInX: 82, cInY: 95, cOutX: 74, cOutY: 119 },
  { x: 50, y: 122, cInX: 68, cInY: 123, cOutX: 32, cOutY: 123 },
  { x: 20, y: 109, cInX: 26, cInY: 119, cOutX: 18, cOutY: 95 },
  { x: 19, y: 36, cInX: 18, cInY: 74, cOutX: 18, cOutY: -2 },
  { x: 20, y: -46, cInX: 18, cInY: -30, cOutX: 25, cOutY: -56 },
];

/** Morphs Trait's exact 8-segment circle into the chiseled tall wooden Kentongan trunk. */
export function morphTungPathD(mL: number, mR: number, mStretch: number): string {
  const pts: CubicNode[] = CIRCLE_PTS.map((a, i) => {
    const mid = CARVED_PTS[i] ?? a;
    const fin = TRUNK_PTS[i] ?? a;
    const side = i >= 5 ? mL : i >= 1 && i <= 3 ? mR : Math.max(mL, mR);
    return {
      x: lerp(lerp(a.x, mid.x, side), fin.x, mStretch),
      y: lerp(lerp(a.y, mid.y, side), fin.y, mStretch),
      cInX: lerp(lerp(a.cInX, mid.cInX, side), fin.cInX, mStretch),
      cInY: lerp(lerp(a.cInY, mid.cInY, side), fin.cInY, mStretch),
      cOutX: lerp(lerp(a.cOutX, mid.cOutX, side), fin.cOutX, mStretch),
      cOutY: lerp(lerp(a.cOutY, mid.cOutY, side), fin.cOutY, mStretch),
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

export const INITIAL_TUNG_CIRCLE_D = morphTungPathD(0, 0, 0);

/** Computes deterministic 60/120 Hz kinematics; waves/rays/echo/halo strictly 0 outside sculpt & strikes. */
export function computeTungKinematics(t: number, box: MemeStageBox, reduced: boolean): TungKinematics {
  const returning = t >= TUNG_RETURN_START;
  const back = returning ? Math.max(0, 1 - easeInOutCubic(invLerp(4.68, 5.06, t))) : 0;
  const mL = returning ? back : easeOutBack(invLerp(0.44, 0.70, t), 1.25);
  const mR = returning ? back : easeOutBack(invLerp(0.70, 0.94, t), 1.25);
  const mStretch = returning ? back : easeOutBack(invLerp(0.94, 1.28, t), 1.32);

  let sx = 1, sy = 1, tx = 0, ty = 0, rot = 0;
  let shakeX = 0, shakeY = 0, camPunch = 0;
  let armLeftRot = 8, armRightRot = -18, batRot = 24;
  let smearAlpha = 0, waveProgress = -1, waveMassive = false, burstAlpha = 0, echoU = -1;
  let raysAlpha = 0, vignetteAlpha = 0;
  let impactFace = false, shoutFace = false;

  // Act 1 wake-up squash & Act 2 chisel sculpt (with transformation aura only during 0.94..1.34s)
  if (!reduced && t < 0.36) {
    const u = Math.sin(clamp(t / 0.36, 0, 1) * Math.PI);
    sx = 1 + u * 0.09; sy = 1 - u * 0.09; ty = u * 4.5;
  } else if (!reduced && t >= 0.46 && t < 0.72) {
    rot = -Math.sin(((t - 0.46) / 0.26) * Math.PI) * 5.6;
    if (t >= 0.50) { const sd = Math.exp(-(t - 0.50) * 20); shakeX = Math.sin(t * 150) * 3.0 * sd; shakeY = Math.cos(t * 130) * 2.2 * sd; }
  } else if (!reduced && t >= 0.72 && t < 0.96) {
    rot = Math.sin(((t - 0.72) / 0.24) * Math.PI) * 5.6;
    if (t >= 0.76) { const sd = Math.exp(-(t - 0.76) * 20); shakeX = Math.sin(t * 150) * 3.0 * sd; shakeY = Math.cos(t * 130) * 2.2 * sd; }
  } else if (!reduced && t >= 0.96 && t < 1.36) {
    const u = (t - 0.96) / 0.40, damp = Math.exp(-u * 6.0) * Math.cos(u * 15);
    sx = 1 - damp * 0.14; sy = 1 + damp * 0.15; ty = -damp * 6.5;
    if (t >= 0.98) {
      const sd = Math.exp(-(t - 0.98) * 18);
      shakeX = Math.sin(t * 155) * 4.2 * sd; shakeY = Math.cos(t * 135) * 3.4 * sd;
      echoU = clamp((t - 0.98) / 0.34, 0, 1);
      if (echoU >= 1) echoU = -1;
    }
    const trPulse = tungWin(t, 0.96, 1.08, 1.20, 1.34);
    raysAlpha = trPulse * 0.68;
    vignetteAlpha = trPulse * 0.46;
  }

  // Act 3 Strikes (TUNG #1, TUNG #2, suspension 140ms + MASSIVE TUNG #3)
  if (!reduced && t >= 1.38 && t < TUNG_CALM_START) {
    for (const s of TUNG_STRIKES) {
      if (t < s.wind0 || t > s.end) continue;
      const p = s.power, windArm = s.massive ? -68 : -54, windBat = s.massive ? 104 : 92;
      if (t < s.hold0) {
        const u = easeOutCubic(invLerp(s.wind0, s.hold0, t));
        armRightRot = lerp(-18, windArm, u); batRot = lerp(24, windBat, u); armLeftRot = lerp(8, 20 * p, u);
        rot = 4.0 * p * u; sx = 1 - 0.04 * u; sy = 1 + 0.05 * u;
        if (s.massive) { camPunch = 0.025 * u; vignetteAlpha = Math.max(vignetteAlpha, 0.24 * u); }
      } else if (t < s.hit) {
        const el = t - s.hold0, holdDur = s.massive ? 0.14 : 0.015;
        if (el < holdDur) {
          const trem = Math.sin(t * 95) * (s.massive ? 1.4 : 0.35);
          armRightRot = windArm + trem; batRot = windBat - trem * 1.2; armLeftRot = 20 * p;
          rot = 4.4 * p; sx = 0.95; sy = 1.06;
          if (s.massive) { camPunch = 0.04; vignetteAlpha = Math.max(vignetteAlpha, 0.34); }
        } else {
          const sw = clamp((el - holdDur) / Math.max(0.01, s.hit - s.hold0 - holdDur), 0, 1), fast = sw * sw * sw;
          armRightRot = lerp(windArm, 22, fast); batRot = lerp(windBat, -68, fast); armLeftRot = lerp(20 * p, -16, fast);
          rot = lerp(4.4 * p, -4.4 * p, fast);
          smearAlpha = Math.sin(sw * Math.PI) * (s.massive ? 0.95 : 0.78);
          shoutFace = sw > 0.35;
        }
      } else {
        const dtHit = t - s.hit, u = invLerp(s.hit, s.end, t);
        const sd = Math.exp(-dtHit * 18);
        shakeX = Math.sin(t * 165) * (s.massive ? 8.2 : 4.2) * sd;
        shakeY = Math.cos(t * 142) * (s.massive ? 7.0 : 3.4) * sd;
        camPunch = (s.massive ? 0.11 : 0.038) * Math.exp(-dtHit * 6.5);
        const damp = Math.exp(-u * 6.8) * Math.cos(u * 21);
        sx = 1 + damp * 0.13 * p; sy = 1 - damp * 0.11 * p;
        tx = -Math.exp(-u * 8.5) * 5.8 * p;
        ty = -Math.sin(Math.min(u * 2.0, 1) * Math.PI) * 6.2 * p;
        rot = -Math.exp(-u * 7.5) * 4.8 * p;
        const rec = easeOutCubic(Math.min(u * 1.35, 1));
        armRightRot = lerp(22, -16, rec); batRot = lerp(-68, 22, rec); armLeftRot = lerp(-16, 8, rec);
        smearAlpha = dtHit < 0.06 ? (1 - dtHit / 0.06) * 0.55 : 0;
        waveProgress = u < 0.995 ? u : -1;
        waveMassive = Boolean(s.massive);
        burstAlpha = dtHit < 0.15 ? 1 - dtHit / 0.15 : 0;
        impactFace = dtHit < 0.095; shoutFace = dtHit < 0.22;
        const hitAura = (1 - smooth(invLerp(0.18, 0.98, u)));
        raysAlpha = Math.max(raysAlpha, hitAura * (s.massive ? 0.86 : 0.42));
        vignetteAlpha = Math.max(vignetteAlpha, hitAura * (s.massive ? 0.58 : 0.26));
        if (s.massive && dtHit < 0.36) echoU = dtHit / 0.36;
      }
    }
  }

  // Act 4 Calm Heroic SAHUR Pose (3.46..4.55s) — ZERO waves/rays/echo/vignette!
  if (t >= TUNG_CALM_START && !returning) {
    const hoist = reduced ? 1 : easeOutBack(invLerp(TUNG_CALM_START, TUNG_CALM_START + 0.40, t), 1.05);
    const br = reduced ? 0 : Math.sin((t - TUNG_CALM_START) * 2.1);
    armRightRot = lerp(-16, REST_ARM, hoist) + br * 2.0;
    batRot = lerp(22, REST_BAT, hoist) - br * 1.8;
    armLeftRot = lerp(8, REST_LEFT_ARM, hoist) - br * 1.5;
    rot = lerp(0, -1.4, clamp(hoist, 0, 1));
    sx = 1 - br * 0.008; sy = 1 + br * 0.011; ty = -br * 1.4;
  }

  // Act 5 Elastic Return to Trait (4.55..5.35s) — ZERO waves/rays/echo/vignette!
  if (returning) {
    const easeLimb = 1 - smooth(invLerp(4.55, 4.90, t));
    armRightRot = REST_ARM * easeLimb; batRot = REST_BAT * easeLimb; armLeftRot = REST_LEFT_ARM * easeLimb;
    const bU = invLerp(4.92, TUNG_DUR, t);
    const b = t >= 4.92 ? Math.exp(-bU * 5.2) * Math.sin(bU * Math.PI * 2.8) * (1 - smooth(invLerp(5.26, TUNG_DUR, t))) : 0;
    sx = 1 + b * 0.13; sy = 1 - b * 0.12; ty = -Math.abs(b) * 6.0;
  }

  const waveAlpha = waveProgress >= 0 && waveProgress < 1
    ? clamp(waveProgress < 0.12 ? waveProgress / 0.12 : 1 - smooth(invLerp(0.30, 1.0, waveProgress)), 0, 1)
    : 0;
  const echoAlpha = echoU >= 0 && echoU < 1 ? clamp((1 - echoU) * 0.56, 0, 1) : 0;
  const cracksProg = t < 2.94 ? 0 : returning ? 1 - smooth(invLerp(4.55, 4.82, t)) : smooth(invLerp(2.94, 3.12, t));

  const edgeReturn = reduced ? 0 : 1 - tungWin(t, 0, 0.34, 4.95, TUNG_DUR);
  const standBlend = reduced ? 1 : returning ? back : smooth(invLerp(0.94, 1.28, t));
  const targetScale = lerp(1, 0.94, standBlend);
  const baseScale = lerp(targetScale, box.startScale, edgeReturn);
  const heroX = box.heroOriginX + box.shiftX * edgeReturn + tx;
  const heroY = lerp(box.heroOriginY, 152, standBlend * (1 - edgeReturn)) + box.shiftY * edgeReturn + ty;
  const camScale = reduced ? 1 : 1 + camPunch;

  let nibVisible = false, nibX = 50, nibY = 7;
  if (!reduced && t >= 0.44 && t < 0.72) {
    nibVisible = true; const u = easeInOutCubic(invLerp(0.44, 0.72, t));
    nibX = lerp(16, 18, u) - Math.sin(u * Math.PI) * 5; nibY = lerp(14, 88, u);
  } else if (!reduced && t >= 0.72 && t < 0.96) {
    nibVisible = true; const u = easeInOutCubic(invLerp(0.72, 0.96, t));
    nibX = lerp(84, 82, u) + Math.sin(u * Math.PI) * 5; nibY = lerp(14, 88, u);
  } else if (!reduced && t >= 0.96 && t <= 1.32) {
    nibVisible = true; const u = easeInOutCubic(invLerp(0.96, 1.32, t));
    nibX = lerp(24, 114, u); nibY = lerp(-46, 56, Math.sin(u * Math.PI * 0.65));
  }

  return {
    bodyD: morphTungPathD(clamp(mL, 0, 1.05), clamp(mR, 0, 1.05), clamp(mStretch, 0, 1.06)),
    woodBlend: reduced ? 1 : returning ? back : smooth(invLerp(0.84, 1.24, t)),
    limbFillOp: reduced ? 1 : returning ? 1 - smooth(invLerp(4.55, 4.76, t)) : smooth(invLerp(1.20, 1.36, t)),
    sx, sy, rot, baseScale, heroX, heroY, camScale, shakeX, shakeY,
    armLeftRot, armRightRot, batRot, smearAlpha, waveProgress, waveAlpha, waveMassive,
    burstAlpha, cracksProg, echoU, echoAlpha, raysAlpha, vignetteAlpha,
    impactFace, shoutFace, nibVisible, nibX, nibY,
  };
}

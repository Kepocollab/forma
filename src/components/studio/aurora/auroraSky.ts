import type { LatticeGrid } from "../rgbBackdropPalette";
import {
  AURORA_MS,
  DAWN_RIBBONS,
  NIGHT_RIBBONS,
  clamp01,
  curtainDepth,
  depthToY,
  frontSpan,
  skyLifetime,
  type AuroraSky,
  type Rgb,
} from "./auroraCurve";
import { drawAuroraRibbons } from "./auroraRibbons";
import { drawRingRibbons } from "./auroraRing";

export const DARK_SKY_BG = "#12110F";
const CURTAIN_STEP_PX = 16;
const RIBBON_COL_PX = 10;
const HEM_BAND = 72;
const STAR_SHARE = 0.24;
const LUT_SIZE = 32;
const STAR_WHITE = "rgb(245,241,233)";
const STAR_STEEL = "rgb(140,201,232)";
const STAR_WARM = "rgb(236,204,150)";

function buildLut(colors: readonly Rgb[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < LUT_SIZE; i++) {
    const ph = (i / LUT_SIZE) * colors.length, k = ph | 0, f = ph - k;
    const a = colors[k]!, b = colors[(k + 1) % colors.length]!;
    out.push(`rgb(${(a[0] + (b[0] - a[0]) * f) | 0},${(a[1] + (b[1] - a[1]) * f) | 0},${(a[2] + (b[2] - a[2]) * f) | 0})`);
  }
  return out;
}

const NIGHT_LUT = buildLut(NIGHT_RIBBONS);
const DAWN_LUT = buildLut(DAWN_RIBBONS);
let depthCache = new Float32Array(0);
let ribbonDepths = new Float32Array(0);
let hashCache = new Float32Array(0);
let hashCols = 0;
let hashRows = 0;

function ensureStarHashes(cols: number, rows: number): Float32Array {
  if (hashCols === cols && hashRows === rows && hashCache.length >= cols * rows) return hashCache;
  hashCols = cols;
  hashRows = rows;
  hashCache = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const s = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
      hashCache[rowOff + c] = s - Math.floor(s);
    }
  }
  return hashCache;
}

/** True while a full-screen Dark/Light Aurora curtain sweep is actively crossing the viewport. */
export function isCurtainActive(sky: AuroraSky | null, now: number): boolean {
  if (!sky || sky.ring) return false;
  const t = now - sky.born;
  return t >= 0 && t < AURORA_MS;
}

/**
 * Clips the canvas to the dark side of the moving curtain and fills the opaque dark
 * sky background so the live light marquee remains visible underneath on the light side.
 */
export function beginCurtainClip(ctx: CanvasRenderingContext2D, sky: AuroraSky, now: number): boolean {
  if (!isCurtainActive(sky, now) || typeof ctx.save !== "function" || typeof ctx.clip !== "function") return false;
  const t = now - sky.born;
  ctx.clearRect(0, 0, sky.w, sky.h);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-8, -8);
  const steps = Math.ceil((sky.w + 16) / CURTAIN_STEP_PX);
  for (let i = 0; i <= steps; i++) {
    const x = -8 + i * CURTAIN_STEP_PX;
    ctx.lineTo(x, depthToY(sky, curtainDepth(sky, x, t)));
  }
  ctx.lineTo(-8 + steps * CURTAIN_STEP_PX, -8);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = DARK_SKY_BG;
  ctx.fillRect(0, 0, sky.w, sky.h);
  return true;
}

/** Restores the curtain clip and composites the unclipped glowing ribbons along the moving hem. */
export function endCurtainOverlay(ctx: CanvasRenderingContext2D, sky: AuroraSky, now: number, clipped: boolean): void {
  if (clipped && typeof ctx.restore === "function") ctx.restore();
  if (!isCurtainActive(sky, now)) return;
  const cols = Math.ceil(sky.w / RIBBON_COL_PX) + 1;
  if (ribbonDepths.length < cols) ribbonDepths = new Float32Array(cols);
  drawAuroraRibbons(ctx, sky, now - sky.born, ribbonDepths.subarray(0, cols), false);
}

/**
 * Lattice reaction to the Aurora switch: dots blaze in ribbon colours along the
 * falling hem, then a quarter of them become twinkling stars (a few with cross
 * glints) with two shooting stars, before fading back to the resting lattice.
 */
export function drawAuroraSky(ctx: CanvasRenderingContext2D, grid: LatticeGrid, sky: AuroraSky, now: number): void {
  const t = now - sky.born;
  if (t < 0 || t > skyLifetime(sky)) return;
  const { width, height, cols, rows, pitch } = grid;
  const ox = ((width % pitch) * 0.5) | 0, oy = ((height % pitch) * 0.5) | 0;
  const [startMs, endMs] = frontSpan(sky), ring = sky.ring;
  const p = clamp01((t - startMs) / (endMs - startMs));
  const hemOn = t < startMs ? 0 : Math.sin(Math.PI * Math.min(1, p * 1.04));
  const starEnv = sky.toDark ? clamp01(1 - (t - endMs - 1300) / 900) : 0;
  const lut = sky.toDark ? NIGHT_LUT : DAWN_LUT;
  const ringR = ring ? ring.radius(t) : 0;
  if (ring && ringR < 0) return;
  if (ring) drawRingRibbons(ctx, sky, ring.x, ring.y, ringR, t, Math.sin(Math.PI * Math.min(1, p * 1.06)) ** 0.7);
  if (depthCache.length < cols) depthCache = new Float32Array(cols);
  if (!ring) for (let c = 0; c < cols; c++) depthCache[c] = curtainDepth(sky, ox + c * pitch, t);
  const hashes = ensureStarHashes(cols, rows);

  let last = "";
  for (let r = 0; r < rows - 1; r++) {
    const y = oy + r * pitch, sy = sky.toDark ? y : height - y, rowOff = r * cols;
    for (let c = 0; c < cols - 1; c++) {
      const x = ox + c * pitch;
      const behind = ring ? ringR - Math.hypot(x - ring.x, y - ring.y) : depthCache[c]! - sy;
      if (behind <= 0) continue;
      const hem = hemOn > 0.01 && behind < HEM_BAND * 2.2 ? Math.exp(-((behind / HEM_BAND) ** 2)) * hemOn : 0;
      const hs = hashes[rowOff + c]!;
      let star = 0;
      if (starEnv > 0 && hs < STAR_SHARE) {
        const tw = 0.5 + 0.5 * Math.sin(t * (0.0025 + hs * 0.02) + hs * 80);
        star = clamp01(behind / 120) * starEnv * (0.25 + 0.75 * tw * tw * tw);
      }
      if (hem < 0.03 && star < 0.03) continue;
      if (hem >= star) {
        const style = lut[(((x * 0.004 + t * 0.0004) * LUT_SIZE) | 0) & (LUT_SIZE - 1)]!;
        if (style !== last) { ctx.fillStyle = style; last = style; }
        const size = 2 + 3.2 * hem;
        ctx.globalAlpha = 0.2 + 0.78 * hem;
        ctx.fillRect(x - (size - 2) * 0.5, y - (size - 2) * 0.5, size, size);
        continue;
      }
      const bright = hs < 0.035;
      const style = hs < 0.08 ? STAR_STEEL : hs < 0.12 ? STAR_WARM : STAR_WHITE;
      if (style !== last) { ctx.fillStyle = style; last = style; }
      const size = bright ? 2.4 + 1.6 * star : 1.6 + 1.4 * star;
      ctx.globalAlpha = 0.2 + 0.8 * star;
      ctx.fillRect(x + 1 - size * 0.5, y + 1 - size * 0.5, size, size);
      if (bright && star > 0.2) {
        const len = 3 + 7 * star;
        ctx.globalAlpha = 0.6 * star;
        ctx.fillRect(x + 1 - len, y + 0.5, len * 2, 1);
        ctx.fillRect(x + 0.5, y + 1 - len, 1, len * 2);
      }
    }
  }
  if (starEnv > 0) drawShootingStars(ctx, sky, t - endMs, starEnv);
  ctx.globalAlpha = 1;
}

function drawShootingStars(ctx: CanvasRenderingContext2D, sky: AuroraSky, t: number, env: number): void {
  // `t` is ms after the front finished crossing the screen.
  const starts = [-570, 420, 1150];
  ctx.lineWidth = 1.4;
  for (let i = 0; i < starts.length; i++) {
    const k = (t - starts[i]!) / 520;
    if (k <= 0 || k >= 1) continue;
    const ph = sky.phases[i]!, dir = ph > Math.PI ? -1 : 1, ang = 0.45 + (ph / (Math.PI * 2)) * 0.35;
    const sx = sky.w * (0.15 + 0.7 * ((ph * 1.618) % 1)), sy = 10 + sky.h * 0.35 * ((ph * 2.414) % 1);
    const hx = sx + dir * Math.cos(ang) * k * 280, hy = sy + Math.sin(ang) * k * 280, len = 100 * Math.sin(Math.PI * k);
    const tx = hx - dir * Math.cos(ang) * len, ty = hy - Math.sin(ang) * len;
    const g = ctx.createLinearGradient(tx, ty, hx, hy);
    g.addColorStop(0, "rgba(245,241,233,0)");
    g.addColorStop(1, `rgba(245,241,233,${(0.9 * env).toFixed(3)})`);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = g;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.fillStyle = STAR_WHITE;
    ctx.globalAlpha = env;
    ctx.fillRect(hx - 1.3, hy - 1.3, 2.6, 2.6);
  }
}

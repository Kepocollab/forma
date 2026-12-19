/**
 * Four original dark Canvas 2D Retina overlay renderers matching DARK_SHADERS:
 * Lampe d'Etabli, Echappement & Balancier, Cendre & Foyer, Plan Bleu Nocturne.
 */
import type { Rgb, WallLookId } from "./palettes";
import { clampNum, drawGradientFallback, drawLinkedFrame, formaPaths, mixNum, rgbCss, smoothNum, type ArtFrame } from "./wallpaperArtShared";

const IVORY: Rgb = [0.961, 0.945, 0.914];
const BRASS: Rgb = [0.914, 0.659, 0.298];
const RUBY: Rgb = [0.886, 0.510, 0.369];
const EMBER: Rgb = [0.780, 0.380, 0.210];
const BLUEPRINT: Rgb = [0.424, 0.706, 0.851];

export function basaltStrataY(x: number, idx: number, t: number): number {
  if (idx === 0) return 0.26 + 0.028 * Math.sin(x * 1.15 + 0.3 + t * 0.04) + 0.014 * Math.sin(x * 2.4 - 0.8);
  if (idx === 1) return 0.10 + 0.032 * Math.sin(x * 1.05 + 1.7 - t * 0.035) + 0.016 * Math.sin(x * 2.2 + 0.6);
  if (idx === 2) return -0.07 + 0.030 * Math.sin(x * 1.25 + 3.1 + t * 0.03) + 0.015 * Math.sin(x * 2.6 - 0.4);
  if (idx === 3) return -0.23 + 0.026 * Math.sin(x * 1.18 + 4.4 - t * 0.028) + 0.014 * Math.sin(x * 2.3 + 1.2);
  return -0.37 + 0.022 * Math.sin(x * 1.32 + 5.7 + t * 0.025) + 0.012 * Math.sin(x * 2.7 - 0.9);
}

const DARK_FALLBACK: Record<WallLookId, readonly [string, string]> = {
  velin: ["#0F0D0B", "#261E14"],
  cadran: ["#0D0D0C", "#211916"],
  braise: ["#151413", "#2A1812"],
  table: ["#0B0F13", "#15232E"],
};

export const drawDarkFallback = (lookId: WallLookId, ctx: CanvasRenderingContext2D, w: number, h: number): void =>
  drawGradientFallback(ctx, w, h, DARK_FALLBACK[lookId]);

const blendRgb = (a: Rgb, b: Rgb, t: number): Rgb => [mixNum(a[0], b[0], t), mixNum(a[1], b[1], t), mixNum(a[2], b[2], t)];

function drawLampe(ctx: CanvasRenderingContext2D, f: ArtFrame): void {
  const fx = f.focus[0] * f.w, aimX = mixNum(f.w * 0.64, fx, 0.36 + 0.24 * f.wThink);
  const srcX = f.w * 0.86, y = f.h - 74, x0 = Math.max(120, f.w * 0.24), x1 = f.w - 42;
  const beamRgb = blendRgb(BRASS, f.inkRgb, 0.28);

  ctx.save();
  ctx.strokeStyle = rgbCss(beamRgb, 0.048 * (1 - 0.3 * f.wLinked)); ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(srcX, -12); ctx.lineTo(aimX - f.w * 0.24, f.h);
  ctx.moveTo(srcX, -12); ctx.lineTo(aimX + f.w * 0.30, f.h);
  ctx.stroke();

  ctx.strokeStyle = rgbCss(IVORY, 0.08 * (1 - 0.25 * f.wLinked)); ctx.lineWidth = 0.65;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();

  const count = Math.floor(Math.max(10, x1 - x0) / 10), waveX = mixNum(x0 - 80, x1 + 80, f.doneProg);
  for (let i = 0; i <= count; i += 1) {
    const tx = x0 + i * 10, tall = i % 10 === 0 ? 11 : i % 5 === 0 ? 7 : 3.5;
    const lit = Math.exp(-(((tx - aimX) / (f.w * 0.20)) ** 2));
    const glint = f.donePulse * Math.exp(-(((tx - waveX) / 56) ** 2));
    ctx.strokeStyle = rgbCss(blendRgb(IVORY, beamRgb, clampNum(lit * 0.65 + glint, 0, 1)), clampNum((0.06 + lit * 0.22 + glint * 0.45) * (1 - 0.25 * f.wLinked), 0, 0.65));
    ctx.lineWidth = i % 10 === 0 ? 0.9 : 0.6;
    ctx.beginPath(); ctx.moveTo(tx, y - tall); ctx.lineTo(tx, y); ctx.stroke();
  }
  if (f.wWork > 0.02) {
    const ix = clampNum(fx, x0, x1);
    ctx.strokeStyle = rgbCss(beamRgb, 0.62 * f.wWork); ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(ix, y - 16); ctx.lineTo(ix, y + 5); ctx.stroke();
  }
  if (f.wLinked > 0.02) drawLinkedFrame(ctx, f.w, f.h, rgbCss(BRASS, 0.42 * f.wLinked));
  ctx.restore();
}

function drawEchappement(ctx: CanvasRenderingContext2D, f: ArtFrame): void {
  const fx = f.focus[0] * f.w, fy = f.focus[1] * f.h;
  const cx = mixNum(f.w * 0.66, fx, 0.20 + 0.22 * f.wThink);
  const cy = mixNum(f.h * 0.50, fy, 0.20 + 0.22 * f.wThink);
  const minD = Math.min(f.w, f.h), rOuter = minD * 0.23, rInner = minD * 0.145;
  const osc = Math.sin(f.time * (1.2 + 0.6 * f.wThink)) * (0.28 + 0.14 * f.wWork);
  const jewelRgb = blendRgb(RUBY, f.inkRgb, 0.32);

  ctx.save();
  ctx.strokeStyle = rgbCss(IVORY, (0.095 + 0.16 * f.donePulse) * (1 - 0.28 * f.wLinked)); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx + rOuter * 0.55, cy - rOuter * 1.48); ctx.quadraticCurveTo(cx + rOuter * 0.92, cy - rOuter * 0.42, cx, cy); ctx.stroke();
  ctx.strokeStyle = rgbCss(IVORY, 0.055 * (1 - 0.28 * f.wLinked)); ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(cx - rOuter * 1.32, cy); ctx.lineTo(cx + rOuter * 1.32, cy);
  ctx.moveTo(cx, cy - rOuter * 1.32); ctx.lineTo(cx, cy + rOuter * 1.32);
  ctx.stroke();

  ctx.strokeStyle = rgbCss(IVORY, (0.125 + 0.05 * f.wWork) * (1 - 0.26 * f.wLinked)); ctx.lineWidth = 0.95;
  for (let k = 0; k < 2; k += 1) {
    ctx.beginPath(); ctx.arc(cx, cy, rOuter, osc + k * Math.PI + 0.22, osc + (k + 1) * Math.PI - 0.22); ctx.stroke();
  }
  ctx.fillStyle = rgbCss(IVORY, 0.18 * (1 - 0.26 * f.wLinked));
  for (let i = 0; i < 4; i += 1) {
    const a = osc + i * (Math.PI * 0.5) + 0.65;
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rOuter, cy + Math.sin(a) * rOuter, 1.8, 0, Math.PI * 2); ctx.fill();
  }

  ctx.strokeStyle = rgbCss(IVORY, (0.095 + 0.06 * f.wThink) * (1 - 0.28 * f.wLinked)); ctx.lineWidth = 0.65;
  ctx.beginPath();
  for (let s = 0; s <= 90; s += 1) {
    const u = s / 90, ang = osc * 0.4 + u * Math.PI * 4, rad = mixNum(10, rInner * (0.95 + osc * 0.04), u);
    const px = cx + Math.cos(ang) * rad, py = cy + Math.sin(ang) * rad;
    if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();

  if (f.wThink > 0.03) {
    for (let d = 0; d < 3; d += 1) {
      const ph = (f.time * 0.45 + d / 3) % 1;
      ctx.strokeStyle = rgbCss(jewelRgb, f.wThink * (1 - ph) * 0.20); ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.arc(cx, cy, mixNum(10, rInner * 1.15, ph), 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.strokeStyle = rgbCss(BRASS, 0.36); ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.arc(cx, cy, 6.5, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = rgbCss(jewelRgb, 0.85);
  ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.stroke(); ctx.fill();

  if (f.wLinked > 0.02) drawLinkedFrame(ctx, f.w, f.h, rgbCss(BRASS, 0.42 * f.wLinked));
  if (f.donePulse > 0.02) {
    ctx.strokeStyle = rgbCss(jewelRgb, 0.32 * f.donePulse); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, mixNum(rInner * 0.6, rOuter * 1.25, f.doneProg), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

function drawCendre(ctx: CanvasRenderingContext2D, f: ArtFrame): void {
  const asp = f.w / Math.max(f.h, 1), emberRgb = blendRgb(EMBER, f.inkRgb, 0.25);
  ctx.save();
  for (let i = 0; i < 5; i += 1) {
    ctx.beginPath();
    for (let s = 0; s <= 92; s += 1) {
      const u = s / 92, px = u * f.w, py = (0.5 - basaltStrataY((u - 0.5) * asp, i, f.time)) * f.h;
      if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    const lower = i >= 3;
    ctx.lineWidth = lower ? 0.8 : 0.6;
    ctx.strokeStyle = lower
      ? rgbCss(emberRgb, (0.14 + 0.14 * f.wWork + 0.18 * f.donePulse) * (1 - 0.25 * f.wLinked))
      : rgbCss(IVORY, (0.065 + 0.015 * (2 - i)) * (1 - 0.28 * f.wLinked));
    ctx.stroke();

    const endY = (0.5 - basaltStrataY(0.5 * asp, i, f.time)) * f.h;
    ctx.strokeStyle = rgbCss(lower ? emberRgb : IVORY, lower ? 0.26 : 0.11); ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(f.w - 30, endY); ctx.lineTo(f.w - 18, endY); ctx.stroke();
  }
  const moteAlpha = Math.max(0.08, f.wWork * 0.24, f.donePulse * 0.26);
  for (const m of f.motes) {
    const edge = smoothNum(0.10, 0.28, m.y) * (1 - smoothNum(0.76, 0.92, m.y));
    ctx.fillStyle = rgbCss(emberRgb, moteAlpha * edge);
    ctx.beginPath(); ctx.arc((m.x + Math.sin(f.time * 0.42 + m.phase) * m.drift) * f.w, m.y * f.h, 1.35, 0, Math.PI * 2); ctx.fill();
  }
  if (f.wLinked > 0.02) {
    const hy = f.h - 72;
    ctx.strokeStyle = rgbCss(BRASS, 0.34 * f.wLinked); ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(f.w - 220, hy); ctx.lineTo(f.w - 34, hy); ctx.stroke();
    drawLinkedFrame(ctx, f.w, f.h, rgbCss(BRASS, 0.42 * f.wLinked));
  }
  ctx.restore();
}

function drawPlanBleu(ctx: CanvasRenderingContext2D, f: ArtFrame): void {
  const fx = f.focus[0] * f.w, fy = f.focus[1] * f.h, bp = blendRgb(BLUEPRINT, f.inkRgb, 0.36);
  ctx.save();
  ctx.strokeStyle = rgbCss(bp, 0.085 * (1 - 0.35 * f.wLinked)); ctx.lineWidth = 0.6;
  ctx.beginPath();
  for (const r of [0.382, 0.618]) {
    ctx.moveTo(f.w * r, 0); ctx.lineTo(f.w * r, f.h);
    ctx.moveTo(0, f.h * r); ctx.lineTo(f.w, f.h * r);
  }
  for (let x = 40; x < f.w; x += 40) { ctx.moveTo(x, f.h - 54); ctx.lineTo(x, f.h - (x % 160 === 0 ? 63 : 58)); }
  for (let y = 40; y < f.h - 56; y += 40) { ctx.moveTo(f.w - (y % 160 === 0 ? 10 : 5), y); ctx.lineTo(f.w, y); }
  ctx.stroke();

  const paths = formaPaths();
  if (paths) {
    const size = Math.min(f.w, f.h) * 0.26, x = f.w * 0.68 - size * 0.5, y = f.h * 0.49 - size * 0.5, sc = size / 24;
    ctx.save();
    ctx.strokeStyle = rgbCss(bp, (0.09 + 0.04 * f.wWork + 0.14 * f.donePulse) * (1 - 0.25 * f.wLinked));
    ctx.lineWidth = 0.7; ctx.setLineDash([3, 5]);
    for (const [cx, cy, cr] of [[8.5, 8.5, 6.5], [12.3, 12.6, 3.1], [16.4, 11.4, 3.1]] as const) {
      ctx.beginPath(); ctx.arc(x + cx * sc, y + cy * sc, cr * sc, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.setLineDash([]); ctx.translate(x, y); ctx.scale(sc, sc);
    ctx.strokeStyle = rgbCss(bp, (0.14 + 0.09 * f.wWork + 0.20 * f.donePulse) * (1 - 0.22 * f.wLinked));
    ctx.lineWidth = 0.85 / sc; ctx.stroke(paths[0]); ctx.stroke(paths[1]);
    ctx.restore();
  }
  if (f.wThink > 0.02) {
    ctx.strokeStyle = rgbCss(bp, 0.20 * f.wThink); ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.arc(fx, fy, 74 + Math.sin(f.time * 1.1) * 6, 0, Math.PI * 2); ctx.stroke();
  }
  if (f.wWork > 0.02) {
    ctx.strokeStyle = rgbCss(bp, 0.18 * f.wWork); ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(0, fy); ctx.lineTo(f.w, fy); ctx.moveTo(fx, 0); ctx.lineTo(fx, f.h); ctx.stroke();
    ctx.strokeStyle = rgbCss(BRASS, 0.55 * f.wWork); ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(fx - 7, fy); ctx.lineTo(fx + 7, fy); ctx.moveTo(fx, fy - 7); ctx.lineTo(fx, fy + 7); ctx.stroke();
  }
  if (f.wLinked > 0.02) drawLinkedFrame(ctx, f.w, f.h, rgbCss(BRASS, 0.42 * f.wLinked));
  ctx.restore();
}

export function drawDarkArt(lookId: WallLookId, ctx: CanvasRenderingContext2D, frame: ArtFrame): void {
  if (lookId === "velin") drawLampe(ctx, frame);
  else if (lookId === "cadran") drawEchappement(ctx, frame);
  else if (lookId === "braise") drawCendre(ctx, frame);
  else drawPlanBleu(ctx, frame);
}

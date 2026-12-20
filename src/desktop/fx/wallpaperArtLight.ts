/**
 * Four light atelier Canvas 2D Retina overlay renderers matching LIGHT_SHADERS:
 * Velin & Plis, Cadran d'Atelier, Braise Lente, Table a Dessin.
 */
import type { Rgb, WallLookId } from "./palettes";
import { clampNum, drawGradientFallback, drawLinkedFrame, formaPaths, mixNum, rgbCss, smoothNum, type ArtFrame } from "./wallpaperArtShared";

export function velinFoldY(x: number, idx: number, t: number): number {
  if (idx === 0) return 0.24 + 0.055 * Math.sin(x * 1.45 + 0.4 + t * 0.08) + 0.024 * Math.sin(x * 2.8 - 1.1 - t * 0.05);
  if (idx === 1) return -0.02 + 0.062 * Math.sin(x * 1.28 + 2.0 - t * 0.07) + 0.022 * Math.sin(x * 2.5 + 0.7 + t * 0.045);
  return -0.28 + 0.050 * Math.sin(x * 1.55 + 3.6 + t * 0.065) + 0.020 * Math.sin(x * 2.9 - 0.3 - t * 0.04);
}

const LIGHT_FALLBACK: Record<WallLookId, readonly [string, string]> = {
  velin: ["#FAF7F2", "#E7DFD3"],
  cadran: ["#F7F4EE", "#E6EDF1"],
  braise: ["#FAF5EC", "#E8C9B4"],
  table: ["#FAF7F2", "#E8EFEA"],
};

export const drawLightFallback = (lookId: WallLookId, ctx: CanvasRenderingContext2D, w: number, h: number): void =>
  drawGradientFallback(ctx, w, h, LIGHT_FALLBACK[lookId]);

const LINE_LIGHT: Rgb = [0.094, 0.086, 0.075];
const AMBER_LIGHT: Rgb = [0.706, 0.325, 0.035];

function drawVelin(ctx: CanvasRenderingContext2D, f: ArtFrame): void {
  const asp = f.w / Math.max(f.h, 1);
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    for (let s = 0; s <= 88; s += 1) {
      const u = s / 88;
      const px = u * f.w;
      const py = (0.5 - velinFoldY((u - 0.5) * asp, i, f.time)) * f.h;
      if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = rgbCss(LINE_LIGHT, 0.068 * (1 - 0.28 * f.wLinked));
    ctx.stroke();
    if (f.wWork > 0.02 || f.donePulse > 0.02) {
      ctx.strokeStyle = rgbCss(f.inkRgb, 0.14 * f.wWork + 0.22 * f.donePulse * Math.sin(f.doneProg * Math.PI));
      ctx.stroke();
    }
  }
  const paths = formaPaths();
  if (!paths) return;
  const size = Math.min(f.w, f.h) * 0.13;
  const x = f.w - size - 38;
  const y = f.h - size - 78;
  const sc = size / 24;
  const lx = (f.focus[0] - 0.5) * 1.6;
  const ly = (f.focus[1] - 0.5) * 1.6;
  for (const [dx, dy, stroke] of [[-lx, -ly, "rgba(255,253,248,0.55)"], [lx * 0.8 + 0.9, ly * 0.8 + 0.9, "rgba(24,22,19,0.065)"]] as const) {
    ctx.save(); ctx.translate(x + dx, y + dy); ctx.scale(sc, sc);
    ctx.strokeStyle = stroke; ctx.lineWidth = 1.85; ctx.lineCap = "round";
    ctx.stroke(paths[0]); ctx.stroke(paths[1]); ctx.restore();
  }
}

function drawCadran(ctx: CanvasRenderingContext2D, f: ArtFrame): void {
  const fx = f.focus[0] * f.w, fy = f.focus[1] * f.h;
  const cx = mixNum(f.w * 0.64, fx, 0.22 + 0.25 * f.wThink);
  const cy = mixNum(f.h * 0.50, fy, 0.22 + 0.25 * f.wThink);
  const minD = Math.min(f.w, f.h);
  const r1 = minD * 0.18, r2 = minD * 0.285, r3 = minD * (0.39 + 0.025 * f.wLinked);
  const rot = f.time * 0.008, align = f.wThink * 0.55;
  const focusAng = Math.atan2(fy - cy, fx - cx);

  ctx.save();
  ctx.strokeStyle = rgbCss(LINE_LIGHT, 0.05 * (1 - 0.3 * f.wLinked)); ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(cx - r3 * 1.18, cy); ctx.lineTo(cx + r3 * 1.18, cy);
  ctx.moveTo(cx, cy - r3 * 1.18); ctx.lineTo(cx, cy + r3 * 1.18);
  ctx.stroke();

  const arc = (rad: number, alpha: number, off: number, gap: number) => {
    ctx.strokeStyle = rgbCss(LINE_LIGHT, alpha * (1 - 0.25 * f.wLinked)); ctx.lineWidth = 0.85;
    for (let k = 0; k < 3; k += 1) {
      ctx.beginPath(); ctx.arc(cx, cy, rad, off + k * (Math.PI * 2 / 3) + gap, off + (k + 1) * (Math.PI * 2 / 3) - gap); ctx.stroke();
    }
  };
  arc(r3, 0.075, rot * 0.6, 0.18);
  arc(r2, 0.095, -rot * 1.1 + align, 0.12);
  arc(r1, 0.105, rot * 1.6 - align * 0.7, 0.10);

  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * Math.PI * 2 + rot * 0.4, major = i % 5 === 0, len = major ? 8 : 4.2;
    const diff = Math.abs(Math.atan2(Math.sin(a - focusAng), Math.cos(a - focusAng)));
    ctx.strokeStyle = rgbCss(LINE_LIGHT, ((major ? 0.12 : 0.065) + Math.exp(-diff * diff * 2.5) * 0.10) * (1 - 0.2 * f.wLinked));
    ctx.lineWidth = major ? 0.85 : 0.55;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r2 - len * 0.5), cy + Math.sin(a) * (r2 - len * 0.5));
    ctx.lineTo(cx + Math.cos(a) * (r2 + len * 0.5), cy + Math.sin(a) * (r2 + len * 0.5));
    ctx.stroke();
  }

  const nibAng = -Math.PI * 0.35 + f.time * (0.22 + 0.55 * f.wThink + 0.35 * f.wWork);
  ctx.strokeStyle = rgbCss(AMBER_LIGHT, 0.18 + 0.14 * f.wThink + 0.16 * f.wWork); ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.arc(cx, cy, r1, nibAng - (0.28 + 0.32 * f.wThink + 0.24 * f.wWork), nibAng); ctx.stroke();
  ctx.fillStyle = rgbCss(AMBER_LIGHT, 0.65 + 0.22 * f.wThink + 0.20 * f.wWork);
  ctx.beginPath(); ctx.arc(cx + Math.cos(nibAng) * r1, cy + Math.sin(nibAng) * r1, 3.2, 0, Math.PI * 2); ctx.fill();

  if (f.wThink > 0.03) {
    for (let d = 1; d <= 3; d += 1) {
      const da = nibAng - d * 0.16;
      ctx.fillStyle = rgbCss(AMBER_LIGHT, f.wThink * (0.45 - d * 0.11));
      ctx.beginPath(); ctx.arc(cx + Math.cos(da) * r1, cy + Math.sin(da) * r1, 1.8, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (f.wWork > 0.02) {
    ctx.strokeStyle = rgbCss(f.inkRgb, 0.11 * f.wWork); ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(cx, cy, r1 * 0.66, 0, Math.PI * 2);
    ctx.moveTo(cx - r2 * 0.95, cy - r1 * 0.66); ctx.lineTo(cx + r2 * 0.95, cy - r1 * 0.66);
    ctx.moveTo(cx + r1 * 0.66, cy - r2 * 0.95); ctx.lineTo(cx + r1 * 0.66, cy + r2 * 0.95);
    ctx.stroke();
  }
  if (f.wLinked > 0.02) drawLinkedFrame(ctx, f.w, f.h, rgbCss(AMBER_LIGHT, 0.36 * f.wLinked));
  if (f.donePulse > 0.02) {
    ctx.strokeStyle = rgbCss(AMBER_LIGHT, 0.28 * f.donePulse); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, mixNum(r1, r3 * 1.12, f.doneProg), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

function drawBraise(ctx: CanvasRenderingContext2D, f: ArtFrame): void {
  const asp = f.w / Math.max(f.h, 1);
  const fPx = (f.focus[0] - 0.5) * asp, fPy = 0.5 - f.focus[1];
  const drift = 0.045 * Math.sin(f.time * 0.09);
  const shift = (fPx * 0.16 + fPy * 0.10) * (0.40 + 0.32 * f.wThink);
  const centers = [0.34 + drift + shift, -0.02 - drift * 0.8 + shift, -0.38 + drift * 0.6 + shift];

  ctx.save();
  ctx.lineWidth = 0.55; ctx.strokeStyle = rgbCss(LINE_LIGHT, 0.048 * (1 - 0.28 * f.wLinked));
  for (const c of centers) {
    ctx.beginPath();
    ctx.moveTo((((c - 0.31) / 0.78) / asp + 0.5) * f.w, 0);
    ctx.lineTo((((c + 0.31) / 0.78) / asp + 0.5) * f.w, f.h);
    ctx.stroke();
  }

  const y = f.h - 72, x1 = f.w - 34, x0 = x1 - Math.min(220, f.w * 0.22);
  ctx.strokeStyle = rgbCss(LINE_LIGHT, 0.09 + 0.05 * f.wLinked); ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y);
  for (let i = 0; i <= 16; i += 1) {
    const tx = mixNum(x0, x1, i / 16);
    ctx.moveTo(tx, y - (i % 4 === 0 ? 6 : 3)); ctx.lineTo(tx, y);
  }
  ctx.stroke();
  if (f.wLinked > 0.02) {
    ctx.strokeStyle = rgbCss(AMBER_LIGHT, 0.34 * f.wLinked); ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    drawLinkedFrame(ctx, f.w, f.h, rgbCss(AMBER_LIGHT, 0.36 * f.wLinked));
  }

  const moteAlpha = Math.max(0.08, f.wWork * 0.23, f.donePulse * 0.25);
  const moteRgb: Rgb = [mixNum(AMBER_LIGHT[0], f.inkRgb[0], 0.3), mixNum(AMBER_LIGHT[1], f.inkRgb[1], 0.3), mixNum(AMBER_LIGHT[2], f.inkRgb[2], 0.3)];
  for (const m of f.motes) {
    const edge = smoothNum(0.08, 0.24, m.y) * (1 - smoothNum(0.76, 0.90, m.y));
    ctx.fillStyle = rgbCss(moteRgb, moteAlpha * edge);
    ctx.beginPath(); ctx.arc((m.x + Math.sin(f.time * 0.45 + m.phase) * m.drift) * f.w, m.y * f.h, 1.3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

let baseGridCache: { key: string; canvas: HTMLCanvasElement } | null = null;

function ensureBaseGrid(w: number, h: number, step: number): HTMLCanvasElement | null {
  if (typeof document === "undefined" || w < 1 || h < 1) return null;
  const cw = Math.max(1, Math.round(w)), ch = Math.max(1, Math.round(h));
  const key = `${cw}x${ch}:${step}`;
  if (baseGridCache?.key === key) return baseGridCache.canvas;
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const cols = Math.floor(w / step), rows = Math.floor(h / step);
  const ox = (w - cols * step) * 0.5, oy = (h - rows * step) * 0.5;
  g.fillStyle = rgbCss(LINE_LIGHT, 0.075);
  g.beginPath();
  for (let r = 0; r <= rows; r += 1) {
    const y = oy + r * step;
    for (let c = 0; c <= cols; c += 1) {
      const x = ox + c * step;
      g.moveTo(x + 0.88, y);
      g.arc(x, y, 0.88, 0, Math.PI * 2);
    }
  }
  g.fill();
  g.strokeStyle = rgbCss(LINE_LIGHT, 0.075 * 1.45);
  g.lineWidth = 0.65;
  g.beginPath();
  for (let r = 0; r <= rows; r += 5) {
    const y = oy + r * step;
    for (let c = 0; c <= cols; c += 5) {
      const x = ox + c * step;
      g.moveTo(x - 3.5, y); g.lineTo(x + 3.5, y);
      g.moveTo(x, y - 3.5); g.lineTo(x, y + 3.5);
    }
  }
  g.stroke();
  baseGridCache = { key, canvas };
  return canvas;
}

function drawTable(ctx: CanvasRenderingContext2D, f: ArtFrame): void {
  const step = 28, fx = f.focus[0] * f.w, fy = f.focus[1] * f.h;
  const waveR = (f.time * 78) % (Math.max(f.w, f.h) * 0.65);
  const cols = Math.floor(f.w / step), rows = Math.floor(f.h / step);
  const ox = (f.w - cols * step) * 0.5, oy = (f.h - rows * step) * 0.5;
  const grid = ensureBaseGrid(f.w, f.h, step);
  const linked = f.wLinked > 0.02, thinking = f.wThink > 0.02, done = f.donePulse > 0.02;

  ctx.save();
  if (grid) {
    if (linked) {
      ctx.save();
      ctx.globalAlpha = mixNum(1, 0.45, f.wLinked);
      ctx.drawImage(grid, 0, 0, f.w, f.h);
      ctx.restore();
    } else {
      ctx.drawImage(grid, 0, 0, f.w, f.h);
    }
  }
  const rStart = grid && !linked && !thinking && !done ? Math.max(0, Math.floor((fy - 440 - oy) / step)) : 0;
  const rEnd = grid && !linked && !thinking && !done ? Math.min(rows, Math.ceil((fy + 440 - oy) / step)) : rows;
  const cStart = grid && !linked && !thinking && !done ? Math.max(0, Math.floor((fx - 440 - ox) / step)) : 0;
  const cEnd = grid && !linked && !thinking && !done ? Math.min(cols, Math.ceil((fx + 440 - ox) / step)) : cols;

  for (let r = rStart; r <= rEnd; r += 1) {
    const y = oy + r * step;
    for (let c = cStart; c <= cEnd; c += 1) {
      const x = ox + c * step, dist = Math.hypot(x - fx, y - fy);
      const lens = Math.exp(-(dist * dist) / 44100);
      const inside = linked
        ? smoothNum(0.08, 0.25, x / f.w) * (1 - smoothNum(0.68, 0.85, x / f.w))
          * smoothNum(0.10, 0.26, y / f.h) * (1 - smoothNum(0.70, 0.86, y / f.h))
        : 0;
      const ring = thinking ? Math.exp(-(((dist - waveR) / 48) ** 2)) : 0;
      const dDiag = done ? (x / f.w) * 0.72 + (y / f.h) * 0.28 - (f.doneProg * 1.4 - 0.2) : 0;
      const wipe = done ? Math.exp(-dDiag * dDiag * 42) : 0;
      if (grid && lens < 0.015 && ring < 0.015 && wipe < 0.015 && inside < 0.05) continue;
      let a = linked ? 0.075 * mixNum(1, mixNum(0.45, 1, inside), f.wLinked) : 0.075;
      let blend = lens * (0.28 + 0.35 * f.wThink + 0.35 * f.wWork);
      if (thinking) {
        a += ring * 0.065 * f.wThink;
        blend = clampNum(blend + ring * 0.45 * f.wThink, 0, 1);
      }
      if (done) {
        a += wipe * 0.14 * f.donePulse;
        blend = clampNum(blend + wipe * 0.85 * f.donePulse, 0, 1);
      }
      const rgb: Rgb = [mixNum(LINE_LIGHT[0], f.inkRgb[0], blend), mixNum(LINE_LIGHT[1], f.inkRgb[1], blend), mixNum(LINE_LIGHT[2], f.inkRgb[2], blend)];
      ctx.fillStyle = rgbCss(rgb, clampNum(a + lens * 0.085, 0, 0.42));
      ctx.beginPath(); ctx.arc(x, y, 0.88 + lens * 0.38, 0, Math.PI * 2); ctx.fill();
      if (r % 5 === 0 && c % 5 === 0) {
        ctx.strokeStyle = rgbCss(LINE_LIGHT, clampNum(a * 1.45, 0, 0.18)); ctx.lineWidth = 0.65;
        ctx.beginPath();
        ctx.moveTo(x - 3.5, y); ctx.lineTo(x + 3.5, y);
        ctx.moveTo(x, y - 3.5); ctx.lineTo(x, y + 3.5);
        ctx.stroke();
      }
    }
  }
  if (f.wWork > 0.02) {
    ctx.strokeStyle = rgbCss(LINE_LIGHT, 0.13 * f.wWork); ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(0, fy); ctx.lineTo(f.w, fy); ctx.moveTo(fx, 0); ctx.lineTo(fx, f.h);
    for (let y = 28; y < f.h - 56; y += 28) { ctx.moveTo(f.w - (y % 140 === 0 ? 10 : 5), y); ctx.lineTo(f.w, y); }
    ctx.stroke();
    ctx.strokeStyle = rgbCss(AMBER_LIGHT, 0.55 * f.wWork); ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(fx - 7, fy); ctx.lineTo(fx + 7, fy); ctx.moveTo(fx, fy - 7); ctx.lineTo(fx, fy + 7); ctx.stroke();
  }
  if (f.wLinked > 0.02) drawLinkedFrame(ctx, f.w, f.h, rgbCss(AMBER_LIGHT, 0.36 * f.wLinked));
  ctx.restore();
}

export function drawLightArt(lookId: WallLookId, ctx: CanvasRenderingContext2D, frame: ArtFrame): void {
  if (lookId === "velin") drawVelin(ctx, frame);
  else if (lookId === "cadran") drawCadran(ctx, frame);
  else if (lookId === "braise") drawBraise(ctx, frame);
  else drawTable(ctx, frame);
}

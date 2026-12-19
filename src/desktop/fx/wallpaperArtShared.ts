/** Shared types, math helpers, Forma Path2D monogram, and corner marks for wallpaper 2D art layers. */
import type { Rgb } from "./palettes";

export interface WallpaperMote {
  x: number;
  y: number;
  v: number;
  drift: number;
  phase: number;
}

export interface ArtFrame {
  w: number;
  h: number;
  time: number;
  focus: readonly [number, number];
  inkRgb: Rgb;
  wThink: number;
  wWork: number;
  wLinked: number;
  donePulse: number;
  doneProg: number;
  motes: readonly WallpaperMote[];
}

export const FORMA_F1 = "M2 22V8.5A6.5 6.5 0 0 1 8.5 2H22V4A3 3 0 0 1 19 7H8.8A1.8 1.8 0 0 0 7 8.8V22H2Z";
export const FORMA_F2 = "M9.2 14.5V12.6A3.1 3.1 0 0 1 12.3 9.5H19.5V11.4A3.1 3.1 0 0 1 16.4 14.5H9.2Z";

let cachedF1: Path2D | null | undefined;
let cachedF2: Path2D | null | undefined;

export function formaPaths(): readonly [Path2D, Path2D] | null {
  if (cachedF1 === undefined) {
    cachedF1 = typeof Path2D !== "undefined" ? new Path2D(FORMA_F1) : null;
    cachedF2 = typeof Path2D !== "undefined" ? new Path2D(FORMA_F2) : null;
  }
  return cachedF1 && cachedF2 ? [cachedF1, cachedF2] : null;
}

export const mixNum = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const smoothNum = (e0: number, e1: number, x: number): number => {
  const t = clampNum((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const rgbCss = (rgb: Rgb, a: number): string =>
  `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${a.toFixed(3)})`;

export function drawCornerMarks(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, len: number, stroke: string): void {
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(x, y + len); ctx.lineTo(x, y); ctx.lineTo(x + len, y);
  ctx.moveTo(x + w - len, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + len);
  ctx.moveTo(x, y + h - len); ctx.lineTo(x, y + h); ctx.lineTo(x + len, y + h);
  ctx.moveTo(x + w - len, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - len);
  ctx.stroke();
}

export function drawLinkedFrame(ctx: CanvasRenderingContext2D, w: number, h: number, stroke: string): void {
  const bw = Math.min(w * 0.56, 560);
  const bh = Math.min(h * 0.54, 340);
  drawCornerMarks(ctx, (w - bw) * 0.44, (h - bh) * 0.46, bw, bh, 16, stroke);
}

export function drawGradientFallback(ctx: CanvasRenderingContext2D, w: number, h: number, stops: readonly [string, string]): void {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, stops[0]);
  g.addColorStop(1, stops[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

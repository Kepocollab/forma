import {
  AURORA_MS,
  DAWN_RIBBONS,
  NIGHT_RIBBONS,
  clamp01,
  curtainDepth,
  depthToY,
  type AuroraField,
  type Rgb,
} from "./auroraCurve";

const LAYERS = [1, 0.62, 0.36, 0.16] as const;
const rgb = (c: Rgb): string => `rgb(${c[0]},${c[1]},${c[2]})`;
const rgba = (c: Rgb, a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

/**
 * Paints the three aurora ribbons that hang behind the curtain front, plus a
 * glowing hem. Uses 12 smooth closed ribbon polygons and layered translucent
 * strokes instead of thousands of fillRects or software shadowBlur passes.
 */
export function drawAuroraRibbons(ctx: CanvasRenderingContext2D, f: AuroraField, t: number, depths: Float32Array, clear = true): void {
  if (clear) ctx.clearRect(0, 0, f.w, f.h);
  const p = clamp01(t / AURORA_MS);
  if (p >= 1) return;
  const intensity = Math.sin(Math.PI * Math.min(1, p * 1.06)) ** 0.7;
  if (intensity < 0.01) return;
  const cols = depths.length;
  const step = f.w / (cols - 1);
  for (let i = 0; i < cols; i++) depths[i] = curtainDepth(f, i * step, t);

  const colors = f.toDark ? NIGHT_RIBBONS : DAWN_RIBBONS;
  const strength = f.toDark ? 1 : 0.7;
  const layerAlpha = intensity * strength * 0.088;
  ctx.globalCompositeOperation = f.toDark ? "lighter" : "source-over";
  for (let r = 0; r < colors.length; r++) {
    const color = colors[r]!;
    ctx.fillStyle = rgb(color);
    const ph = f.phases[r]!, k1 = 0.0085 * (1 + r * 0.6), k2 = 0.0017 * (1 + r * 0.4);
    const baseH = (34 + 46 * r) * intensity;
    for (let li = 0; li < LAYERS.length; li++) {
      const k = LAYERS[li]!;
      ctx.globalAlpha = layerAlpha * (0.62 + 0.38 * (1 - li / LAYERS.length));
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < cols; i++) {
        const y0 = depthToY(f, Math.max(-8, depths[i]!));
        if (!started) { ctx.moveTo(i * step, y0); started = true; }
        else ctx.lineTo(i * step, y0);
      }
      for (let i = cols - 1; i >= 0; i--) {
        const base = depths[i]!;
        const x = i * step;
        const h = base < -8 ? 0 : baseH * (0.45 + 0.55 * Math.sin(x * k1 + t * k2 + ph)) * k;
        ctx.lineTo(x, depthToY(f, Math.max(-8, base) - h));
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  ctx.beginPath();
  for (let i = 0; i < cols; i++) {
    const y = depthToY(f, depths[i]!);
    if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * step, y);
  }
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const glow: Rgb = f.toDark ? [87, 184, 148] : [233, 168, 76];
  const core: Rgb = f.toDark ? [190, 235, 215] : [181, 101, 29];
  ctx.lineWidth = 14;
  ctx.strokeStyle = rgba(glow, 0.14 * intensity);
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.strokeStyle = rgba(glow, 0.28 * intensity);
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = rgba(core, 0.68 * intensity);
  ctx.stroke();
}

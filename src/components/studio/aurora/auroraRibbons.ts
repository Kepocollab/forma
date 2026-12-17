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

/**
 * Paints the three aurora ribbons that hang behind the curtain front, plus a
 * glowing hem. Solid fills with per-rect globalAlpha: zero gradients and no
 * string building inside the column loop.
 */
export function drawAuroraRibbons(ctx: CanvasRenderingContext2D, f: AuroraField, t: number, depths: Float32Array): void {
  ctx.clearRect(0, 0, f.w, f.h);
  const p = clamp01(t / AURORA_MS);
  if (p >= 1) return;
  const intensity = Math.sin(Math.PI * Math.min(1, p * 1.06)) ** 0.7;
  if (intensity < 0.01) return;
  const step = f.w / (depths.length - 1);
  for (let i = 0; i < depths.length; i++) depths[i] = curtainDepth(f, i * step, t);

  const colors = f.toDark ? NIGHT_RIBBONS : DAWN_RIBBONS;
  const strength = f.toDark ? 1 : 0.7;
  ctx.globalCompositeOperation = f.toDark ? "lighter" : "source-over";
  for (let r = 0; r < colors.length; r++) {
    ctx.fillStyle = rgb(colors[r]!);
    const ph = f.phases[r]!, k1 = 0.0085 * (1 + r * 0.6), k2 = 0.0017 * (1 + r * 0.4);
    for (let i = 0; i < depths.length - 1; i++) {
      const base = depths[i]!;
      if (base < -8) continue;
      const x = i * step, x0 = Math.round(x), cw = Math.round(x + step) - x0;
      const height = (34 + 46 * r) * (0.45 + 0.55 * Math.sin(x * k1 + t * k2 + ph)) * intensity;
      if (height < 1) continue;
      const fold = 0.5 + 0.5 * Math.sin(x * 0.023 + t * 0.0032 + r * 2.1);
      const alpha = (0.09 + 0.26 * fold * fold) * intensity * strength * 0.32;
      for (const k of LAYERS) {
        const y0 = depthToY(f, base), y1 = depthToY(f, base - height * k);
        ctx.globalAlpha = alpha;
        ctx.fillRect(x0, Math.min(y0, y1), cw, Math.abs(y1 - y0) + 1);
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  ctx.beginPath();
  for (let i = 0; i < depths.length; i++) {
    const y = depthToY(f, depths[i]!);
    if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * step, y);
  }
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = f.toDark ? `rgba(190,235,215,${(0.6 * intensity).toFixed(3)})` : `rgba(181,101,29,${(0.6 * intensity).toFixed(3)})`;
  ctx.shadowColor = f.toDark ? `rgba(87,184,148,${(0.9 * intensity).toFixed(3)})` : `rgba(233,168,76,${(0.9 * intensity).toFixed(3)})`;
  ctx.shadowBlur = 16;
  ctx.stroke();
  ctx.shadowBlur = 0;
}

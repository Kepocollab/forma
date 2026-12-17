import { NIGHT_RIBBONS, type AuroraField, type Rgb } from "./auroraCurve";

const LAYERS = [1, 0.62, 0.36, 0.16] as const;
/** Arc length of one ribbon strip, px. */
const STRIP_PX = 4;
const MAX_STRIPS = 900;
const rgb = (c: Rgb): string => `rgb(${c[0]},${c[1]},${c[2]})`;

/**
 * The Aurora ribbons for a round front (the intro snap): three curtains of
 * light hang inward from the ring, folding along its circumference, plus a
 * glowing rim. Same palette and folds as the theme-switch curtain.
 */
export function drawRingRibbons(
  ctx: CanvasRenderingContext2D, f: AuroraField, cx: number, cy: number, radius: number, t: number, intensity: number,
): void {
  if (radius <= 2 || intensity < 0.01) return;
  const strips = Math.min(MAX_STRIPS, Math.max(48, Math.ceil((Math.PI * 2 * radius) / STRIP_PX)));
  const step = (Math.PI * 2) / strips, width = radius * step + 0.6;
  const base = ctx.getTransform();
  ctx.globalCompositeOperation = "lighter";
  for (let r = 0; r < NIGHT_RIBBONS.length; r++) {
    ctx.fillStyle = rgb(NIGHT_RIBBONS[r]!);
    const ph = f.phases[r]!;
    for (let i = 0; i < strips; i++) {
      const a = i * step, arc = a * 180;
      const height = Math.min(radius, (30 + 40 * r) * (0.45 + 0.55 * Math.sin(arc * 0.0085 * (1 + r * 0.6) + t * 0.0017 * (1 + r * 0.4) + ph)) * intensity);
      if (height < 1) continue;
      const fold = 0.5 + 0.5 * Math.sin(arc * 0.023 + t * 0.0032 + r * 2.1);
      ctx.globalAlpha = (0.09 + 0.26 * fold * fold) * intensity * 0.32;
      ctx.setTransform(base);
      ctx.translate(cx, cy);
      ctx.rotate(a);
      for (const k of LAYERS) ctx.fillRect(radius - height * k, -width / 2, height * k, width);
    }
  }
  ctx.setTransform(base);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = `rgba(190,235,215,${(0.6 * intensity).toFixed(3)})`;
  ctx.shadowColor = `rgba(87,184,148,${(0.9 * intensity).toFixed(3)})`;
  ctx.shadowBlur = 16;
  ctx.stroke();
  ctx.shadowBlur = 0;
}

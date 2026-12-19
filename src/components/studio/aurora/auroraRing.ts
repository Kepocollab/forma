import { NIGHT_RIBBONS, type AuroraField, type Rgb } from "./auroraCurve";

const LAYERS = [1, 0.62, 0.36, 0.16] as const;
const MAX_SEGMENTS = 180;
const rgb = (c: Rgb): string => `rgb(${c[0]},${c[1]},${c[2]})`;

/**
 * The Aurora ribbons for a round front (the intro snap): three curtains of
 * light hang inward from the ring using 12 closed polygon fills and layered
 * translucent rim strokes (zero per-strip setTransform, zero shadowBlur).
 */
export function drawRingRibbons(
  ctx: CanvasRenderingContext2D, f: AuroraField, cx: number, cy: number, radius: number, t: number, intensity: number,
): void {
  if (radius <= 2 || intensity < 0.01) return;
  const segs = Math.min(MAX_SEGMENTS, Math.max(48, Math.ceil((Math.PI * 2 * radius) / 14)));
  const step = (Math.PI * 2) / segs;
  const cos = new Float32Array(segs);
  const sin = new Float32Array(segs);
  for (let i = 0; i < segs; i++) {
    const a = i * step;
    cos[i] = Math.cos(a);
    sin[i] = Math.sin(a);
  }
  ctx.globalCompositeOperation = "lighter";
  const layerAlpha = intensity * 0.088;
  for (let r = 0; r < NIGHT_RIBBONS.length; r++) {
    ctx.fillStyle = rgb(NIGHT_RIBBONS[r]!);
    const ph = f.phases[r]!, baseH = (30 + 40 * r) * intensity;
    const k1 = 0.0085 * (1 + r * 0.6), k2 = 0.0017 * (1 + r * 0.4);
    for (let li = 0; li < LAYERS.length; li++) {
      const k = LAYERS[li]!;
      ctx.globalAlpha = layerAlpha * (0.62 + 0.38 * (1 - li / LAYERS.length));
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const idx = i === segs ? 0 : i;
        const x = cx + cos[idx]! * radius;
        const y = cy + sin[idx]! * radius;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let i = segs; i >= 0; i--) {
        const idx = i === segs ? 0 : i;
        const arc = idx * step * 180;
        const h = Math.min(radius, baseH * (0.45 + 0.55 * Math.sin(arc * k1 + t * k2 + ph)) * k);
        const rr = radius - h;
        ctx.lineTo(cx + cos[idx]! * rr, cy + sin[idx]! * rr);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = 14;
  ctx.strokeStyle = `rgba(87,184,148,${(0.14 * intensity).toFixed(3)})`;
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.strokeStyle = `rgba(87,184,148,${(0.28 * intensity).toFixed(3)})`;
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = `rgba(190,235,215,${(0.68 * intensity).toFixed(3)})`;
  ctx.stroke();
}

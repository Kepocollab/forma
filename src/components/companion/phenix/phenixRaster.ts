import { burnField } from "./phenixField";

export interface TraitColors { fg: string; surface: string; amber: string; }
export interface BurnPoint { u: number; v: number; b: number; r: number; }

/** Reads the Trait's own inks: on dark themes it keeps its paper-white disc. */
export function readTraitColors(el: Element): TraitColors {
  const css = getComputedStyle(el);
  const pick = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback;
  return { fg: pick("--fg", "#181613"), surface: pick("--surface", "#FFFFFF"), amber: pick("--ink-amber", "#B45309") };
}

/** The panicked Trait (wide eyes, big O, sweat) drawn with the same pencil filter as the live figure. */
function panicMarkup(c: TraitColors, px: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="-70 -70 240 240">
<defs><filter id="p" x="-25%" y="-25%" width="150%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="1" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.9"/></filter></defs>
<g filter="url(#p)" fill="none" stroke="${c.fg}" stroke-linecap="round" stroke-linejoin="round">
<circle cx="50" cy="50" r="43" fill="${c.surface}" stroke="none"/>
<circle cx="50" cy="50" r="43" stroke-width="3.2"/>
<circle cx="41" cy="45" r="4.6" stroke-width="3.2"/><circle cx="59" cy="45" r="4.6" stroke-width="3.2"/>
<circle cx="50" cy="64" r="5.8" stroke-width="3.2"/>
<path d="M90 14 q6 8 0 12 q-6 -4 0 -12 z" fill="${c.surface}" stroke-width="2.4"/>
<circle cx="50" cy="7" r="4.95" fill="${c.amber}" stroke="none"/>
</g></svg>`;
}

/** Rasterizes the panic face to a canvas that becomes the shader's paper. */
export async function rasterizePanic(colors: TraitColors, px: number): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(panicMarkup(colors, px))}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = px;
  canvas.getContext("2d")?.drawImage(img, 0, 0, px, px);
  return canvas;
}

/** Inked pixels of the raster, sorted by the moment the front reaches them. */
export function burnPoints(canvas: HTMLCanvasElement, stepPx: number): BurnPoint[] {
  const size = canvas.width, ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  const data = ctx.getImageData(0, 0, size, size).data, step = Math.max(1, Math.round(stepPx)), out: BurnPoint[] = [];
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      if ((data[(y * size + x) * 4 + 3] ?? 0) < 60) continue;
      const u = (x + 0.5) / size, v = (y + 0.5) / size;
      out.push({ u, v, b: burnField(u, v), r: Math.random() });
    }
  }
  return out.sort((a, b) => a.b - b.b);
}

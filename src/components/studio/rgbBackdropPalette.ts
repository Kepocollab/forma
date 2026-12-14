export type RgbTuple = readonly [number, number, number];

/**
 * Watchmaker drafting inks, warm and low-chroma: amber pencil, burnt sienna,
 * Prussian blue, botanical sage. The lattice samples these in order so a
 * cursor sweep glides between neighbouring inks instead of blinking through
 * neon stops, then settles to 0 rAF the moment it is idle.
 */
const PRISM_VARS = ["--warning", "--ink-iris", "--signal", "--ink-teal"] as const;

function parseCssRgb(raw: string): RgbTuple | null {
  const s = raw.trim();
  if (s.startsWith("#") && s.length === 7) {
    const n = Number.parseInt(s.slice(1), 16);
    if (!Number.isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  return m ? [Number(m[1]) | 0, Number(m[2]) | 0, Number(m[3]) | 0] : null;
}

export function readLatticePalette(): { prism: RgbTuple[]; dotFill: string } {
  const styles = getComputedStyle(document.documentElement);
  const prism: RgbTuple[] = [];
  for (const name of PRISM_VARS) {
    const rgb = parseCssRgb(styles.getPropertyValue(name));
    if (rgb) prism.push(rgb);
  }
  if (prism.length === 0) prism.push([30, 90, 120]);
  const dotFill = styles.getPropertyValue("--lattice-dot").trim() || styles.getPropertyValue("--line").trim() || "currentColor";
  return { prism, dotFill };
}

export function isDarkTheme(): boolean {
  const root = document.documentElement;
  return root.getAttribute("data-theme") === "dark" || root.classList.contains("dark");
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function samplePrism(prism: readonly RgbTuple[], phase: number): RgbTuple {
  const len = prism.length;
  const wrapped = ((phase % len) + len) % len;
  const idx = wrapped | 0;
  const frac = wrapped - idx;
  const a = prism[idx]!, b = prism[(idx + 1) % len]!;
  return [
    (a[0] + (b[0] - a[0]) * frac + 0.5) | 0,
    (a[1] + (b[1] - a[1]) * frac + 0.5) | 0,
    (a[2] + (b[2] - a[2]) * frac + 0.5) | 0,
  ];
}

export function fillPixel(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  if (size > 3.2 && typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, Math.min(1.8, size * 0.32));
    ctx.fill();
  } else {
    ctx.fillRect(x, y, size, size);
  }
}

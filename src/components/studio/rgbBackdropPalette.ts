export type RgbTuple = readonly [number, number, number];

export interface PrismLut {
  readonly size: number;
  readonly base: readonly string[];
  readonly hot: readonly string[];
}

export interface RgbPulseDetail {
  x?: number;
  y?: number;
  strength?: number;
  radius?: number;
}

export interface LatticeGrid {
  width: number;
  height: number;
  cols: number;
  rows: number;
  pitch: number;
  waveH: Float32Array;
  waveV: Float32Array;
}

const PRISM_VARS = ["--warning", "--ink-iris", "--signal", "--ink-teal"] as const;
/** Dark-mode lattice palette kept intact while the dark sky retreats during Dawn. */
export const DARK_LATTICE_PALETTE: { readonly prism: readonly RgbTuple[]; readonly dotFill: string } = {
  prism: [[233, 168, 76], [226, 130, 94], [108, 180, 217], [87, 184, 148]],
  dotFill: "rgba(245, 241, 233, 0.09)",
};
const SPREAD = 210;
const RESTORE = 2.8;
const DAMP = 5.2;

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
  if (typeof document === "undefined") return false;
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

/** Precomputes quantized CSS rgb strings once per resize/theme so frames allocate zero strings or tuples. */
export function buildPrismLut(prism: readonly RgbTuple[], dark: boolean, size = 64): PrismLut {
  const base: string[] = [];
  const hot: string[] = [];
  const len = prism.length;
  for (let i = 0; i < size; i++) {
    const [cr, cg, cb] = samplePrism(prism, (i / size) * len);
    const br = dark ? cr : Math.max(0, Math.round(cr * 0.72));
    const bg = dark ? cg : Math.max(0, Math.round(cg * 0.72));
    const bb = dark ? cb : Math.max(0, Math.round(cb * 0.72));
    base.push(`rgb(${br},${bg},${bb})`);
    const mix = dark ? 0.52 : 0.22;
    const hr = dark ? Math.round(cr + (255 - cr) * mix) : br;
    const hg = dark ? Math.round(cg + (255 - cg) * mix) : bg;
    const hb = dark ? Math.round(cb + (255 - cb) * mix) : bb;
    hot.push(`rgb(${hr},${hg},${hb})`);
  }
  return { size, base, hot };
}

export function injectWaveAt(g: LatticeGrid, cx: number, cy: number, dx: number, dy: number, strength: number, radius: number): void {
  const ox = ((g.width % g.pitch) * 0.5) | 0, oy = ((g.height % g.pitch) * 0.5) | 0;
  const cMin = Math.max(1, Math.floor((cx - radius - ox) / g.pitch));
  const cMax = Math.min(g.cols - 2, Math.ceil((cx + radius - ox) / g.pitch));
  const rMin = Math.max(1, Math.floor((cy - radius - oy) / g.pitch));
  const rMax = Math.min(g.rows - 2, Math.ceil((cy + radius - oy) / g.pitch));
  const r2 = radius * radius, speed = Math.hypot(dx, dy);
  for (let r = rMin; r <= rMax; r++) {
    const y = oy + r * g.pitch, row = r * g.cols;
    for (let c = cMin; c <= cMax; c++) {
      const rx = ox + c * g.pitch - cx, ry = y - cy, d2 = rx * rx + ry * ry;
      if (d2 >= r2) continue;
      const dist = Math.sqrt(d2), norm = 1 - dist / radius, falloff = norm * norm;
      const along = speed > 0.2 ? (dx * rx + dy * ry) / (dist * speed + 1) : 0;
      const idx = row + c;
      g.waveV[idx] = clamp(g.waveV[idx]! + falloff * strength * (1 + 0.42 * along), -16, 16);
      g.waveH[idx] = clamp(g.waveH[idx]! + falloff * strength * 0.032, -1.5, 2.0);
    }
  }
}

export function stepWaveGrid(g: LatticeGrid, dt: number): boolean {
  const { cols, rows, waveH, waveV } = g;
  const subSteps = dt > 0.025 ? 2 : 1, sdt = dt / subSteps;
  let maxEnergy = 0;
  for (let s = 0; s < subSteps; s++) {
    for (let r = 1; r < rows - 1; r++) {
      const row = r * cols;
      for (let c = 1; c < cols - 1; c++) {
        const i = row + c, h = waveH[i]!;
        const lap = (waveH[i - 1]! + waveH[i + 1]! + waveH[i - cols]! + waveH[i + cols]!) * 0.25 - h;
        waveV[i] = clamp(waveV[i]! + (SPREAD * lap - RESTORE * h - DAMP * waveV[i]!) * sdt, -16, 16);
      }
    }
    maxEnergy = 0;
    for (let i = 0; i < waveH.length; i++) {
      let h = clamp(waveH[i]! + waveV[i]! * sdt, -1.5, 2.0);
      const vAbs = Math.abs(waveV[i]!), hAbs = Math.abs(h);
      if (hAbs < 0.004 && vAbs < 0.02) { h = 0; waveV[i] = 0; }
      else { const e = hAbs + vAbs * 0.2; if (e > maxEnergy) maxEnergy = e; }
      waveH[i] = h;
    }
  }
  return maxEnergy >= 0.005;
}

export const GLOW_CELL = 24;

/** Pre-renders tinted soft radial glow sprites once per theme so frames blit via drawImage (zero arc() tessellation). */
export function buildGlowAtlas(lut: PrismLut): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const atlas = document.createElement("canvas");
  atlas.width = lut.size * GLOW_CELL;
  atlas.height = GLOW_CELL * 2;
  const actx = atlas.getContext?.("2d");
  if (!actx || typeof actx.createRadialGradient !== "function") return null;
  const half = GLOW_CELL * 0.5;
  for (let row = 0; row < 2; row++) {
    const palette = row === 0 ? lut.base : lut.hot;
    const cy = row * GLOW_CELL + half;
    for (let i = 0; i < lut.size; i++) {
      const cx = i * GLOW_CELL + half;
      const g = actx.createRadialGradient(cx, cy, 0, cx, cy, half);
      const rgb = palette[i]!;
      g.addColorStop(0, rgb);
      g.addColorStop(0.45, rgb.replace("rgb(", "rgba(").replace(")", ",0.48)"));
      g.addColorStop(1, rgb.replace("rgb(", "rgba(").replace(")", ",0)"));
      actx.fillStyle = g;
      actx.fillRect(i * GLOW_CELL, row * GLOW_CELL, GLOW_CELL, GLOW_CELL);
    }
  }
  return atlas;
}

export function fillPixel(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  if (size > 3.2 && typeof ctx.roundRect === "function") {
    ctx.beginPath(); ctx.roundRect(x, y, size, size, Math.min(1.8, size * 0.32)); ctx.fill();
  } else ctx.fillRect(x, y, size, size);
}

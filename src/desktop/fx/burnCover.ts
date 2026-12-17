/**
 * Native-only GPU paper cover helpers. Once the first WebGL paper frame is on
 * screen the DOM curtain drops to a transparent brand layer above the canvas;
 * released on hide/fallback, restoring the opaque cover inline styles.
 */
export type PaperRgb = readonly [number, number, number];

const FALLBACK: Record<"light" | "dark", PaperRgb> = {
  light: [0.9804, 0.9686, 0.949],
  dark: [0.0706, 0.0667, 0.0588],
};

interface SavedCover {
  el: HTMLElement;
  background: string;
  zIndex: string;
  clipPath: string;
}

let saved: SavedCover | null = null;

/** Raises the transparent curtain above the fire canvas so the brand fades over it. */
export function applyGpuCover(el: HTMLElement): void {
  if (saved?.el === el) return;
  if (saved) releaseGpuCover(saved.el);
  saved = { el, background: el.style.background, zIndex: el.style.zIndex, clipPath: el.style.clipPath };
  el.dataset.gpuReveal = "true";
  el.style.background = "transparent";
  el.style.zIndex = "71";
  el.style.clipPath = "none";
}

export function releaseGpuCover(el?: HTMLElement | null): void {
  if (!saved) return;
  if (el && saved.el !== el) return;
  const prev = saved;
  saved = null;
  const style = prev.el.style;
  if (prev.background) style.background = prev.background;
  else style.removeProperty("background");
  if (prev.zIndex) style.zIndex = prev.zIndex;
  else style.removeProperty("z-index");
  if (prev.clipPath) style.clipPath = prev.clipPath;
  else style.removeProperty("clip-path");
  delete prev.el.dataset.gpuReveal;
}

export function activeTheme(): "light" | "dark" {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function parseColor(raw: string): PaperRgb | null {
  const value = raw.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const h = hex[1] ?? "";
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = Number.parseInt(full, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value);
  if (!rgb) return null;
  return [Number(rgb[1] ?? 0) / 255, Number(rgb[2] ?? 0) / 255, Number(rgb[3] ?? 0) / 255];
}

let colorTheme = "";
let colorRgb: PaperRgb = FALLBACK.light;

/** Resolves the opaque curtain color (--bg-canvas) with light/dark token fallbacks. */
export function paperColor(theme: "light" | "dark"): PaperRgb {
  if (colorTheme === theme) return colorRgb;
  colorTheme = theme;
  colorRgb = FALLBACK[theme];
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return colorRgb;
  try {
    const style = getComputedStyle(document.documentElement);
    let raw = style.getPropertyValue("--bg-canvas");
    const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(raw.trim());
    if (ref?.[1]) raw = style.getPropertyValue(ref[1]);
    const parsed = parseColor(raw);
    if (parsed) colorRgb = parsed;
  } catch {
    /* Unavailable computed styles: keep the token fallback. */
  }
  return colorRgb;
}

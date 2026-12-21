/** Shared theme/lang/home helpers for the prewarmed native overlay page. */
import { readZoom } from "@/components/companion/trait/avatarZoom";
import { computeTraitSafeMargins } from "@/components/companion/trait/traitBounds";

export type OverlayTheme = "light" | "dark";
export type OverlayLang = "fr" | "en";

export const THEME_KEY = "forma-theme";
export const LANG_KEY = "forma-language";
const LEGACY_LANG_KEY = "forma-native-lang";

export function readOverlayTheme(): OverlayTheme {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* private mode: fall through */
  }
  return "light";
}

export function readOverlayLang(): OverlayLang {
  try {
    const saved = window.localStorage.getItem(LANG_KEY);
    if (saved === "fr" || saved === "en") return saved;
    const legacy = window.localStorage.getItem(LEGACY_LANG_KEY);
    if (legacy === "fr" || legacy === "en") {
      try { window.localStorage.setItem(LANG_KEY, legacy); } catch { /* ignore */ }
      return legacy;
    }
  } catch {
    /* private mode: fall through */
  }
  return typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export function overlayHomeOrigin(): { x: number; y: number } {
  const w = typeof window === "undefined" ? 1280 : window.innerWidth;
  const h = typeof window === "undefined" ? 800 : window.innerHeight;
  const baseRadius = w <= 639 ? 26 : 30;
  const m = computeTraitSafeMargins(baseRadius * readZoom(), undefined, 0, true);
  const fitX = w > m.left + m.right;
  const fitY = h > m.top + m.bottom;
  const targetX = w - Math.max(170, m.right + 16);
  const targetY = h - Math.max(178, m.bottom + 24);
  return {
    x: fitX ? Math.min(w - m.right, Math.max(m.left, Math.round(targetX))) : Math.round(w / 2),
    y: fitY ? Math.min(h - m.bottom, Math.max(m.top, Math.round(targetY))) : Math.round(h / 2),
  };
}

export function paintOverlayTheme(next: OverlayTheme): void {
  const root = document.documentElement;
  root.dataset.theme = next;
  root.classList.toggle("dark", next === "dark");
}

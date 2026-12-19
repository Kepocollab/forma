/** Shared theme/lang/home helpers for the prewarmed native overlay page. */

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
  return { x: Math.max(160, w - 170), y: Math.max(160, h - 178) };
}

export function paintOverlayTheme(next: OverlayTheme): void {
  const root = document.documentElement;
  root.dataset.theme = next;
  root.classList.toggle("dark", next === "dark");
}

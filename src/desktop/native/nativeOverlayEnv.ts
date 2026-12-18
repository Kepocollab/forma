/** Shared theme/lang/home helpers for the prewarmed native overlay page. */

export type OverlayTheme = "light" | "dark";
export type OverlayLang = "fr" | "en";

export const THEME_KEY = "forma-theme";
export const LANG_KEY = "forma-native-lang";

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
  } catch {
    /* private mode: fall through */
  }
  return typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export function overlayHomeOrigin(): { x: number; y: number } {
  return { x: Math.max(160, window.innerWidth - 170), y: Math.max(160, window.innerHeight - 178) };
}

export function paintOverlayTheme(next: OverlayTheme): void {
  const root = document.documentElement;
  root.dataset.theme = next;
  root.classList.toggle("dark", next === "dark");
}

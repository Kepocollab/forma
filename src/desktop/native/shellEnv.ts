/**
 * Single source of truth distinguishing Tauri IPC host vs mounted native transparent overlay DOM.
 * Prevents split-brain between `main` Tauri window, `?shell=native` previews, and `overlay.html`.
 */

type TauriLikeWindow = Window & { readonly __TAURI_INTERNALS__?: unknown };

/** True when running inside a Tauri host (main window or overlay) or previewing `?shell=native`. */
export function isTauriHost(): boolean {
  if (typeof window !== "undefined" && Boolean((window as TauriLikeWindow).__TAURI_INTERNALS__)) return true;
  if (typeof location === "undefined") return false;
  return location.protocol === "tauri:" || new URLSearchParams(location.search).get("shell") === "native";
}

/** True ONLY inside the mounted transparent native desktop overlay (`overlay.html`, `data-shell="native"`). */
export function isNativeOverlay(): boolean {
  return typeof document !== "undefined" && document.documentElement?.dataset?.shell === "native";
}

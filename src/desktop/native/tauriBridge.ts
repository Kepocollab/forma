/**
 * Minimal typed bridge to the Tauri v2 native shell.
 * invoke-only: @tauri-apps/api is not installed and every call is a guarded
 * no-op outside Tauri, so the web build never throws or rejects.
 */

export type DesktopPlatform = "mac" | "windows" | "linux";

export interface DesktopInfo {
  platform: DesktopPlatform;
  version: string;
}

export interface NativeLaunchPayload {
  lang?: "fr" | "en";
  theme?: "light" | "dark";
  prompt?: string;
  source?: string;
}

export type NativeHitRect = readonly [number, number, number, number];

interface TauriInternals {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

type TauriWindow = Window & { __TAURI_INTERNALS__?: TauriInternals };

function getInternals(): TauriInternals | null {
  if (typeof window === "undefined") return null;
  return (window as TauriWindow).__TAURI_INTERNALS__ ?? null;
}

export function isNativeShell(): boolean {
  if (getInternals()) return true;
  if (typeof location === "undefined") return false;
  return location.protocol === "tauri:" || new URLSearchParams(location.search).get("shell") === "native";
}

export async function setClickThrough(ignore: boolean): Promise<void> {
  const api = getInternals();
  if (!api) return;
  try {
    await api.invoke<void>("set_click_through", { ignore });
  } catch {
    /* Native command unavailable: stay click-through safe and never throw. */
  }
}

export async function desktopInfo(): Promise<DesktopInfo | null> {
  const api = getInternals();
  if (!api) return null;
  try {
    const raw: unknown = await api.invoke<unknown>("desktop_info");
    if (!raw || typeof raw !== "object") return null;
    const { platform, version } = raw as { platform?: unknown; version?: unknown };
    if (platform !== "mac" && platform !== "windows" && platform !== "linux") return null;
    if (typeof version !== "string") return null;
    return { platform, version };
  } catch {
    return null;
  }
}

export function hideOverlay(): Promise<void> {
  const api = getInternals();
  if (!api) return Promise.resolve();
  try {
    return Promise.resolve(api.invoke<void>("hide_overlay")).catch(() => undefined);
  } catch {
    /* Native command unavailable: no-op. */
    return Promise.resolve();
  }
}

function sanitizeLaunch(raw: unknown): NativeLaunchPayload {
  if (!raw || typeof raw !== "object") return {};
  const data = raw as Record<string, unknown>;
  const out: NativeLaunchPayload = {};
  if (data.lang === "fr" || data.lang === "en") out.lang = data.lang;
  if (data.theme === "light" || data.theme === "dark") out.theme = data.theme;
  if (typeof data.prompt === "string" && data.prompt.trim()) out.prompt = data.prompt.trim().slice(0, 4000);
  if (typeof data.source === "string") out.source = data.source.slice(0, 32);
  return out;
}

/**
 * Tells the native shell the launch curtain is mounted. The shell shows the window and
 * returns any launch payload that arrived before the page was ready.
 */
export async function notifyOverlayReady(): Promise<NativeLaunchPayload | null> {
  const api = getInternals();
  if (!api) return null;
  try {
    const raw: unknown = await api.invoke<unknown>("overlay_ready");
    return raw ? sanitizeLaunch(raw) : null;
  } catch {
    return null;
  }
}

/** Publishes window-relative CSS-pixel hit regions; outside them the window is click-through. */
export async function setHitRegions(regions: readonly NativeHitRect[]): Promise<void> {
  const api = getInternals();
  if (!api) return;
  try {
    await api.invoke<void>("set_hit_regions", { regions });
  } catch {
    /* Keep previous regions: never throw on the input hot path. */
  }
}

export async function reportPhase(phase: number): Promise<void> {
  const api = getInternals();
  if (!api) return;
  try { await api.invoke<void>("report_phase", { phase }); } catch { /* diagnostics only */ }
}

export async function focusOverlay(): Promise<void> {
  const api = getInternals();
  if (!api) return;
  try {
    await api.invoke<void>("focus_overlay");
  } catch {
    /* No-op outside the native shell. */
  }
}

/**
 * Asks the native shell to show the real-desktop overlay window (normal app window → overlay).
 * Guarded no-op returning false outside Tauri; never throws.
 */
export async function enterRealDesktop(payload?: {
  lang?: "fr" | "en";
  theme?: "light" | "dark";
}): Promise<boolean> {
  const api = getInternals();
  if (!api) return false;
  try {
    await api.invoke<void>("enter_real_desktop", { lang: payload?.lang, theme: payload?.theme });
    return true;
  } catch {
    return false;
  }
}

/** Subscribes to shell launch requests (bridge /launch, tray, deep link). */
export function onNativeLaunch(handler: (payload: NativeLaunchPayload) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const listener = (event: Event) => {
    handler(sanitizeLaunch((event as CustomEvent<unknown>).detail));
  };
  window.addEventListener("forma-launch", listener);
  return () => window.removeEventListener("forma-launch", listener);
}

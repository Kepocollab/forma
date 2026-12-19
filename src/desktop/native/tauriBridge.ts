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
  /** Rust capture sequence for the main-app snapshot cover (internal handshake). */
  coverSeq?: number;
  /** Home Trait center + clicked burn origin inside the main window (CSS px). */
  traitX?: number;
  traitY?: number;
  burnX?: number;
  burnY?: number;
}

export interface NativeMainCover {
  png: string;
  mime?: "image/png" | "image/jpeg";
  x: number;
  y: number;
  w: number;
  h: number;
  traitX?: number;
  traitY?: number;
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

export interface NativeHidePayload {
  theme?: "light" | "dark";
  lang?: "fr" | "en";
  /** True once the overlay painted the return snapshot cover; unlocks the smooth handoff. */
  cover?: boolean;
}

export function hideOverlay(payload?: NativeHidePayload): Promise<void> {
  const api = getInternals();
  if (!api) return Promise.resolve();
  try {
    const args = {
      theme: payload?.theme ?? null,
      lang: payload?.lang ?? null,
      cover: payload?.cover === true,
    };
    return Promise.resolve(api.invoke<void>("hide_overlay", args)).catch(() => undefined);
  } catch {
    /* Native command unavailable: no-op. */
    return Promise.resolve();
  }
}

/** Main-window handshake: applies the overlay theme, paints two frames and acks the shell. */
export async function notifyMainPainted(seq: number): Promise<void> {
  const api = getInternals();
  if (!api || !Number.isInteger(seq) || seq <= 0) return;
  try {
    await api.invoke<void>("main_painted", { seq });
  } catch {
    /* Bounded shell watchdog finishes the return if the ack is lost. */
  }
}

/** Overlay handshake: the return cover finished fading onto the live main window. */
export async function notifyReturnRevealed(seq: number): Promise<void> {
  const api = getInternals();
  if (!api || !Number.isInteger(seq) || seq <= 0) return;
  try {
    await api.invoke<void>("return_revealed", { seq });
  } catch {
    /* Bounded shell watchdog hides the overlay if the ack is lost. */
  }
}

/** Subscribes to the shell's return-reveal cue (`forma-return-reveal`). */
export function onReturnReveal(handler: (seq: number) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const listener = (event: Event) => {
    const raw = (event as CustomEvent<{ seq?: unknown }>).detail?.seq;
    if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) handler(raw);
  };
  window.addEventListener("forma-return-reveal", listener);
  return () => window.removeEventListener("forma-return-reveal", listener);
}

function sanitizeLaunch(raw: unknown): NativeLaunchPayload {
  if (!raw || typeof raw !== "object") return {};
  const data = raw as Record<string, unknown>;
  const out: NativeLaunchPayload = {};
  if (data.lang === "fr" || data.lang === "en") out.lang = data.lang;
  if (data.theme === "light" || data.theme === "dark") out.theme = data.theme;
  if (typeof data.prompt === "string" && data.prompt.trim()) out.prompt = data.prompt.trim().slice(0, 4000);
  if (typeof data.source === "string") out.source = data.source.slice(0, 32);
  if (typeof data.coverSeq === "number" && Number.isInteger(data.coverSeq) && data.coverSeq > 0) out.coverSeq = data.coverSeq;
  if (typeof data.traitX === "number" && Number.isFinite(data.traitX)) out.traitX = data.traitX;
  if (typeof data.traitY === "number" && Number.isFinite(data.traitY)) out.traitY = data.traitY;
  if (typeof data.burnX === "number" && Number.isFinite(data.burnX)) out.burnX = data.burnX;
  if (typeof data.burnY === "number" && Number.isFinite(data.burnY)) out.burnY = data.burnY;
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

/**
 * Fetches the snapshot of the real app window (base64 PNG + overlay CSS rect) captured for this
 * launch. Waits off the UI thread in Rust if the capture is still running; null = paper fallback.
 */
export async function claimMainCover(seq?: number): Promise<NativeMainCover | null> {
  const api = getInternals();
  if (!api) return null;
  try {
    const raw: unknown = await api.invoke<unknown>("main_cover", { seq: seq ?? null });
    if (!raw || typeof raw !== "object") return null;
    const data = raw as Record<string, unknown>;
    const { png, x, y, w, h } = data;
    if (typeof png !== "string" || png.length < 16) return null;
    if (typeof x !== "number" || typeof y !== "number" || typeof w !== "number" || typeof h !== "number") return null;
    if (![x, y, w, h].every(Number.isFinite) || w < 8 || h < 8) return null;
    const out: NativeMainCover = { png, x, y, w, h };
    if (data.mime === "image/png" || data.mime === "image/jpeg") out.mime = data.mime;
    if (typeof data.traitX === "number" && Number.isFinite(data.traitX) && typeof data.traitY === "number" && Number.isFinite(data.traitY)) {
      out.traitX = data.traitX;
      out.traitY = data.traitY;
    }
    return out;
  } catch {
    return null;
  }
}

/** Tells the native shell the snapshot is decoded/prefetched so it can dispatch the launch. */
export async function notifyCoverPreloaded(seq?: number): Promise<void> {
  const api = getInternals();
  if (!api) return;
  try {
    await api.invoke<void>("cover_preloaded", { seq: seq ?? null });
  } catch {
    /* Handshake is best-effort; the shell watchdog falls back to plain launch. */
  }
}

/** Tells the native shell the cover is painted: it hides the app window, then the burn starts. */
export async function notifyCoverPainted(seq?: number): Promise<void> {
  const api = getInternals();
  if (!api) return;
  try {
    await api.invoke<void>("cover_painted", { seq: seq ?? null });
  } catch {
    /* Never throw on the reveal path. */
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
export async function notifyMainHandoff(seq: number, traitX?: number | null, traitY?: number | null): Promise<void> {
  const api = getInternals();
  if (!api || !Number.isInteger(seq) || seq <= 0) return;
  try {
    await api.invoke<void>("main_handoff", { seq, traitX: traitX ?? null, traitY: traitY ?? null });
  } catch { /* Bounded shell wait continues if ack is lost. */ }
}

export async function enterRealDesktop(payload?: {
  lang?: "fr" | "en";
  theme?: "light" | "dark";
  traitX?: number;
  traitY?: number;
  burnX?: number;
  burnY?: number;
  handoff?: boolean;
}): Promise<boolean> {
  const api = getInternals();
  if (!api) return false;
  try {
    const args: Record<string, unknown> = { lang: payload?.lang, theme: payload?.theme };
    if (payload?.traitX !== undefined) args.traitX = payload.traitX;
    if (payload?.traitY !== undefined) args.traitY = payload.traitY;
    if (payload?.burnX !== undefined) args.burnX = payload.burnX;
    if (payload?.burnY !== undefined) args.burnY = payload.burnY;
    if (payload?.handoff === true) args.handoff = true;
    await api.invoke<void>("enter_real_desktop", args);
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

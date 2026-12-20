export const NATIVE_ENGINE_BASE = "http://127.0.0.1:4319";

interface NativeWindow extends Window {
  __TAURI_INTERNALS__?: unknown;
  __TAURI__?: unknown;
  __formaNativeFetchInstalled?: boolean;
}

let activeWrapped: typeof fetch | null = null;

function nativeWindow(): NativeWindow | null {
  if (typeof window === "undefined") return null;
  return window as unknown as NativeWindow;
}

function hasNativeShellParam(): boolean {
  if (typeof location !== "undefined") {
    if (location.protocol === "tauri:") return true;
    if (typeof location.hostname === "string" && /(?:^|\.)tauri\.localhost$/i.test(location.hostname)) return true;
  }
  const win = nativeWindow();
  const raw = typeof location !== "undefined" ? location.search : win?.location?.search;
  if (typeof raw !== "string" || raw.length === 0) return false;
  return new URLSearchParams(raw).get("shell") === "native";
}

/** True inside the Tauri webview (Tauri globals present or `?shell=native`). Never throws in SSR/Node. */
export function isNativeWebview(): boolean {
  const win = nativeWindow();
  if (win && (win.__TAURI_INTERNALS__ !== undefined || win.__TAURI__ !== undefined)) return true;
  return hasNativeShellParam();
}

/** Rewrites a same-origin `/api/...` path to the bundled Rust sidecar origin; all other inputs pass through. */
export function nativeApiUrl(input: string, base: string = NATIVE_ENGINE_BASE): string {
  if (!input.startsWith("/api/")) return input;
  const origin = base.endsWith("/") ? base.slice(0, -1) : base;
  return `${origin}${input}`;
}

/**
 * Installs a `window.fetch` wrapper that routes relative `/api/*` string calls to the native sidecar.
 * Idempotent and a no-op outside the native webview. Returns a restore function that unwraps only if still installed.
 */
export function installNativeFetch(base: string = NATIVE_ENGINE_BASE): () => void {
  if (!isNativeWebview()) return () => {};
  const win = nativeWindow();
  if (!win || typeof win.fetch !== "function") return () => {};
  if (win.__formaNativeFetchInstalled === true && activeWrapped !== null && win.fetch === activeWrapped) {
    return () => {};
  }

  const original = win.fetch;
  const wrapped: typeof fetch = function (this: unknown, ...args: Parameters<typeof fetch>): Promise<Response> {
    const input = args[0];
    if (typeof input === "string") {
      const rewritten = nativeApiUrl(input, base);
      if (rewritten !== input) args[0] = rewritten;
    }
    return original.apply(this, args);
  };

  win.fetch = wrapped;
  win.__formaNativeFetchInstalled = true;
  activeWrapped = wrapped;

  return () => {
    if (win.fetch === wrapped) {
      win.fetch = original;
      win.__formaNativeFetchInstalled = false;
    }
    if (activeWrapped === wrapped) activeWrapped = null;
  };
}

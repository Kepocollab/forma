/** Opens an external http(s) URL in the user's real OS browser (Tauri command or window.open). */

interface TauriInvokeWindow extends Window {
  __TAURI_INTERNALS__?: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
}

export function sanitizeExternalHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  const safe = sanitizeExternalHttpUrl(rawUrl);
  if (!safe || typeof window === "undefined") return false;
  const invoke = (window as TauriInvokeWindow).__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === "function") {
    try {
      await invoke<void>("open_external_url", { url: safe });
      return true;
    } catch {
      /* fallback to browser window.open below */
    }
  }
  try {
    return window.open(safe, "_blank", "noopener,noreferrer") !== null;
  } catch {
    return false;
  }
}

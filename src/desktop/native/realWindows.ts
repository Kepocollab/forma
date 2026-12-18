/** Bridge to the native shell's real macOS window registry (CoreGraphics + Accessibility).
 *  Polls on-screen app windows while the real-desktop stage is open and feeds the link
 *  target registry, so Trait can link to ANY real window on the desktop — not only Forma's
 *  simulated ones. Never throws outside Tauri or when a command is unavailable. */
import { useEffect } from "react";
import { setRealWindows, type RealWindowInfo } from "../link/windowTargets";

interface TauriInvokeWindow extends Window {
  __TAURI_INTERNALS__?: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
}

export interface RealReadBlock {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly role?: string;
}

export interface RealReadResult {
  readonly trusted: boolean;
  readonly reason: string;
  readonly title?: string;
  readonly blocks: RealReadBlock[];
}

export interface RealWindowsPayload {
  readonly windows: RealWindowInfo[];
  readonly trusted: boolean;
}

const bridge = (): TauriInvokeWindow["__TAURI_INTERNALS__"] | undefined => (
  typeof window === "undefined" ? undefined : (window as TauriInvokeWindow).__TAURI_INTERNALS__
);

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export async function fetchRealWindows(): Promise<RealWindowsPayload | null> {
  const api = bridge();
  if (!api) return null;
  try {
    const raw = await api.invoke<unknown>("real_windows");
    if (!raw || typeof raw !== "object") return null;
    const data = raw as { windows?: unknown; trusted?: unknown };
    if (!Array.isArray(data.windows)) return null;
    const windows: RealWindowInfo[] = [];
    for (const item of data.windows) {
      if (!item || typeof item !== "object") continue;
      const w = item as Record<string, unknown>;
      const id = str(w.id), app = str(w.app), title = str(w.title);
      const pid = num(w.pid), windowId = num(w.windowId);
      const x = num(w.x), y = num(w.y), width = num(w.w), height = num(w.h);
      if (!id || !app || !pid || !windowId || width < 80 || height < 60) continue;
      windows.push({ id, app, title, pid, windowId, x, y, w: width, h: height });
    }
    return { windows, trusted: data.trusted === true };
  } catch {
    return null;
  }
}

export async function readRealWindow(pid: number, windowId: number): Promise<RealReadResult> {
  const api = bridge();
  if (!api) return { trusted: false, reason: "no_native_bridge", blocks: [] };
  try {
    const raw = await api.invoke<unknown>("real_window_read", { pid, windowId });
    if (!raw || typeof raw !== "object") return { trusted: false, reason: "bad_response", blocks: [] };
    const data = raw as { trusted?: unknown; reason?: unknown; title?: unknown; blocks?: unknown };
    const blocks: RealReadBlock[] = [];
    if (Array.isArray(data.blocks)) {
      for (const item of data.blocks) {
        if (!item || typeof item !== "object") continue;
        const b = item as Record<string, unknown>;
        const text = str(b.text).trim();
        if (!text) continue;
        blocks.push({ id: str(b.id), text, x: num(b.x), y: num(b.y), w: num(b.w), h: num(b.h), role: str(b.role) });
      }
    }
    return { trusted: data.trusted === true, reason: str(data.reason), title: str(data.title), blocks };
  } catch {
    return { trusted: false, reason: "invoke_failed", blocks: [] };
  }
}

/** Keeps the real-window target registry fresh while the real desktop is shown. */
export function useNativeRealWindows(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      setRealWindows([]);
      return undefined;
    }
    let stopped = false, timer = 0, misses = 0;
    const poll = async () => {
      const res = await fetchRealWindows();
      if (stopped) return;
      if (res) {
        misses = 0;
        setRealWindows(res.windows);
        const root = document.documentElement;
        const ax = res.trusted ? "1" : "0", count = String(res.windows.length);
        if (root.dataset.realAx !== ax) root.dataset.realAx = ax;
        if (root.dataset.realCount !== count) root.dataset.realCount = count;
      } else if (++misses >= 4) {
        return; // No native command (browser stub): stop polling.
      }
      timer = window.setTimeout(poll, 420);
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      setRealWindows([]);
      delete document.documentElement.dataset.realAx;
      delete document.documentElement.dataset.realCount;
    };
  }, [enabled]);
}

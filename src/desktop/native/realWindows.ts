/** Bridge to the native shell's real macOS window registry (CoreGraphics + Accessibility).
 *  Polls on-screen app windows while the real-desktop stage is open and feeds the link
 *  target registry, so Trait can link to ANY real window on the desktop — not only Forma's
 *  simulated ones. Never throws outside Tauri or when a command is unavailable. */
import { useEffect } from "react";
import type { WinBox } from "../link/linkTypes";
import { patchRealWindowRect, setRealWindows, type RealWindowInfo } from "../link/windowTargets";

interface TauriInvokeWindow extends Window {
  __TAURI_INTERNALS__?: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
  __formaRealRect?: (id: number, x: number, y: number, w: number, h: number) => void;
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
const posInt = (v: unknown): number => {
  const n = typeof v === "number" ? v : NaN;
  return Number.isInteger(n) && n > 0 ? n : 0;
};

function activeLinkedWindowId(): number | null {
  if (typeof document === "undefined") return null;
  const raw = document.documentElement.dataset.linkTarget ?? "";
  if (!raw.startsWith("real-")) return null;
  return posInt(Number.parseInt(raw.slice(5), 10)) || null;
}

export async function fetchRealWindows(): Promise<RealWindowsPayload | null> {
  const api = bridge();
  if (!api) return null;
  try {
    const linkedId = activeLinkedWindowId();
    const raw = await api.invoke<unknown>("real_windows", linkedId !== null ? { linkedId } : undefined);
    if (!raw || typeof raw !== "object") return null;
    const data = raw as { windows?: unknown; trusted?: unknown };
    if (!Array.isArray(data.windows)) return null;
    const windows: RealWindowInfo[] = [];
    for (const item of data.windows) {
      if (!item || typeof item !== "object") continue;
      const w = item as Record<string, unknown>;
      const id = str(w.id).trim(), app = str(w.app).trim(), title = str(w.title);
      const pid = posInt(w.pid), windowId = posInt(w.windowId);
      const x = num(w.x), y = num(w.y), width = num(w.w), height = num(w.h);
      const onScreen = w.onScreen === false ? false : true;
      if (!onScreen || !id || !app || !pid || !windowId || width < 40 || height < 40) continue;
      windows.push({ id, app, title, pid, windowId, x, y, w: width, h: height, onScreen });
    }
    return { windows, trusted: data.trusted === true };
  } catch {
    return null;
  }
}

export async function readRealWindow(pid: number, windowId: number): Promise<RealReadResult> {
  const api = bridge();
  if (!api) return { trusted: false, reason: "no_native_bridge", blocks: [] };
  if (!posInt(pid) || !posInt(windowId)) return { trusted: false, reason: "invalid_window", blocks: [] };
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
        const bw = Math.max(0, num(b.w)), bh = Math.max(0, num(b.h));
        blocks.push({ id: str(b.id), text, x: num(b.x), y: num(b.y), w: bw, h: bh, role: str(b.role) });
      }
    }
    return { trusted: data.trusted === true, reason: str(data.reason), title: str(data.title), blocks };
  } catch {
    return { trusted: false, reason: "invoke_failed", blocks: [] };
  }
}

/** Grace polls after WindowServer stops reporting a window (tight ~320ms max for linked windows). */
const ACTIVE_GRACE_POLLS = 2;
const LINKED_RETRY_MS = 160;
const IDLE_GRACE_POLLS = 1;
const ACTIVE_POLL_MS = 420;
const IDLE_POLL_MS = 1200;
const ACTIVE_WINDOW_MS = 1800;
const BACKOFF_BASE_MS = 1200;
const BACKOFF_MAX_MS = 5000;

function isLinkInteractionActive(lastPointerAt: number): boolean {
  if (typeof document === "undefined") return false;
  if (activeLinkedWindowId() !== null) return true;
  const ds = document.documentElement.dataset;
  if (ds.linkActive === "true" || ds.linkPhase === "dragging" || ds.linkPhase === "hover" || ds.linkPhase === "linked") return true;
  if (document.querySelector("[data-dragging-companion]") !== null) return true;
  return performance.now() - lastPointerAt < ACTIVE_WINDOW_MS;
}

/** Keeps the real-window target registry fresh while the real desktop is shown. */
export function useNativeRealWindows(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !bridge()) {
      setRealWindows([]);
      delete document.documentElement.dataset.realAx;
      delete document.documentElement.dataset.realCount;
      return undefined;
    }
    let stopped = false, timer = 0, misses = 0, pollEpoch = 0;
    let lastPointerAt = -Infinity, lastPollAt = -Infinity, inFlight = false, repollPending = false;
    let lastPush: { id: number; at: number; rect: WinBox } | null = null;
    const retained = new Map<string, { info: RealWindowInfo; gone: number; index: number }>();
    const schedule = (delay: number) => {
      if (stopped || document.hidden) return;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => { timer = 0; void poll(); }, delay);
    };
    const nextDelay = (ok: boolean): number => {
      if (!ok) return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * (2 ** Math.min(Math.max(0, misses - 1), 3)));
      return isLinkInteractionActive(lastPointerAt) ? ACTIVE_POLL_MS : IDLE_POLL_MS;
    };
    const poll = async () => {
      if (stopped || document.hidden || inFlight) return;
      const myEpoch = pollEpoch;
      const startedAt = performance.now();
      inFlight = true;
      const res = await fetchRealWindows();
      inFlight = false;
      lastPollAt = performance.now();
      if (stopped || document.hidden) return;
      if (myEpoch !== pollEpoch) { repollPending = false; schedule(0); return; }
      let retryLinkedFast = false;
      if (res) {
        misses = 0;
        if (lastPush && lastPush.at >= startedAt) {
          const pushKey = `real-${lastPush.id}`;
          const idx = res.windows.findIndex((w) => w.id === pushKey);
          if (idx >= 0) {
            const r = lastPush.rect;
            res.windows[idx] = { ...res.windows[idx]!, x: r.x, y: r.y, w: r.w, h: r.h };
          }
        }
        const active = isLinkInteractionActive(lastPointerAt);
        const graceLimit = active ? ACTIVE_GRACE_POLLS : IDLE_GRACE_POLLS;
        const linkedId = activeLinkedWindowId();
        const linkedKey = linkedId !== null ? `real-${linkedId}` : null;
        const seen = new Set<string>();
        res.windows.forEach((w, index) => { seen.add(w.id); retained.set(w.id, { info: w, gone: 0, index }); });
        const merged = [...res.windows];
        const kept: Array<{ info: RealWindowInfo; index: number }> = [];
        for (const [id, entry] of retained) {
          if (seen.has(id)) continue;
          entry.gone += 1;
          const limit = id === linkedKey ? ACTIVE_GRACE_POLLS : graceLimit;
          if (entry.gone <= limit) {
            kept.push({ info: entry.info, index: entry.index });
            if (id === linkedKey && entry.gone <= ACTIVE_GRACE_POLLS) retryLinkedFast = true;
          } else retained.delete(id);
        }
        kept.sort((a, b) => a.index - b.index);
        for (const item of kept) merged.splice(Math.min(item.index, merged.length), 0, item.info);
        setRealWindows(merged);
        const root = document.documentElement;
        const ax = res.trusted ? "1" : "0", count = String(merged.length);
        if (root.dataset.realAx !== ax) root.dataset.realAx = ax;
        if (root.dataset.realCount !== count) root.dataset.realCount = count;
      } else {
        misses += 1;
      }
      if (repollPending) { repollPending = false; schedule(0); return; }
      schedule(retryLinkedFast ? LINKED_RETRY_MS : nextDelay(res !== null));
    };
    const onPointerDown = () => {
      lastPointerAt = performance.now();
      misses = 0;
      if (stopped || document.hidden) return;
      if (inFlight) { repollPending = true; return; }
      const elapsed = lastPointerAt - lastPollAt;
      schedule(elapsed >= ACTIVE_POLL_MS ? 0 : ACTIVE_POLL_MS - elapsed);
    };
    const onVisibility = () => {
      pollEpoch += 1;
      if (document.hidden) {
        repollPending = false;
        if (timer) { window.clearTimeout(timer); timer = 0; }
        return;
      }
      misses = 0;
      if (stopped) return;
      if (inFlight) { repollPending = true; return; }
      schedule(0);
    };
    const onRealRect = (id: number, x: number, y: number, w: number, h: number) => {
      if (stopped) return;
      if (!Number.isInteger(id) || id <= 0) return;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) return;
      if (w < 40 || h < 40) return;
      const rect: WinBox = { x, y, w, h };
      if (patchRealWindowRect(id, rect)) {
        lastPush = { id, at: performance.now(), rect };
        const entry = retained.get(`real-${id}`);
        if (entry) entry.info = { ...entry.info, ...rect };
      }
    };
    const win = window as TauriInvokeWindow;
    win.__formaRealRect = onRealRect;
    const targetObs = new MutationObserver(() => {
      if (lastPush && lastPush.id !== activeLinkedWindowId()) lastPush = null;
      if (stopped || document.hidden) return;
      if (inFlight) { repollPending = true; return; }
      schedule(0);
    });
    targetObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-link-target"] });
    schedule(180);
    window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      targetObs.disconnect();
      if (win.__formaRealRect === onRealRect) delete win.__formaRealRect;
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      setRealWindows([]);
      delete document.documentElement.dataset.realAx;
      delete document.documentElement.dataset.realCount;
    };
  }, [enabled]);
}

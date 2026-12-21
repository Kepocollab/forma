/** Bridge to the native shell's real macOS window registry (CoreGraphics + Accessibility).
 *  Polls on-screen app windows while the real-desktop stage is open and feeds the link
 *  target registry, so Trait can link to ANY real window on the desktop — not only Forma's
 *  simulated ones. Never throws outside Tauri or when a command is unavailable. */
import { useEffect } from "react";
import type { WinBox } from "../link/linkTypes";
import { patchRealWindowRect, setRealWindows, type RealWindowInfo } from "../link/windowTargets";

interface TauriInvokeWindow extends Window {
  __TAURI_INTERNALS__?: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
  __formaRealRect?: (
    id: number, x: number, y: number, w: number, h: number,
    rawX?: number, rawY?: number, rawW?: number, rawH?: number,
  ) => void;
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
  readonly secureHit?: boolean;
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
const optNum = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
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
      const rawX = optNum(w.rawX), rawY = optNum(w.rawY), rawW = optNum(w.rawW), rawH = optNum(w.rawH);
      const hasRaw = rawX !== undefined && rawY !== undefined && rawW !== undefined && rawH !== undefined && rawW >= 40 && rawH >= 40;
      const onScreen = w.onScreen === false ? false : true;
      if (!onScreen || !id || !app || !pid || !windowId || width < 40 || height < 40) continue;
      windows.push({
        id, app, title, pid, windowId, x, y, w: width, h: height, onScreen,
        ...(hasRaw ? { rawX, rawY, rawW, rawH } : {}),
      });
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
    const data = raw as { trusted?: unknown; reason?: unknown; title?: unknown; blocks?: unknown; secureHit?: unknown };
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
    return {
      trusted: data.trusted === true,
      reason: str(data.reason),
      title: str(data.title),
      blocks,
      ...(data.secureHit === true ? { secureHit: true } : {}),
    };
  } catch {
    return { trusted: false, reason: "invoke_failed", blocks: [] };
  }
}

/** Grace polls for actively linked windows only (non-linked closed/minimized windows drop immediately). */
const ACTIVE_GRACE_POLLS = 2;
const LINKED_RETRY_MS = 160;
const ACTIVE_POLL_MS = 420, DRAG_STALE_MS = 80, HOVER_ORB_STALE_MS = 180, IDLE_POLL_MS = 1200;
const ORB_SEL = '[data-testid="desktop-companion-orb"]';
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
    let lastPointerAt = -Infinity, lastPollAt = -Infinity, lastHoverAt = -Infinity, inFlight = false, repollPending = false;
    let lastPush: { id: number; at: number; rect: WinBox; rawRect?: WinBox } | null = null;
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
            const r = lastPush.rect, rr = lastPush.rawRect;
            res.windows[idx] = {
              ...res.windows[idx]!,
              x: r.x, y: r.y, w: r.w, h: r.h,
              ...(rr ? { rawX: rr.x, rawY: rr.y, rawW: rr.w, rawH: rr.h } : {}),
            };
          }
        }
        const linkedId = activeLinkedWindowId();
        const linkedKey = linkedId !== null ? `real-${linkedId}` : null;
        const seen = new Set<string>();
        res.windows.forEach((w, index) => { seen.add(w.id); retained.set(w.id, { info: w, gone: 0, index }); });
        const merged = [...res.windows];
        const kept: Array<{ info: RealWindowInfo; index: number }> = [];
        for (const [id, entry] of retained) {
          if (seen.has(id)) continue;
          entry.gone += 1;
          if (id === linkedKey && entry.gone <= ACTIVE_GRACE_POLLS) {
            kept.push({ info: entry.info, index: entry.index });
            retryLinkedFast = true;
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
    const onPointerOver = (e: PointerEvent) => {
      if (stopped || document.hidden) return;
      if (!(e.target instanceof Element) || e.target.closest(ORB_SEL) === null) return;
      const now = performance.now();
      if (now - lastHoverAt < HOVER_ORB_STALE_MS || now - lastPollAt < HOVER_ORB_STALE_MS) return;
      lastHoverAt = now; lastPointerAt = now; misses = 0;
      if (inFlight) { repollPending = true; return; }
      schedule(0);
    };
    const onPointerDown = (e: PointerEvent) => {
      lastPointerAt = performance.now();
      misses = 0;
      if (stopped || document.hidden) return;
      if (inFlight) { repollPending = true; return; }
      const elapsed = lastPointerAt - lastPollAt;
      const onOrb = e.target instanceof Element && e.target.closest(ORB_SEL) !== null;
      const freshWindow = onOrb ? DRAG_STALE_MS : ACTIVE_POLL_MS;
      schedule(elapsed >= freshWindow ? 0 : freshWindow - elapsed);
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
    const onRealRect = (
      id: number, x: number, y: number, w: number, h: number,
      rawX?: number, rawY?: number, rawW?: number, rawH?: number,
    ) => {
      if (stopped) return;
      if (!Number.isInteger(id) || id <= 0) return;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) return;
      if (w < 40 || h < 40) return;
      const rect: WinBox = { x, y, w, h };
      const hasRaw = typeof rawX === "number" && Number.isFinite(rawX) && typeof rawY === "number" && Number.isFinite(rawY)
        && typeof rawW === "number" && Number.isFinite(rawW) && rawW >= 40 && typeof rawH === "number" && Number.isFinite(rawH) && rawH >= 40;
      const rawRect: WinBox | undefined = hasRaw ? { x: rawX, y: rawY, w: rawW, h: rawH } : undefined;
      const entry = retained.get(`real-${id}`);
      if (entry) entry.gone = 0;
      if (patchRealWindowRect(id, rect, rawRect)) {
        lastPush = { id, at: performance.now(), rect, ...(rawRect ? { rawRect } : {}) };
        if (entry) entry.info = { ...entry.info, ...rect, ...(rawRect ? { rawX: rawRect.x, rawY: rawRect.y, rawW: rawRect.w, rawH: rawRect.h } : {}) };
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
    window.addEventListener("pointerover", onPointerOver, { capture: true, passive: true });
    window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      targetObs.disconnect();
      if (win.__formaRealRect === onRealRect) delete win.__formaRealRect;
      window.removeEventListener("pointerover", onPointerOver, { capture: true });
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      setRealWindows([]);
      delete document.documentElement.dataset.realAx;
      delete document.documentElement.dataset.realCount;
    };
  }, [enabled]);
}

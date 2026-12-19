/**
 * Transport, DOM geometry helpers, rAF frame sampler and WebKit snapshotter used by native
 * overlay diagnostics (`diag.ts`). Inert work unless `installNativeDiag()` is called.
 */

export type Rect = [number, number, number, number];
export interface FrameStats { frames: number; avgMs: number; p50Ms: number; p95Ms: number; maxMs: number; maxAtMs: number; over25ms: number; over50ms: number; fps: number }
export interface Item { text: string; testid: string; rect: Rect }
interface Invoke { <T>(cmd: string, args?: Record<string, unknown>): Promise<T> }
export interface DiagWindow extends Window {
  __TAURI_INTERNALS__?: { invoke: Invoke };
  __FORMA_NATIVE_DIAG__?: boolean;
  __FORMA_NATIVE_SNAPSHOTS__?: boolean;
  __FORMA_SNAPSHOT_DIR__?: string;
}

const MAX_FRAMES = 1200;
const SNAP_DIR = "/private/tmp";

export const r1 = (n: number): number => Math.round(n * 10) / 10;
export const r2 = (n: number): number => Math.round(n * 100) / 100;
const apiOrNull = (): { invoke: Invoke } | undefined => (window as DiagWindow).__TAURI_INTERNALS__;
export const q = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T | null => root.querySelector<T>(sel);
export const qa = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T[] => Array.from(root.querySelectorAll<T>(sel));

export function rectOf(el: Element | null | undefined): Rect | null {
  if (!el || !el.isConnected) return null;
  const b = el.getBoundingClientRect();
  return b.width >= 1 && b.height >= 1 ? [r1(b.left), r1(b.top), r1(b.width), r1(b.height)] : null;
}

export function itemsOf(root: Element | null, sel: string): Item[] {
  if (!root) return [];
  const out: Item[] = [];
  for (const el of qa<HTMLElement>(sel, root)) {
    if (el.closest("[inert], [data-closing='true']")) continue;
    const rect = rectOf(el);
    if (rect) out.push({ text: (el.innerText ?? "").trim().replace(/\s+/g, " ").slice(0, 60), testid: el.dataset.testid ?? "", rect });
  }
  return out;
}

let queueTimer = 0;
const queue: string[] = [];
function flushQueue(): void {
  queueTimer = 0;
  const api = apiOrNull();
  if (!api) { if (queue.length) queueTimer = window.setTimeout(flushQueue, 250); return; }
  for (const line of queue.splice(0)) void api.invoke("diag_report", { line }).catch(() => undefined);
}

/** Sends one JSONL event through Tauri `diag_report`; queues when internals are not ready. */
export function emit(ev: string, data: Record<string, unknown> = {}, now: number = performance.now()): void {
  const line = JSON.stringify({ ev, t: r1(now), ts: Date.now(), ...data });
  const api = apiOrNull();
  if (!api) {
    queue.push(line); if (queue.length > 400) queue.shift();
    if (!queueTimer) queueTimer = window.setTimeout(flushQueue, 250);
    return;
  }
  if (queue.length) flushQueue();
  void api.invoke("diag_report", { line }).catch(() => undefined);
}

/** Independent rAF probe: push(now) every frame, stats(from, to) over arrival timestamps. */
export function createFrameSampler(): { push(now: number): void; stats(from: number, to: number): FrameStats } {
  const fT = new Float64Array(MAX_FRAMES), fD = new Float64Array(MAX_FRAMES);
  let head = 0, count = 0, last = 0;
  return {
    push(now: number): void {
      if (last > 0) { fT[head] = now; fD[head] = now - last; head = (head + 1) % MAX_FRAMES; if (count < MAX_FRAMES) count += 1; }
      last = now;
    },
    stats(from: number, to: number): FrameStats {
      const ds: { d: number; at: number }[] = [];
      for (let i = 0; i < count; i += 1) {
        const idx = (head - 1 - i + MAX_FRAMES) % MAX_FRAMES, at = fT[idx] ?? 0, d = fD[idx];
        if (at >= from && at <= to && d !== undefined) ds.push({ d, at });
      }
      if (!ds.length) return { frames: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, maxAtMs: 0, over25ms: 0, over50ms: 0, fps: 0 };
      ds.sort((a, b) => a.d - b.d);
      let sum = 0, o25 = 0, o50 = 0;
      for (const { d } of ds) { sum += d; if (d > 25) o25 += 1; if (d > 50) o50 += 1; }
      const avg = sum / ds.length, pct = (p: number): number => ds[Math.min(ds.length - 1, Math.floor(p * ds.length))]?.d ?? 0;
      const worst = ds[ds.length - 1]!;
      return { frames: ds.length, avgMs: r2(avg), p50Ms: r2(pct(0.5)), p95Ms: r2(pct(0.95)), maxMs: r2(worst.d), maxAtMs: r1(worst.at - from), over25ms: o25, over50ms: o50, fps: r1(avg > 0 ? 1000 / avg : 0) };
    },
  };
}

/** Real WebKit snapshots via Tauri `diag_snapshot`; each name is taken once, ≥320 ms apart. */
export function createSnapshotter(): (name: string, delayMs: number) => void {
  const runId = Date.now().toString(36), snapped = new Set<string>();
  let lastAt = -Infinity;
  return (name: string, delayMs: number): void => {
    if (snapped.has(name)) return;
    snapped.add(name);
    const fire = (): void => {
      const wait = lastAt + 320 - performance.now();
      if (wait > 0) { window.setTimeout(fire, wait); return; }
      const api = apiOrNull();
      if (!api) return;
      lastAt = performance.now();
      const win = window as DiagWindow;
      const rawDir = typeof win.__FORMA_SNAPSHOT_DIR__ === "string" ? win.__FORMA_SNAPSHOT_DIR__.trim() : "";
      const dir = rawDir ? rawDir.replace(/[\\/]+$/, "") : SNAP_DIR;
      const sep = (rawDir || dir).includes("\\") ? "\\" : "/";
      const path = `${dir}${sep}forma-live-${runId}-${name}.png`;
      api.invoke("diag_snapshot", { path }).then(() => emit("snapshot", { name, path, ok: true }))
        .catch((err: unknown) => emit("snapshot", { name, path, ok: false, error: String(err).slice(0, 160) }));
    };
    window.setTimeout(fire, delayMs);
  };
}

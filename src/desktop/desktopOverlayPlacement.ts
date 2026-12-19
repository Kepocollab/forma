/* Obstacle-aware placement, bounds reporting, Escape ladder, and statement checks for DesktopOpenUiOverlay. */
import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { computeActorSafeMargins, readCompanionSpot } from "@/openui/components/outils/cadre/traitHandoff";
import { linkWindowById } from "./link/windowTargets";
import { hasAnyOutil } from "./creationsBridge";

export interface DesktopRect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; readonly weight?: number; readonly pad?: number }
export type SurfaceKind = "outil" | "notebook" | "status" | "rich";

const OFFLINE_HINT_TTL_MS = 6_000;
const offlineHints = new Map<string, number>();
const normHint = (raw: string): string => raw.trim().toLowerCase().replace(/\s+/g, " ");

/** Marks a prompt whose live router call just failed so the overlay renders locally without double-hitting `/api/live`. */
export function markOfflinePromptHint(prompt: string): void {
  const key = normHint(prompt);
  if (key) offlineHints.set(key, Date.now() + OFFLINE_HINT_TTL_MS);
}

/** One-shot consumer: explicit retries bypass this automatically because the entry is cleared on read. */
export function consumeOfflinePromptHint(prompt: string): boolean {
  const key = normHint(prompt);
  if (!key) return false;
  const expiresAt = offlineHints.get(key);
  offlineHints.delete(key);
  return typeof expiresAt === "number" && expiresAt >= Date.now();
}

const isVisibleRect = (r: DOMRect): boolean => r.width > 4 && r.height > 4;
const toRect = (r: DOMRect): DesktopRect => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
const isElVisible = (el: HTMLElement): boolean => {
  const style = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
  return !(style && (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0));
};
const isNativeShell = (): boolean => typeof document !== "undefined" && document.documentElement?.dataset?.shell === "native";

export function readDesktopSafeRect(vw: number, vh: number): DesktopRect {
  const isNative = isNativeShell();
  let left = isNative ? 16 : (vw >= 900 ? 108 : 14);
  if (!isNative && vw >= 640 && typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
    let maxIconRight = 0;
    for (const el of document.querySelectorAll<HTMLElement>(".wd-icons, .wd-icon")) {
      if (!isElVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (isVisibleRect(r) && r.left < vw * 0.45 && r.right <= vw * 0.45 && r.right > maxIconRight) maxIconRight = r.right;
    }
    if (maxIconRight > 0) {
      const maxLeft = Math.max(16, vw - 16 - Math.min(360, vw - 32));
      left = Math.min(maxLeft, Math.max(vw >= 900 ? 108 : 104, Math.ceil(maxIconRight) + 12));
    }
  }
  const bottom = isNative ? (vw <= 639 ? 104 : 16) : (vw <= 639 ? 136 : 66);
  return { left, top: 16, right: Math.max(left + 120, vw - 16), bottom: Math.max(84, vh - bottom) };
}

const OPEN_WIN_SELECTOR = ".wd-win:not([data-minimized='true']):not([data-closing='true']), .ft-win:not([data-minimized='true']):not([data-closing='true'])";
const HANDLE_SELECTOR = '[data-testid="native-dock-handle"], .ns-root:not([data-prewarm="true"])';
const OBSTACLE_SELECTOR = ".rp-dock:not([data-closing='true']), .rp-card:not([data-closing='true']), .rp-pin:not([data-closing='true']), .oui-sheet:not([data-closing='true']), .ns-pop:not([data-closing='true'])";

/** Collects non-tool desktop obstacles: open & linked windows, desktop icons, repères chrome, code sheet, dock, and Trait. */
export function readDesktopObstacles(excludeEl?: HTMLElement | null): DesktopRect[] {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return [];
  const out: DesktopRect[] = [];
  const seen = new Set<HTMLElement>();
  const vw = window.innerWidth, vh = window.innerHeight, vpArea = Math.max(1, vw * vh);
  const linkId = document.documentElement?.dataset?.linkTarget;
  if (linkId) {
    const win = linkWindowById(linkId);
    if (win) {
      if (win.el) seen.add(win.el);
      out.push({ left: win.rect.x, top: win.rect.y, right: win.rect.x + win.rect.w, bottom: win.rect.y + win.rect.h, weight: win.rect.w * win.rect.h > vpArea * 0.55 ? 1 : 4 });
    }
  }
  const collect = (selector: string, make: (r: DOMRect) => DesktopRect, dedupe = false) => {
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if ((dedupe && seen.has(el)) || (excludeEl && (el === excludeEl || excludeEl.contains(el))) || !isElVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r)) continue;
      if (dedupe) seen.add(el);
      out.push(make(r));
    }
  };
  collect(OPEN_WIN_SELECTOR, (r) => ({ ...toRect(r), weight: r.width * r.height > vpArea * 0.55 ? 1 : 4 }), true);
  if (!isNativeShell() && vw >= 640) collect(".wd-icon", (r) => ({ ...toRect(r), weight: 24, pad: 10 }));
  collect(HANDLE_SELECTOR, (r) => ({ ...toRect(r), weight: 1000, pad: 12 }));
  collect(OBSTACLE_SELECTOR, (r) => ({ ...toRect(r), weight: 12 }));
  const spot = readCompanionSpot();
  if (spot) {
    const m = computeActorSafeMargins((spot.size * spot.zoom) / 2);
    out.push({ left: spot.x - m.side, top: spot.y - m.top, right: spot.x + m.side, bottom: spot.y + m.bottom, weight: 6 });
  }
  return out;
}

const overlapSum = (x: number, y: number, w: number, h: number, obstacles: readonly DesktopRect[], margin = 12): number => {
  let area = 0;
  for (const q of obstacles) {
    const pad = q.pad ?? margin;
    const ow = Math.min(x + w + pad, q.right) - Math.max(x - pad, q.left);
    const oh = Math.min(y + h + pad, q.bottom) - Math.max(y - pad, q.top);
    if (ow > 0 && oh > 0) area += ow * oh * (q.weight ?? 1);
  }
  return area;
};

/** Computes a translate3d offset from `origin` so cards/notebooks stay strictly in-bounds and dodge open/linked windows, repères, dock, code sheet & Trait. */
export function computeNonOverlappingOffset(
  size: { readonly w: number; readonly h: number },
  vw: number,
  vh: number,
  obstacles: readonly DesktopRect[],
  safe: DesktopRect = readDesktopSafeRect(vw, vh),
  origin?: { readonly left: number; readonly top: number },
): { readonly x: number; readonly y: number } {
  const cx = origin ? Math.round(origin.left) : Math.round((vw - size.w) / 2);
  const cy = origin ? Math.round(origin.top) : Math.round((vh - size.h) / 2);
  const maxX = Math.max(safe.left, safe.right - size.w), maxY = Math.max(safe.top, safe.bottom - size.h);
  const clampPt = (x: number, y: number) => ({
    x: Math.min(Math.max(Math.round(x), safe.left), maxX),
    y: Math.min(Math.max(Math.round(y), safe.top), maxY),
  });
  const base = clampPt(cx, cy);
  if (obstacles.length === 0 || overlapSum(base.x, base.y, size.w, size.h, obstacles) === 0) {
    return { x: base.x - cx, y: base.y - cy };
  }
  const gap = 22;
  const candidates: Array<{ x: number; y: number }> = [base];
  for (const q of obstacles) {
    candidates.push(
      { x: q.right + gap, y: q.top },
      { x: q.left - gap - size.w, y: q.top },
      { x: q.left, y: q.bottom + gap },
      { x: q.left, y: q.top - gap - size.h },
      { x: q.right + gap, y: cy },
      { x: q.left - gap - size.w, y: cy },
    );
  }
  const stepX = Math.max(56, Math.round(size.w / 3)), stepY = Math.max(56, Math.round(size.h / 3));
  for (let gx = safe.left; gx <= maxX; gx += stepX) {
    for (let gy = safe.top; gy <= maxY; gy += stepY) candidates.push({ x: gx, y: gy });
    candidates.push({ x: gx, y: maxY });
  }
  for (let gy = safe.top; gy <= maxY; gy += stepY) candidates.push({ x: maxX, y: gy });
  candidates.push({ x: maxX, y: maxY });
  let best = base, bestScore = Number.POSITIVE_INFINITY;
  for (const raw of candidates) {
    const p = clampPt(raw.x, raw.y);
    const score = overlapSum(p.x, p.y, size.w, size.h, obstacles) * 1000 + Math.hypot(p.x - cx, p.y - cy) * 0.05;
    if (score < bestScore) { bestScore = score; best = p; }
  }
  return { x: best.x - cx, y: best.y - cy };
}

/** True when a top-level statement assigns `componentName(...)` (never matches quoted string literals). */
export function hasProgramComponent(code: string, componentName: string): boolean {
  const re = new RegExp(`^\\s*[A-Za-z_][A-Za-z0-9_]*\\s*=\\s*${componentName}\\s*\\(`, "m");
  return re.test(code);
}

/** Counts top-level component assignments matching `componentName`. */
export function countProgramComponent(code: string, componentName: string): number {
  const re = new RegExp(`^\\s*[A-Za-z_][A-Za-z0-9_]*\\s*=\\s*${componentName}\\s*\\(`, "gm");
  return code.match(re)?.length ?? 0;
}

export const hasFallbackCard = (code: string): boolean => hasProgramComponent(code, "OutilFallback");

export function extractSurfaceKind(code: string): SurfaceKind {
  const nbCount = countProgramComponent(code, "NotebookBoard");
  if (hasAnyOutil(code) || nbCount > 1) return "outil";
  if (nbCount === 1) return "notebook";
  if (hasProgramComponent(code, "OutilClarify") || hasProgramComponent(code, "OutilPluginPrompt") || hasProgramComponent(code, "OutilFallback")) return "status";
  return "rich";
}

/** Decision #3 Escape ladder: IME -> menu/modal/code sheet -> active draw (notebook close may cancel notebook draw) -> overlay -> repere -> dock/unlink. */
export function hasHigherPriorityEscapeTarget(allowNotebookDrawing = false): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector(".sf-modal-backdrop, .fc-modal, .outil-ctx-menu, .ns-pop:not([data-closing='true']), .oui-sheet:not([data-closing='true']), .outil-dp, .ep-add-pop")) return true;
  if (document.documentElement.dataset.formaOutilDrawing === "true") return true;
  if (!allowNotebookDrawing && document.documentElement.dataset.formaNotebookDrawing === "true") return true;
  return Boolean(document.querySelector('[data-draw-state="drawing"]'));
}

/** Reports live overlay bounds (including single notebook) via rAF-batched ResizeObserver/MutationObserver. */
export function useOverlayBoundsReporter(
  cardRef: RefObject<HTMLDivElement | null>,
  visible: boolean,
  surfaceKind: SurfaceKind,
  code: string,
  onOverlayBounds?: (bounds: DesktopRect | null) => void,
  offsetKey = "",
): void {
  const measureRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!visible) { measureRef.current = null; onOverlayBounds?.(null); return; }
    let raf = 0;
    const measure = () => {
      raf = 0;
      const hostEl = cardRef.current;
      if (!hostEl) return;
      if (surfaceKind !== "outil") {
        const target = surfaceKind === "notebook" ? (hostEl.querySelector<HTMLElement>(".nb-board-box") ?? hostEl) : hostEl;
        const r = target.getBoundingClientRect();
        onOverlayBounds?.(r.width > 10 ? toRect(r) : null);
        return;
      }
      const frames = Array.from(hostEl.querySelectorAll<HTMLElement>(".outil-frame .obj, .nb-board-box"))
        .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 10);
      if (frames.length) {
        onOverlayBounds?.({
          left: Math.min(...frames.map((r) => r.left)), top: Math.min(...frames.map((r) => r.top)),
          right: Math.max(...frames.map((r) => r.right)), bottom: Math.max(...frames.map((r) => r.bottom)),
        });
      }
    };
    const schedule = () => { if (!raf) raf = window.requestAnimationFrame(measure); };
    measureRef.current = schedule;
    measure();
    const timer = window.setTimeout(schedule, 360);
    const ro = typeof ResizeObserver !== "undefined" && cardRef.current ? new ResizeObserver(schedule) : null;
    const mo = typeof MutationObserver !== "undefined" && cardRef.current ? new MutationObserver(schedule) : null;
    if (cardRef.current) { ro?.observe(cardRef.current); mo?.observe(cardRef.current, { childList: true, subtree: true }); }
    window.addEventListener("resize", schedule);
    window.addEventListener("forma:draw-handoff-done", schedule);
    return () => {
      measureRef.current = null;
      if (raf) window.cancelAnimationFrame(raf);
      window.clearTimeout(timer); ro?.disconnect(); mo?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("forma:draw-handoff-done", schedule);
      onOverlayBounds?.(null);
    };
  }, [visible, surfaceKind, code, cardRef, onOverlayBounds]);
  useLayoutEffect(() => { if (visible && offsetKey) measureRef.current?.(); }, [visible, offsetKey]);
}

/** Keeps single-surface overlays (notebook, rich, status) strictly in-bounds and clear of open/linked windows, repères, dock, code sheet & Trait. */
export function useCardPlacement(
  cardRef: RefObject<HTMLDivElement | null>,
  visible: boolean,
  surfaceKind: SurfaceKind,
  code: string,
  codeOpen: boolean,
): CSSProperties | undefined {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const offsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  useLayoutEffect(() => {
    if (!visible || surfaceKind === "outil" || typeof window === "undefined") {
      offsetRef.current = { x: 0, y: 0 };
      setOffset((p) => (p.x === 0 && p.y === 0 ? p : { x: 0, y: 0 }));
      return;
    }
    let raf = 0;
    const recompute = () => {
      raf = 0;
      const vw = window.innerWidth, vh = window.innerHeight, el = cardRef.current;
      const r = el?.getBoundingClientRect();
      const nbFallback = surfaceKind === "notebook"
        ? { w: Math.min(480, Math.max(340, vw * 0.38)) + 24, h: Math.min(520, Math.max(390, vh * 0.64)) + 30 }
        : { w: Math.min(vw * 0.9, surfaceKind === "status" ? 440 : 920), h: Math.min(vh - 88, surfaceKind === "status" ? 240 : 540) };
      const size = { w: r && r.width > 40 ? r.width : nbFallback.w, h: r && r.height > 40 ? r.height : nbFallback.h };
      const cur = offsetRef.current;
      const origin = r && r.width > 40 && r.height > 40 ? { left: r.left - cur.x, top: r.top - cur.y } : undefined;
      const safe = readDesktopSafeRect(vw, vh);
      const next = computeNonOverlappingOffset(size, vw, vh, readDesktopObstacles(el), safe, origin);
      if (Math.abs(cur.x - next.x) <= 1 && Math.abs(cur.y - next.y) <= 1) return;
      offsetRef.current = next;
      setOffset(next);
    };
    const schedule = () => { if (!raf) raf = window.requestAnimationFrame(recompute); };
    recompute();
    const t1 = window.setTimeout(schedule, 220), t2 = window.setTimeout(schedule, 650);
    const ro = typeof ResizeObserver !== "undefined" && cardRef.current ? new ResizeObserver(schedule) : null;
    const cardMo = typeof MutationObserver !== "undefined" && cardRef.current ? new MutationObserver(schedule) : null;
    if (cardRef.current) { ro?.observe(cardRef.current); cardMo?.observe(cardRef.current, { childList: true, subtree: true }); }
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(schedule) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-link-active", "data-link-target", "data-openui-code"] });
    const winLayer = document.querySelector(".wd-window-layer");
    const winMo = typeof MutationObserver !== "undefined" && winLayer ? new MutationObserver(schedule) : null;
    if (winLayer) winMo?.observe(winLayer, { childList: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("forma:draw-handoff-done", schedule);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.clearTimeout(t1); window.clearTimeout(t2);
      ro?.disconnect(); cardMo?.disconnect(); mo?.disconnect(); winMo?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("forma:draw-handoff-done", schedule);
    };
  }, [visible, surfaceKind, code, codeOpen, cardRef]);
  if (!visible || surfaceKind === "outil" || (offset.x === 0 && offset.y === 0)) return undefined;
  return { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` };
}

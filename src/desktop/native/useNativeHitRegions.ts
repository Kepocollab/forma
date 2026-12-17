/**
 * Publishes the native overlay's interactive rectangles to the Rust shell. The OS window is
 * click-through everywhere else, so only these regions receive the cursor. Re-measured on
 * structural DOM changes and throttled (≥120 ms) so streaming animations never cause layout
 * thrash; per-frame style mutations are ignored (drags are covered by pointerup + interval).
 */
import { useEffect } from "react";
import type { NativeHitRect } from "./tauriBridge";
import { setHitRegions } from "./tauriBridge";

export const NATIVE_HIT_SELECTOR = [
  "[data-native-hit]",
  ".ns-root",
  ".wd-win",
  ".ft-win",
  "[data-testid='desktop-companion-orb'] .trait-hit",
  ".wd-desktop-chat-slot",
  ".wd-sp-surface",
  ".rich-draw-card",
  ".outil-frame",
  ".outil-status-card",
  ".outil-status-wrap",
  ".nb-board-box",
  ".outil-ctx-menu",
  ".rp-card",
  ".rp-dock",
  ".rp-pin",
  ".lk-card",
  ".forma-toast",
  ".sf-modal-panel",
].join(", ");

const MAX_REGIONS = 256;
const REFRESH_MS = 240;
const THROTTLE_MS = 120;

function isInteractive(el: HTMLElement, rect: DOMRect): boolean {
  if (rect.width < 2 || rect.height < 2) return false;
  if (rect.right <= 0 || rect.bottom <= 0) return false;
  if (rect.left >= window.innerWidth || rect.top >= window.innerHeight) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === "hidden" || style.display === "none") return false;
  return style.pointerEvents !== "none";
}

function priorityOf(el: HTMLElement): number {
  return el.matches(".ns-root, [data-native-hit], [data-testid='desktop-companion-orb'] .trait-hit, .wd-desktop-chat-slot, .sf-modal-panel, .forma-toast") ? 0 : 1;
}

function area(rect: NativeHitRect): number {
  return (rect[2] - rect[0]) * (rect[3] - rect[1]);
}

function measure(): NativeHitRect[] {
  const candidates: { rect: NativeHitRect; priority: number }[] = [];
  const nodes = document.querySelectorAll<HTMLElement>(NATIVE_HIT_SELECTOR);
  for (const el of nodes) {
    if (el.closest("[inert], [data-closing='true']")) continue;
    const box = el.getBoundingClientRect();
    if (!isInteractive(el, box)) continue;
    const rect: NativeHitRect = [
      Math.max(0, Math.floor(box.left)),
      Math.max(0, Math.floor(box.top)),
      Math.min(window.innerWidth, Math.ceil(box.right)),
      Math.min(window.innerHeight, Math.ceil(box.bottom)),
    ];
    if (rect[2] - rect[0] < 2 || rect[3] - rect[1] < 2) continue;
    candidates.push({ rect, priority: priorityOf(el) });
  }
  candidates.sort((a, b) => a.priority - b.priority || area(b.rect) - area(a.rect));
  const out: NativeHitRect[] = [];
  for (const { rect } of candidates) {
    if (out.some((r) => rect[0] >= r[0] && rect[1] >= r[1] && rect[2] <= r[2] && rect[3] <= r[3])) continue;
    out.push(rect);
    if (out.length >= MAX_REGIONS) break;
  }
  return out;
}

function sameRegions(a: readonly NativeHitRect[], b: readonly NativeHitRect[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!, y = b[i]!;
    if (x[0] !== y[0] || x[1] !== y[1] || x[2] !== y[2] || x[3] !== y[3]) return false;
  }
  return true;
}

export function useNativeHitRegions(active: boolean): void {
  useEffect(() => {
    let last: NativeHitRect[] = [];
    let frame = 0;
    let timer = 0;
    let lastAt = -Infinity;
    let disposed = false;

    const publish = () => {
      frame = 0;
      timer = 0;
      if (disposed) return;
      lastAt = performance.now();
      const next = active ? measure() : [];
      if (sameRegions(next, last)) return;
      last = next;
      void setHitRegions(next);
    };
    const schedule = () => {
      if (disposed) return;
      const wait = THROTTLE_MS - (performance.now() - lastAt);
      if (wait <= 0) {
        if (!frame) frame = window.requestAnimationFrame(publish);
        return;
      }
      if (!timer) {
        timer = window.setTimeout(() => {
          timer = 0;
          if (!frame && !disposed) frame = window.requestAnimationFrame(publish);
        }, wait);
      }
    };

    publish();
    if (!active) {
      return () => {
        disposed = true;
        if (frame) window.cancelAnimationFrame(frame);
        if (timer) window.clearTimeout(timer);
        void setHitRegions([]);
      };
    }

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden", "data-closing", "data-open", "data-minimized", "data-maximized"] });
    const interval = window.setInterval(schedule, REFRESH_MS);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("pointerup", schedule, true);
    window.addEventListener("transitionend", schedule, true);

    return () => {
      disposed = true;
      observer.disconnect();
      window.clearInterval(interval);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("pointerup", schedule, true);
      window.removeEventListener("transitionend", schedule, true);
      if (frame) window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
      void setHitRegions([]);
    };
  }, [active]);
}

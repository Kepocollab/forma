/**
 * Publishes the native overlay's interactive rectangles to the Rust shell. The OS window is
 * click-through everywhere else, so only these regions receive the cursor. Boxes are read in
 * one batch before any style check (no interleaved layout/style thrash), visibility uses
 * `checkVisibility` when available and styles are memoized between DOM mutations, and
 * publishing stays throttled (≥120 ms + rAF) so streaming never causes layout storms.
 * Per-frame `style` attributes are never observed (drags are covered by pointerup + interval).
 */
import { useEffect } from "react";
import type { NativeHitRect } from "./tauriBridge";
import { setHitRegions } from "./tauriBridge";

export const NATIVE_HIT_SELECTOR = [
  "[data-native-hit]",
  ".ns-root",
  ".ns-pop",
  ".wd-win",
  ".ft-win",
  "[data-testid='desktop-companion-orb'] .trait-hit",
  ".av-size",
  ".wd-desktop-chat-slot",
  ".wd-sp-surface",
  ".rich-draw-card",
  ".outil-frame",
  ".outil-status-card",
  ".outil-status-wrap",
  ".nb-board-box",
  ".outil-ctx-menu",
  ".outil-dp",
  ".ep-add-pop",
  ".rp-card",
  ".rp-dock",
  ".rp-pin",
  ".lk-card",
  ".forma-toast",
  ".sf-modal-panel",
  ".fs-popup",
  ".fc-attach-menu-list",
  ".fcb-surface",
  ".wd-menu",
].join(", ");

const PRIORITY_SELECTOR = [
  ".ns-pop",
  "[data-native-hit]",
  "[data-testid='desktop-companion-orb'] .trait-hit",
  ".av-size",
  ".wd-desktop-chat-slot",
  ".sf-modal-panel",
  ".forma-toast",
  ".fs-popup",
  ".fc-attach-menu-list",
  ".outil-ctx-menu",
  ".outil-dp",
  ".ep-add-pop",
  ".wd-menu",
].join(", ");

const BLOCKED_ANCESTOR = "[inert], [data-closing='true']";
const MAX_REGIONS = 256;
const REFRESH_MS = 240;
const THROTTLE_MS = 120;
const STYLE_TTL_MS = 1200;

type VisibilityElement = HTMLElement & {
  checkVisibility?: (options?: { checkVisibilityCSS?: boolean }) => boolean;
};
interface StyleMemo {
  readonly epoch: number;
  readonly at: number;
  readonly visible: boolean;
  readonly pointerEvents: string;
}

const styleMemo = new WeakMap<HTMLElement, StyleMemo>();
let styleEpoch = 0;
let checkVisibilitySupport: boolean | undefined;

/** Visibility + pointer-events, cached across scans and invalidated by DOM state mutations. */
function styleState(el: HTMLElement, now: number): StyleMemo {
  const memo = styleMemo.get(el);
  if (memo && memo.epoch === styleEpoch && now - memo.at < STYLE_TTL_MS) return memo;
  const check = (el as VisibilityElement).checkVisibility;
  let visible: boolean;
  let pointerEvents: string;
  if (typeof check === "function") {
    if (checkVisibilitySupport === undefined) checkVisibilitySupport = true;
    visible = check.call(el, { checkVisibilityCSS: true });
    pointerEvents = visible ? window.getComputedStyle(el).pointerEvents : "none";
  } else {
    // Cached fallback for engines without checkVisibility: one computed-style read per epoch.
    if (checkVisibilitySupport === undefined) checkVisibilitySupport = false;
    const style = window.getComputedStyle(el);
    visible = style.display !== "none" && style.visibility !== "hidden";
    pointerEvents = style.pointerEvents;
  }
  const entry: StyleMemo = { epoch: styleEpoch, at: now, visible, pointerEvents };
  styleMemo.set(el, entry);
  return entry;
}

function priorityOf(el: HTMLElement): number {
  return el.matches(PRIORITY_SELECTOR) ? 0 : 1;
}

function area(rect: NativeHitRect): number {
  return (rect[2] - rect[0]) * (rect[3] - rect[1]);
}

interface RawBox {
  readonly el: HTMLElement;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function measure(): NativeHitRect[] {
  const viewW = window.innerWidth;
  const viewH = window.innerHeight;
  const nodes = document.querySelectorAll<HTMLElement>(NATIVE_HIT_SELECTOR);
  // Pass 1: structural filters and every layout read together, before any style read.
  const boxes: RawBox[] = [];
  for (const el of nodes) {
    if (el.closest(BLOCKED_ANCESTOR)) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    if (box.right <= 0 || box.bottom <= 0 || box.left >= viewW || box.top >= viewH) continue;
    const left = Math.max(0, Math.floor(box.left));
    const top = Math.max(0, Math.floor(box.top));
    const right = Math.min(viewW, Math.ceil(box.right));
    const bottom = Math.min(viewH, Math.ceil(box.bottom));
    if (right - left < 2 || bottom - top < 2) continue;
    boxes.push({ el, left, top, right, bottom });
  }
  // Pass 2: cached visibility / pointer-events checks.
  const now = performance.now();
  const candidates: { rect: NativeHitRect; priority: number }[] = [];
  for (const { el, left, top, right, bottom } of boxes) {
    const state = styleState(el, now);
    if (!state.visible || state.pointerEvents === "none") continue;
    candidates.push({ rect: [left, top, right, bottom], priority: priorityOf(el) });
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

    const observer = new MutationObserver((records) => {
      if (records.some((record) => record.type === "attributes")) styleEpoch += 1;
      schedule();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "hidden", "inert", "data-closing", "data-open", "data-minimized",
        "data-maximized", "data-leaving", "data-hidden", "data-ready",
      ],
    });
    const interval = window.setInterval(schedule, REFRESH_MS);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("pointerup", schedule, true);

    return () => {
      disposed = true;
      observer.disconnect();
      window.clearInterval(interval);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("pointerup", schedule, true);
      if (frame) window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
      void setHitRegions([]);
    };
  }, [active]);
}

/**
 * Publishes the native overlay's interactive rectangles to the Rust shell (click-through outside).
 * Batches layout reads before style checks, tracks inline visibility/pointerEvents/display
 * signatures so style toggles never stall behind TTL, and throttles mutation bursts.
 */
import { useEffect } from "react";
import { setNativeLassoArmed } from "./lassoBridge";
import {
  collectNativeHitRectsWithLasso, createLassoArmedHitTracker, hitRectArea, LASSO_HIT_SELECTORS,
  NATIVE_HIT_SELECTOR, PRIORITY_SELECTOR, sameHitRegions, stabilizeTraitRect,
  type HitViewport, type LassoArmedHitTracker, type LassoHitDisarmReason, type TraitHitMemo,
} from "./nativeHitSelectors";
import type { NativeHitRect } from "./tauriBridge";
import { setHitRegions } from "./tauriBridge";

export const HIT_REGIONS_DIRTY_EVENT = "forma:hit-regions-dirty";
export {
  collectNativeHitRectsWithLasso, createLassoArmedHitTracker, LASSO_HIT_SELECTORS,
  NATIVE_HIT_SELECTOR, PRIORITY_SELECTOR,
  type HitViewport, type LassoArmedHitTracker, type LassoHitDisarmReason,
};

const BLOCKED_ANCESTOR = "[inert], [data-closing='true']";
const TRAIT_HIT_SELECTOR = ".trait-hit";
const COMPANION_LAYER_SELECTOR = '[data-testid="desktop-companion-layer"]';
const AMBIENT_ANIM_TARGET_SELECTOR = ".trait-dot, .trait-ring, .trait-ring-layer, .trait-nib, .rp-mark, .lasso-wire, .forma-roving-pill, .ns-roving";
const AMBIENT_ANIMATION_RE = /^(?:trait-dot|trait-ring|trait-nib|trait-scrib|trait-think|trait-breathe|trait-blink|trait-float|trait-shimmer|rp-mark|lasso-wire|forma-shimmer|forma-caret|forma-ember|tm-sep-breathe)/i;
const GEOMETRY_TRANSITION_PROPS = new Set([
  "transform", "translate", "scale", "width", "height", "left", "top", "right", "bottom",
  "inset", "opacity", "visibility", "max-width", "max-height", "grid-template-rows", "grid-template-columns",
]);
const MAX_REGIONS = 256;
const ACTIVE_REFRESH_MS = 240;
const IDLE_REFRESH_MS = 900;
const MAX_STABLE_IDLE_TICKS = 2;
const ACTIVITY_WINDOW_MS = 1800;
const THROTTLE_MS = 120;
const STYLE_TTL_MS = 300;
const STUCK_DRAG_MS = 10_000;

type VisibilityElement = HTMLElement & { checkVisibility?: (options?: { checkVisibilityCSS?: boolean }) => boolean };
interface StyleMemo { readonly epoch: number; readonly at: number; readonly inlineSig: string; readonly visible: boolean; readonly pointerEvents: string; }

const styleMemo = new WeakMap<HTMLElement, StyleMemo>();
let styleEpoch = 0;

function inlineStyleSig(el: HTMLElement): string {
  let sig = "";
  let cur: HTMLElement | null = el;
  for (let i = 0; i < 4 && cur; i += 1) {
    const s = cur.style;
    if (s.visibility || s.pointerEvents || s.display) sig += `${i}:${s.visibility}:${s.pointerEvents}:${s.display};`;
    cur = cur.parentElement;
  }
  return sig;
}

/** Visibility + pointer-events, invalidated immediately on inline style or DOM state mutations. */
function styleState(el: HTMLElement, now: number): StyleMemo {
  const inlineSig = inlineStyleSig(el);
  const memo = styleMemo.get(el);
  if (memo && memo.epoch === styleEpoch && memo.inlineSig === inlineSig && now - memo.at < STYLE_TTL_MS) return memo;
  const check = (el as VisibilityElement).checkVisibility;
  let visible: boolean;
  let pointerEvents: string;
  if (typeof check === "function") {
    visible = check.call(el, { checkVisibilityCSS: true });
    pointerEvents = visible ? window.getComputedStyle(el).pointerEvents : "none";
  } else {
    const style = window.getComputedStyle(el);
    visible = style.display !== "none" && style.visibility !== "hidden";
    pointerEvents = style.pointerEvents;
  }
  const entry: StyleMemo = { epoch: styleEpoch, at: now, inlineSig, visible, pointerEvents };
  styleMemo.set(el, entry);
  return entry;
}

function isHitRelevantTarget(target: EventTarget | null): Element | null {
  if (typeof Element === "undefined" || !(target instanceof Element)) return null;
  if (target.closest(AMBIENT_ANIM_TARGET_SELECTOR)) return null;
  if (target.matches(NATIVE_HIT_SELECTOR) || target.closest(NATIVE_HIT_SELECTOR)) return target;
  if (target.closest(COMPANION_LAYER_SELECTOR)) return target;
  return null;
}

function priorityOf(el: HTMLElement): number {
  return el.matches(PRIORITY_SELECTOR) ? 0 : 1;
}

interface RawBox { readonly el: HTMLElement; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; }

function measure(traitMemos: WeakMap<HTMLElement, TraitHitMemo>): NativeHitRect[] {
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
    let rect: NativeHitRect = [left, top, right, bottom];
    if (el.matches(TRAIT_HIT_SELECTOR)) {
      const nextMemo = stabilizeTraitRect(rect, viewW, viewH, traitMemos.get(el) ?? null);
      traitMemos.set(el, nextMemo);
      rect = nextMemo.padded;
    }
    candidates.push({ rect, priority: priorityOf(el) });
  }
  candidates.sort((a, b) => a.priority - b.priority || hitRectArea(b.rect) - hitRectArea(a.rect));
  const out: NativeHitRect[] = [];
  for (const { rect } of candidates) {
    if (out.some((r) => rect[0] >= r[0] && rect[1] >= r[1] && rect[2] <= r[2] && rect[3] <= r[3])) continue;
    out.push(rect);
    if (out.length >= MAX_REGIONS) break;
  }
  return out;
}

export function useNativeHitRegions(active: boolean): void {
  useEffect(() => {
    let last: NativeHitRect[] = [];
    const traitMemos = new WeakMap<HTMLElement, TraitHitMemo>();
    let frame = 0;
    let timer = 0;
    let pollTimer = 0;
    let lastAt = -Infinity;
    let lastActivityAt = performance.now();
    let stableIdleTicks = 0;
    let dragSkipAt = 0;
    let disposed = false;
    let lassoTracker: LassoArmedHitTracker | null = null;

    const markActivity = () => { stableIdleTicks = 0; lastActivityAt = performance.now(); };
    const schedulePoll = () => {
      if (disposed || document.hidden) return;
      if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = 0; }
      const isIdle = performance.now() - lastActivityAt >= ACTIVITY_WINDOW_MS;
      if (isIdle && stableIdleTicks >= MAX_STABLE_IDLE_TICKS) return;
      const delay = isIdle ? IDLE_REFRESH_MS : ACTIVE_REFRESH_MS;
      pollTimer = window.setTimeout(() => { pollTimer = 0; schedule(false); schedulePoll(); }, delay);
    };
    const publish = () => {
      frame = 0; timer = 0;
      if (disposed) return;
      const now = performance.now();
      const lassoArmed = lassoTracker?.isArmed() === true;
      if (active && !lassoArmed && document.querySelector("[data-dragging-companion]") !== null) {
        if (!dragSkipAt) dragSkipAt = now;
        if (now - dragSkipAt < STUCK_DRAG_MS) return;
      } else dragSkipAt = 0;
      lastAt = now;
      const viewport: HitViewport = { width: window.innerWidth, height: window.innerHeight };
      const next = !active
        ? []
        : lassoArmed && viewport.width >= 2 && viewport.height >= 2
          ? collectNativeHitRectsWithLasso(true, viewport, [])
          : collectNativeHitRectsWithLasso(lassoArmed, viewport, measure(traitMemos));
      if (sameHitRegions(next, last)) {
        if (now - lastActivityAt >= ACTIVITY_WINDOW_MS) {
          stableIdleTicks += 1;
          if (stableIdleTicks >= MAX_STABLE_IDLE_TICKS && pollTimer) { window.clearTimeout(pollTimer); pollTimer = 0; }
        }
        return;
      }
      stableIdleTicks = 0; lastActivityAt = lastAt; last = next;
      void setHitRegions(next);
    };
    const publishNow = () => {
      if (frame) { window.cancelAnimationFrame(frame); frame = 0; }
      if (timer) { window.clearTimeout(timer); timer = 0; }
      publish();
    };
    const schedule = (immediate: boolean) => {
      if (disposed || document.hidden) return;
      const wait = immediate ? 0 : THROTTLE_MS - (performance.now() - lastAt);
      if (wait <= 0) {
        if (timer) { window.clearTimeout(timer); timer = 0; }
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
    const wake = () => { markActivity(); schedule(false); schedulePoll(); };
    const wakeNow = () => { markActivity(); schedule(true); schedulePoll(); };
    const onPointerDown = () => { dragSkipAt = 0; wake(); };
    const onKeyDown = (event: KeyboardEvent) => { markActivity(); schedulePoll(); if (event.key === "Enter") schedule(false); };
    const onTransitionRun = (event: Event) => {
      if (!GEOMETRY_TRANSITION_PROPS.has((event as TransitionEvent).propertyName)) return;
      if (isHitRelevantTarget(event.target)?.closest(COMPANION_LAYER_SELECTOR)) wake();
    };
    const onTransitionEnd = (event: Event) => {
      if (!GEOMETRY_TRANSITION_PROPS.has((event as TransitionEvent).propertyName)) return;
      const el = isHitRelevantTarget(event.target);
      if (el) { if (el.closest(COMPANION_LAYER_SELECTOR)) wakeNow(); else wake(); }
    };
    const onAnimationEnd = (event: Event) => {
      const name = (event as AnimationEvent).animationName;
      if ((name && AMBIENT_ANIMATION_RE.test(name)) || !isHitRelevantTarget(event.target)) return;
      wake();
    };
    const onVisibility = () => {
      if (document.hidden) { if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = 0; } return; }
      wakeNow();
    };

    if (!active) {
      publish();
      return () => {
        disposed = true;
        if (frame) window.cancelAnimationFrame(frame);
        if (timer) window.clearTimeout(timer);
        if (pollTimer) window.clearTimeout(pollTimer);
        void setHitRegions([]);
      };
    }

    lassoTracker = createLassoArmedHitTracker(window, (armed, reason) => {
      if (disposed) return;
      if (!armed && reason !== "disarmed-change") void setNativeLassoArmed(false);
      dragSkipAt = 0;
      markActivity();
      publishNow();
      schedulePoll();
    });
    publish();

    const observer = new MutationObserver((records) => {
      if (records.some((record) => record.type === "attributes")) styleEpoch += 1;
      wake();
    });
    observer.observe(document.body, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: [
        "hidden", "inert", "data-closing", "data-open", "data-minimized",
        "data-maximized", "data-leaving", "data-hidden", "data-ready",
      ],
    });
    const rootObserver = new MutationObserver(() => { styleEpoch += 1; wakeNow(); });
    rootObserver.observe(document.documentElement, {
      attributes: true, attributeFilter: ["data-link-active", "data-link-phase"],
    });
    schedulePoll();
    const capturePassive: AddEventListenerOptions = { capture: true, passive: true };
    const captureOnly: EventListenerOptions = { capture: true };
    const listeners: ReadonlyArray<readonly [string, EventListener, boolean]> = [
      ["resize", wake, false], ["scroll", wake, true], ["pointerdown", onPointerDown, true], ["pointerup", wakeNow, true],
      ["keydown", onKeyDown as EventListener, true], ["focusin", wake, true], [HIT_REGIONS_DIRTY_EVENT, wakeNow, false],
      ["transitionrun", onTransitionRun, true], ["transitionend", onTransitionEnd, true], ["animationend", onAnimationEnd, true],
    ];
    for (const [type, fn, cap] of listeners) window.addEventListener(type, fn, cap ? capturePassive : undefined);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      const wasLassoArmed = lassoTracker?.isArmed() === true;
      lassoTracker?.dispose(); lassoTracker = null;
      if (wasLassoArmed) void setNativeLassoArmed(false);
      observer.disconnect(); rootObserver.disconnect();
      if (pollTimer) window.clearTimeout(pollTimer);
      for (const [type, fn, cap] of listeners) window.removeEventListener(type, fn, cap ? captureOnly : undefined);
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
      void setHitRegions([]);
    };
  }, [active]);
}

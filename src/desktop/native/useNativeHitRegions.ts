/**
 * Publishes the native overlay's interactive rectangles to the Rust shell (click-through outside).
 * Batches layout reads before style checks, tracks inline visibility/pointerEvents/display
 * signatures so style toggles never stall behind TTL, and throttles mutation bursts.
 */
import { useEffect } from "react";
import type { NativeHitRect } from "./tauriBridge";
import { setHitRegions } from "./tauriBridge";

export const HIT_REGIONS_DIRTY_EVENT = "forma:hit-regions-dirty";

export const NATIVE_HIT_SELECTOR = [
  "[data-native-hit]", ".ns-root", ".ns-pop", ".wd-win", ".ft-win",
  "[data-testid='desktop-companion-orb'] .trait-hit", ".av-size", ".wd-desktop-chat-slot",
  ".wd-sp-surface", ".rich-draw-card", ".outil-frame", ".outil-vignette", ".outil-status-card",
  ".outil-status-wrap", ".nb-board-box", ".nb-torn-sheet", ".outil-ctx-menu",
  ".outil-action-bar", ".outil-dp", ".ep-add-pop", ".rp-card", ".rp-dock", ".rp-pin",
  ".forma-toast", ".sf-modal-backdrop", ".sf-modal-panel", ".fs-popup",
  ".fc-attach-menu-list", ".fcb-surface", ".wd-menu",
].join(", ");

export const PRIORITY_SELECTOR = [
  ".ns-pop", "[data-native-hit]", "[data-testid='desktop-companion-orb'] .trait-hit",
  ".av-size", ".wd-desktop-chat-slot", ".wd-sp-surface", ".rp-dock", ".rp-card", ".rp-pin",
  ".sf-modal-panel", ".forma-toast", ".fs-popup", ".fc-attach-menu-list",
  ".outil-ctx-menu", ".outil-action-bar", ".outil-dp", ".ep-add-pop", ".wd-menu",
].join(", ");

const BLOCKED_ANCESTOR = "[inert], [data-closing='true']";
const TRAIT_HIT_SELECTOR = ".trait-hit";
const TRAIT_HIT_PAD = 8;
const TRAIT_SIZE_HYSTERESIS = 14;
const MAX_REGIONS = 256;
const ACTIVE_REFRESH_MS = 240;
const IDLE_REFRESH_MS = 900;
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

function priorityOf(el: HTMLElement): number {
  return el.matches(PRIORITY_SELECTOR) ? 0 : 1;
}

function area(rect: NativeHitRect): number {
  return (rect[2] - rect[0]) * (rect[3] - rect[1]);
}

interface RawBox { readonly el: HTMLElement; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; }
interface TraitHitMemo { readonly raw: NativeHitRect; readonly padded: NativeHitRect; }

function stabilizeTraitRect(raw: NativeHitRect, viewW: number, viewH: number, prev: TraitHitMemo | null): TraitHitMemo {
  if (prev) {
    const inside = raw[0] >= prev.padded[0] && raw[1] >= prev.padded[1] && raw[2] <= prev.padded[2] && raw[3] <= prev.padded[3];
    const dw = Math.abs((raw[2] - raw[0]) - (prev.raw[2] - prev.raw[0]));
    const dh = Math.abs((raw[3] - raw[1]) - (prev.raw[3] - prev.raw[1]));
    const boundsOk = prev.padded[2] <= viewW && prev.padded[3] <= viewH;
    if (inside && boundsOk && dw <= TRAIT_SIZE_HYSTERESIS && dh <= TRAIT_SIZE_HYSTERESIS) return prev;
  }
  const padded: NativeHitRect = [
    Math.max(0, raw[0] - TRAIT_HIT_PAD),
    Math.max(0, raw[1] - TRAIT_HIT_PAD),
    Math.min(viewW, raw[2] + TRAIT_HIT_PAD),
    Math.min(viewH, raw[3] + TRAIT_HIT_PAD),
  ];
  return { raw, padded };
}

function measure(traitRef: { current: TraitHitMemo | null }): NativeHitRect[] {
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
  let nextTrait: TraitHitMemo | null = null;
  const candidates: { rect: NativeHitRect; priority: number }[] = [];
  for (const { el, left, top, right, bottom } of boxes) {
    const state = styleState(el, now);
    if (!state.visible || state.pointerEvents === "none") continue;
    let rect: NativeHitRect = [left, top, right, bottom];
    if (el.matches(TRAIT_HIT_SELECTOR)) {
      nextTrait = stabilizeTraitRect(rect, viewW, viewH, traitRef.current);
      rect = nextTrait.padded;
    }
    candidates.push({ rect, priority: priorityOf(el) });
  }
  traitRef.current = nextTrait;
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
    const traitRef: { current: TraitHitMemo | null } = { current: null };
    let frame = 0;
    let timer = 0;
    let pollTimer = 0;
    let lastAt = -Infinity;
    let lastActivityAt = performance.now();
    let dragSkipAt = 0;
    let disposed = false;

    const markActivity = () => { lastActivityAt = performance.now(); };
    const schedulePoll = () => {
      if (disposed || document.hidden) return;
      if (pollTimer) window.clearTimeout(pollTimer);
      const delay = performance.now() - lastActivityAt < ACTIVITY_WINDOW_MS ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS;
      pollTimer = window.setTimeout(() => { pollTimer = 0; schedule(false); schedulePoll(); }, delay);
    };
    const publish = () => {
      frame = 0; timer = 0;
      if (disposed) return;
      const now = performance.now();
      if (active && document.querySelector("[data-dragging-companion]") !== null) {
        if (!dragSkipAt) dragSkipAt = now;
        if (now - dragSkipAt < STUCK_DRAG_MS) return;
      } else dragSkipAt = 0;
      lastAt = now;
      const next = active ? measure(traitRef) : [];
      if (sameRegions(next, last)) return;
      lastActivityAt = lastAt; last = next;
      void setHitRegions(next);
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
    const onKeyDown = (event: KeyboardEvent) => {
      markActivity();
      schedulePoll();
      if (event.key === "Enter") schedule(false);
    };
    const onVisibility = () => {
      if (document.hidden) { if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = 0; } return; }
      wakeNow();
    };

    publish();
    if (!active) {
      return () => {
        disposed = true;
        if (frame) window.cancelAnimationFrame(frame);
        if (timer) window.clearTimeout(timer);
        if (pollTimer) window.clearTimeout(pollTimer);
        void setHitRegions([]);
      };
    }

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
    window.addEventListener("resize", wake);
    window.addEventListener("scroll", wake, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", wakeNow, true);
    window.addEventListener("keydown", onKeyDown, { capture: true, passive: true });
    window.addEventListener("focusin", wake, { capture: true, passive: true });
    window.addEventListener(HIT_REGIONS_DIRTY_EVENT, wakeNow);
    window.addEventListener("transitionend", wake, true);
    window.addEventListener("animationend", wake, true);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      observer.disconnect();
      rootObserver.disconnect();
      if (pollTimer) window.clearTimeout(pollTimer);
      window.removeEventListener("resize", wake);
      window.removeEventListener("scroll", wake, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", wakeNow, true);
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("focusin", wake, { capture: true });
      window.removeEventListener(HIT_REGIONS_DIRTY_EVENT, wakeNow);
      window.removeEventListener("transitionend", wake, true);
      window.removeEventListener("animationend", wake, true);
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
      void setHitRegions([]);
    };
  }, [active]);
}

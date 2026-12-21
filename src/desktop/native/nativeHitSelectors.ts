/**
 * Native overlay hit-region selectors and pure Lasso full-screen capture helpers.
 * Keeps `useNativeHitRegions.ts` lean and makes atomic armed/disarmed transitions
 * deterministically testable in Node Vitest.
 */
import { LASSO_EVENT_ARMED_CHANGE, LASSO_EVENT_DISARM } from "../lasso/lassoEvents";
import type { NativeHitRect } from "./tauriBridge";

export const LASSO_HIT_SELECTORS = [
  ".lasso-bar",
  ".lasso-surface",
  ".lasso-rail-chip",
] as const;

const TRAIT_HIT_PAD = 8;
const TRAIT_SIZE_HYSTERESIS = 14;

export interface TraitHitMemo {
  readonly raw: NativeHitRect;
  readonly padded: NativeHitRect;
}

export function hitRectArea(rect: NativeHitRect): number {
  return (rect[2] - rect[0]) * (rect[3] - rect[1]);
}

export function sameHitRegions(a: readonly NativeHitRect[], b: readonly NativeHitRect[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!, y = b[i]!;
    if (x[0] !== y[0] || x[1] !== y[1] || x[2] !== y[2] || x[3] !== y[3]) return false;
  }
  return true;
}

export function stabilizeTraitRect(
  raw: NativeHitRect,
  viewW: number,
  viewH: number,
  prev: TraitHitMemo | null,
): TraitHitMemo {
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

export const NATIVE_HIT_SELECTOR = [
  "[data-native-hit]", ".ns-root", ".ns-pop", ".wd-win", ".ft-win",
  "[data-testid='desktop-companion-orb'] .trait-hit", ".av-size", ".wd-desktop-chat-slot",
  ".wd-sp-surface", ".rich-draw-card", ".outil-frame", ".outil-vignette", ".outil-status-card",
  ".outil-status-wrap", ".nb-board-box", ".nb-torn-sheet", ".outil-ctx-menu",
  ".outil-action-bar", ".outil-dp", ".ep-add-pop", ".mn-pop", ".rp-card", ".rp-dock", ".rp-pin",
  ".forma-toast", ".sf-modal-backdrop", ".sf-modal-panel", ".fs-popup",
  ".fc-attach-menu-list", ".fcb-surface", ".wd-menu", ".dg-skeleton",
  ...LASSO_HIT_SELECTORS,
].join(", ");

export const PRIORITY_SELECTOR = [
  ".ns-pop", "[data-native-hit]", "[data-testid='desktop-companion-orb'] .trait-hit",
  ".av-size", ".wd-desktop-chat-slot", ".wd-sp-surface", ".rp-dock", ".rp-card", ".rp-pin",
  ".sf-modal-backdrop", ".sf-modal-panel", ".forma-toast", ".fs-popup", ".fc-attach-menu-list",
  ".outil-ctx-menu", ".outil-action-bar", ".outil-dp", ".ep-add-pop", ".mn-pop", ".wd-menu",
  ".dg-skeleton", ...LASSO_HIT_SELECTORS,
].join(", ");

export interface HitViewport {
  readonly width: number;
  readonly height: number;
}

export type LassoHitDisarmReason =
  | "armed-change"
  | "disarmed-change"
  | "disarm-event"
  | "escape"
  | "blur"
  | "forma-hide"
  | "manual";

export interface LassoArmedHitTracker {
  readonly isArmed: () => boolean;
  readonly setArmed: (next: boolean, reason?: LassoHitDisarmReason) => void;
  readonly dispose: () => void;
}

/**
 * Pure hit-rect resolver: returns a single full-viewport rect while Lasso is armed so the
 * transparent overlay captures pointer gestures anywhere, and returns `baseRects` immediately
 * once disarmed to restore OS click-through.
 */
export function collectNativeHitRectsWithLasso(
  armed: boolean,
  viewport: HitViewport,
  baseRects: readonly NativeHitRect[],
): NativeHitRect[] {
  if (!armed) return [...baseRects];
  const width = Number.isFinite(viewport.width) ? Math.ceil(viewport.width) : 0;
  const height = Number.isFinite(viewport.height) ? Math.ceil(viewport.height) : 0;
  if (width < 2 || height < 2) return [...baseRects];
  return [[0, 0, width, height]];
}

/**
 * Subscribes to Lasso armed-state events and atomic safety disarms (`Esc`, `blur`, `forma-hide`,
 * `forma:lasso-disarm`) on any EventTarget (window in browser/Tauri or EventTarget in Node tests).
 */
export function createLassoArmedHitTracker(
  target: EventTarget,
  onChange: (armed: boolean, reason: LassoHitDisarmReason) => void,
): LassoArmedHitTracker {
  let armed = false;
  let disposed = false;

  const apply = (next: boolean, reason: LassoHitDisarmReason): void => {
    if (disposed || armed === next) return;
    armed = next;
    onChange(armed, reason);
  };

  const onArmedChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ readonly armed?: unknown }>).detail;
    if (!detail || typeof detail.armed !== "boolean") return;
    apply(detail.armed, detail.armed ? "armed-change" : "disarmed-change");
  };
  const onDisarm = (): void => apply(false, "disarm-event");
  const onKeyDown = (event: Event): void => {
    const ke = event as { readonly key?: unknown; readonly defaultPrevented?: unknown; readonly isComposing?: unknown };
    if (ke.defaultPrevented === true || ke.isComposing === true) return;
    if (ke.key === "Escape") apply(false, "escape");
  };
  const onBlur = (): void => apply(false, "blur");
  const onHide = (): void => apply(false, "forma-hide");

  target.addEventListener(LASSO_EVENT_ARMED_CHANGE, onArmedChange);
  target.addEventListener(LASSO_EVENT_DISARM, onDisarm);
  target.addEventListener("keydown", onKeyDown, true);
  target.addEventListener("blur", onBlur);
  target.addEventListener("forma-hide", onHide);

  return {
    isArmed: () => armed,
    setArmed: (next, reason = "manual") => apply(next, reason),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      armed = false;
      target.removeEventListener(LASSO_EVENT_ARMED_CHANGE, onArmedChange);
      target.removeEventListener(LASSO_EVENT_DISARM, onDisarm);
      target.removeEventListener("keydown", onKeyDown, true);
      target.removeEventListener("blur", onBlur);
      target.removeEventListener("forma-hide", onHide);
    },
  };
}

/* Vitest Node suite for atomic native Lasso hit-region arming, disarming & selector parity. */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { disarmLasso, emitLassoArmedChange, LASSO_EVENT_ARMED_CHANGE } from "../lasso/lassoEvents";
import type { NativeHitRect } from "./tauriBridge";
import {
  collectNativeHitRectsWithLasso,
  createLassoArmedHitTracker,
  HIT_REGIONS_DIRTY_EVENT,
  LASSO_HIT_SELECTORS,
  NATIVE_HIT_SELECTOR,
  PRIORITY_SELECTOR,
  type HitViewport,
  type LassoHitDisarmReason,
} from "./useNativeHitRegions";

const VIEWPORT: HitViewport = { width: 1440, height: 900 };
const BASE_RECTS: readonly NativeHitRect[] = [
  [16, 16, 148, 56],
  [1180, 680, 1340, 840],
];

function makeKeyEvent(key: string): Event {
  return Object.assign(new Event("keydown"), { key });
}

function makeArmedChangeEvent(detail: unknown): Event {
  return new CustomEvent(LASSO_EVENT_ARMED_CHANGE, { detail });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("collectNativeHitRectsWithLasso", () => {
  it("returns full-viewport rect when armed and restores normal rects immediately when disarmed", () => {
    const disarmed = collectNativeHitRectsWithLasso(false, VIEWPORT, BASE_RECTS);
    expect(disarmed).toEqual(BASE_RECTS);
    expect(disarmed).not.toBe(BASE_RECTS);

    expect(collectNativeHitRectsWithLasso(true, VIEWPORT, BASE_RECTS)).toEqual([[0, 0, 1440, 900]]);
    expect(collectNativeHitRectsWithLasso(true, { width: 1280, height: 800 }, [])).toEqual([[0, 0, 1280, 800]]);
    expect(collectNativeHitRectsWithLasso(true, { width: 420.2, height: 844.6 }, BASE_RECTS)).toEqual([[0, 0, 421, 845]]);
  });

  it("falls back safely to base rects when viewport dimensions are degenerate or non-finite", () => {
    expect(collectNativeHitRectsWithLasso(true, { width: 0, height: 900 }, BASE_RECTS)).toEqual(BASE_RECTS);
    expect(collectNativeHitRectsWithLasso(true, { width: 1440, height: 1 }, BASE_RECTS)).toEqual(BASE_RECTS);
    expect(collectNativeHitRectsWithLasso(true, { width: Number.NaN, height: 900 }, BASE_RECTS)).toEqual(BASE_RECTS);
    expect(collectNativeHitRectsWithLasso(true, { width: 1440, height: Number.POSITIVE_INFINITY }, BASE_RECTS)).toEqual(BASE_RECTS);
  });
});

describe("createLassoArmedHitTracker atomic transitions", () => {
  it("arms to full-screen and disarms atomically on armed=false, Esc, blur, forma-hide, and disarm event", () => {
    const target = new EventTarget();
    const transitions: Array<{ armed: boolean; reason: LassoHitDisarmReason; rects: NativeHitRect[] }> = [];
    const tracker = createLassoArmedHitTracker(target, (armed, reason) => {
      transitions.push({
        armed,
        reason,
        rects: collectNativeHitRectsWithLasso(armed, VIEWPORT, BASE_RECTS),
      });
    });

    expect(tracker.isArmed()).toBe(false);

    // 1. Arm -> explicit armed:false
    target.dispatchEvent(makeArmedChangeEvent({ armed: true }));
    expect(tracker.isArmed()).toBe(true);
    target.dispatchEvent(makeArmedChangeEvent({ armed: false }));
    expect(tracker.isArmed()).toBe(false);

    // 2. Arm -> ignore non-Escape, defaultPrevented Escape, and IME-composing Escape -> plain Escape disarms
    target.dispatchEvent(makeArmedChangeEvent({ armed: true }));
    target.dispatchEvent(makeKeyEvent("Enter"));
    const prevented = Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape" });
    prevented.preventDefault();
    target.dispatchEvent(prevented);
    target.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape", isComposing: true }));
    expect(tracker.isArmed()).toBe(true);
    target.dispatchEvent(makeKeyEvent("Escape"));
    expect(tracker.isArmed()).toBe(false);

    // 3. Arm -> blur disarms
    target.dispatchEvent(makeArmedChangeEvent({ armed: true }));
    target.dispatchEvent(new Event("blur"));
    expect(tracker.isArmed()).toBe(false);

    // 4. Arm -> forma-hide disarms
    target.dispatchEvent(makeArmedChangeEvent({ armed: true }));
    target.dispatchEvent(new Event("forma-hide"));
    expect(tracker.isArmed()).toBe(false);

    // 5. Arm via setArmed -> forma:lasso-disarm disarms
    tracker.setArmed(true, "manual");
    expect(tracker.isArmed()).toBe(true);
    target.dispatchEvent(new CustomEvent("forma:lasso-disarm", { detail: { reason: "cancel" } }));
    expect(tracker.isArmed()).toBe(false);

    tracker.dispose();

    expect(transitions).toEqual([
      { armed: true, reason: "armed-change", rects: [[0, 0, 1440, 900]] },
      { armed: false, reason: "disarmed-change", rects: [...BASE_RECTS] },
      { armed: true, reason: "armed-change", rects: [[0, 0, 1440, 900]] },
      { armed: false, reason: "escape", rects: [...BASE_RECTS] },
      { armed: true, reason: "armed-change", rects: [[0, 0, 1440, 900]] },
      { armed: false, reason: "blur", rects: [...BASE_RECTS] },
      { armed: true, reason: "armed-change", rects: [[0, 0, 1440, 900]] },
      { armed: false, reason: "forma-hide", rects: [...BASE_RECTS] },
      { armed: true, reason: "manual", rects: [[0, 0, 1440, 900]] },
      { armed: false, reason: "disarm-event", rects: [...BASE_RECTS] },
    ]);
  });

  it("ignores duplicate or malformed events, integrates with lassoEvents helpers, and cleans up on dispose", () => {
    const bus = new EventTarget();
    vi.stubGlobal("window", bus);
    const changes: Array<[boolean, LassoHitDisarmReason]> = [];
    const tracker = createLassoArmedHitTracker(bus, (armed, reason) => {
      changes.push([armed, reason]);
    });

    bus.dispatchEvent(makeArmedChangeEvent(null));
    bus.dispatchEvent(makeArmedChangeEvent({ armed: "yes" }));
    bus.dispatchEvent(new Event("blur"));
    expect(changes).toEqual([]);

    emitLassoArmedChange(true, { source: "native-dock" });
    emitLassoArmedChange(true, { source: "native-dock" });
    expect(tracker.isArmed()).toBe(true);
    expect(collectNativeHitRectsWithLasso(tracker.isArmed(), VIEWPORT, BASE_RECTS)).toEqual([[0, 0, 1440, 900]]);

    disarmLasso("esc");
    expect(tracker.isArmed()).toBe(false);
    expect(collectNativeHitRectsWithLasso(tracker.isArmed(), VIEWPORT, BASE_RECTS)).toEqual(BASE_RECTS);

    emitLassoArmedChange(true, { cross: true });
    tracker.dispose();
    expect(tracker.isArmed()).toBe(false);
    emitLassoArmedChange(true);
    bus.dispatchEvent(makeKeyEvent("Escape"));

    expect(changes).toEqual([
      [true, "armed-change"],
      [false, "disarm-event"],
      [true, "armed-change"],
    ]);
  });
});

describe("Lasso hit selectors & nativeShell non-regression", () => {
  it("covers .lasso-bar, .lasso-surface, and .lasso-rail-chip in both hit and priority selectors", () => {
    expect(LASSO_HIT_SELECTORS).toEqual([".lasso-bar", ".lasso-surface", ".lasso-rail-chip"]);
    for (const sel of LASSO_HIT_SELECTORS) {
      expect(NATIVE_HIT_SELECTOR).toContain(sel);
      expect(PRIORITY_SELECTOR).toContain(sel);
    }
    for (const legacy of [
      "[data-native-hit]", ".ns-root", ".ns-pop", ".av-size", ".sf-modal-backdrop", ".sf-modal-panel",
      ".nb-torn-sheet", ".trait-hit", ".wd-win", ".fs-popup", ".fc-attach-menu-list", ".outil-vignette",
      ".rp-dock", ".rp-card", ".rp-pin", ".dg-skeleton",
    ]) {
      expect(NATIVE_HIT_SELECTOR).toContain(legacy);
    }
    expect(NATIVE_HIT_SELECTOR).not.toContain(".lk-card");
    for (const prio of [".rp-dock", ".rp-card", ".rp-pin", ".wd-sp-surface", ".dg-skeleton"]) {
      expect(PRIORITY_SELECTOR).toContain(prio);
    }
    const focusSrc = readFileSync(new URL("./nativeOverlayFocus.ts", import.meta.url), "utf8");
    for (const sel of [".oui-sheet", ".rich-draw-card", ".outil-status-card", ".outil-status-wrap", ".nb-torn-sheet", ".mn-pop", ".av-size", ".dg-skeleton"]) {
      expect(focusSrc).toContain(sel);
    }
  });

  it("preserves nativeShell.test.tsx source invariants and wires safety disarm into useNativeHitRegions.ts", () => {
    const src = readFileSync(new URL("./useNativeHitRegions.ts", import.meta.url), "utf8");
    for (const token of [
      "closest(BLOCKED_ANCESTOR)", '"[inert], [data-closing=\'true\']"', "checkVisibility",
      "requestAnimationFrame", "MAX_REGIONS = 256", "THROTTLE_MS = 120", "inlineStyleSig", "STUCK_DRAG_MS",
      HIT_REGIONS_DIRTY_EVENT, "createLassoArmedHitTracker", "collectNativeHitRectsWithLasso",
      "setNativeLassoArmed(false)",
    ]) {
      expect(src).toContain(token);
    }
  });
});

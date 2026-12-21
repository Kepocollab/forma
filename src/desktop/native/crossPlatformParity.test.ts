import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { isNativeOverlay, isTauriHost } from "./shellEnv";
import { TRAIT_MASK_RADIUS } from "./stagePrewarm";
import { overlayHomeOrigin } from "./nativeOverlayEnv";
import { isLassoShortcut } from "../lasso/lassoEvents";
import { computeCompanionSlotPos } from "../desktopLayout";
import { computeResizePreviewTransform } from "../lasso/useLassoSurfaceResize";
import { patchRealWindowRect, realWindowTargets, setRealWindows } from "../link/windowTargets";

const readRepo = (rel: string): string => readFileSync(new URL(`../../../${rel}`, import.meta.url), "utf8");

describe("cross-platform macOS & Windows parity contracts", () => {
  afterEach(() => {
    setRealWindows([]);
    if (typeof document !== "undefined") delete document.documentElement.dataset.shell;
  });

  it("separates isTauriHost() from isNativeOverlay() cleanly", () => {
    const g = globalThis as Record<string, unknown>;
    const prevDoc = g.document;
    const prevWin = g.window;
    const prevLoc = g.location;
    try {
      const ds: Record<string, string> = {};
      g.document = { documentElement: { dataset: ds } };
      g.window = { __TAURI_INTERNALS__: {} };
      g.location = { protocol: "https:", search: "" };
      expect(isTauriHost()).toBe(true);
      expect(isNativeOverlay()).toBe(false);

      ds.shell = "native";
      expect(isNativeOverlay()).toBe(true);

      g.window = {};
      g.location = { protocol: "http:", search: "?shell=native" };
      expect(isTauriHost()).toBe(true);
    } finally {
      g.document = prevDoc;
      g.window = prevWin;
      g.location = prevLoc;
    }
  });

  it("enforces TRAIT_MASK_RADIUS >= 116px for 1.45x zoom and margin-safe overlayHomeOrigin", () => {
    expect(TRAIT_MASK_RADIUS).toBeGreaterThanOrEqual(116);
    const origin = overlayHomeOrigin();
    expect(origin.x).toBeGreaterThan(0);
    expect(origin.y).toBeGreaterThan(0);
    expect(origin.x).toBeLessThan(1280);
    expect(origin.y).toBeLessThan(800);
  });

  it("matches Cmd+Shift+L on macOS and Ctrl+Shift+L on Windows/Linux only", () => {
    const mk = (init: Partial<KeyboardEvent>): KeyboardEvent => ({
      altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, key: "l", code: "KeyL",
      ...init,
    } as KeyboardEvent);

    expect(isLassoShortcut(mk({ metaKey: true, shiftKey: true }), "MacIntel")).toBe(true);
    expect(isLassoShortcut(mk({ ctrlKey: true, shiftKey: true }), "MacIntel")).toBe(false);
    expect(isLassoShortcut(mk({ ctrlKey: true, shiftKey: true }), "Win32")).toBe(true);
    expect(isLassoShortcut(mk({ metaKey: true, shiftKey: true }), "Win32")).toBe(false);
    expect(isLassoShortcut(mk({ ctrlKey: true, shiftKey: true }), "Linux x86_64")).toBe(true);
    expect(isLassoShortcut(mk({ altKey: true, key: " ", code: "Space" }), "MacIntel")).toBe(false);
  });

  it("keeps unlinked chat slot inside viewport at 1.45x zoom (bubbleScale=1.18) and respects native shell", () => {
    const g = globalThis as Record<string, unknown>;
    const prevDoc = g.document;
    try {
      g.document = { documentElement: { dataset: { shell: "native" } }, querySelectorAll: () => [] };
      const sc = 1.18;
      const vp = { w: 1280, h: 800 };
      for (const anchor of [
        { x: 48, y: 120 }, { x: 1232, y: 120 }, { x: 640, y: 720 }, { x: 640, y: 40 },
      ]) {
        const slot = computeCompanionSlotPos(anchor, vp, 420, 56, 46, false, null, 41, sc);
        const halfVis = (slot.width * sc) / 2;
        expect(slot.x - halfVis).toBeGreaterThanOrEqual(11.5);
        expect(slot.x + halfVis).toBeLessThanOrEqual(vp.w - 11.5);
        const top = slot.above ? slot.y - 56 * sc : slot.y;
        const bottom = top + 56 * sc;
        expect(top).toBeGreaterThanOrEqual(11.5);
        expect(bottom).toBeLessThanOrEqual(vp.h - 11.5);
      }
    } finally {
      g.document = prevDoc;
    }
  });

  it("stores rawRect, updates patchRealWindowRect, and keeps strictly descending z-order past 15 windows", () => {
    setRealWindows(Array.from({ length: 16 }, (_, i) => ({
      id: `real-${100 + i}`,
      app: i === 0 ? "Chrome" : `App${i}`,
      title: `Window ${i}`,
      pid: 10 + i,
      windowId: 100 + i,
      x: 20 + i,
      y: 0,
      w: 800,
      h: 600,
      rawX: 20 + i,
      rawY: -12,
      rawW: 800,
      rawH: 612,
      onScreen: true,
    })));
    const targets = realWindowTargets();
    expect(targets).toHaveLength(16);
    expect(targets[0]?.rawRect).toEqual({ x: 20, y: -12, w: 800, h: 612 });
    for (let i = 1; i < targets.length; i += 1) {
      expect(targets[i - 1]!.z).toBeGreaterThan(targets[i]!.z);
    }
    expect(patchRealWindowRect(100, { x: 40, y: 0, w: 800, h: 600 }, { x: 40, y: -18, w: 800, h: 618 })).toBe(true);
    expect(realWindowTargets()[0]?.rawRect).toEqual({ x: 40, y: -18, w: 800, h: 618 });
  });

  it("enforces Tauri v2 Lasso ACL, Windows capture safety, zero cross-SVG filters, and static lasso wires", () => {
    const buildRs = readRepo("src-tauri/build.rs");
    const caps = readRepo("src-tauri/capabilities/default.json");
    const winLasso = readRepo("src-tauri/src/lasso_capture_win.rs");
    const winList = readRepo("src-tauri/src/windows_win32.rs");
    const winMon = readRepo("src-tauri/src/windows_monitor.rs");
    const figure = readRepo("src/components/companion/trait/TraitFigure.tsx");
    const lassoCss = readRepo("src/styles/lasso.css");
    const resizeHook = readRepo("src/desktop/lasso/useLassoSurfaceResize.ts");

    expect(buildRs).toContain('"set_lasso_armed"');
    expect(buildRs).toContain('"capture_lasso_region"');
    expect(caps).toContain('"allow-set-lasso-armed"');
    expect(caps).toContain('"allow-capture-lasso-region"');

    expect(winLasso).toContain("GDIP_LOCK");
    expect(winLasso).toContain("DwmFlush");
    expect(winLasso).toContain("AffinityGuard");
    expect(winLasso).toContain("visible_overlap_area");
    expect(winLasso).toContain("select_primary_window_idx");
    expect(winLasso).toContain("if !ptr.is_null() {");
    expect(winLasso).toContain("cancel.load(Ordering::Acquire)");
    expect(winList).toContain("raw_x");
    expect(winList).toContain("SetWindowPos");
    expect(winMon).toContain("sync_work_area_if_changed");
    expect(winMon).toContain("set_window_bounds_atomic");

    expect(figure).not.toContain('url(#fShared)');
    expect(lassoCss).not.toContain("lasso-wire-flow");

    // Lasso corner resize must preview via GPU transform only (zero per-frame width/maxHeight reflow) & cancel cleanly.
    expect(computeResizePreviewTransform(100, 80, 400, 300, { x: 90, y: 80 }, { w: 500, h: 360 }))
      .toBe("translate3d(-10px, 0px, 0) scale(1.2500, 1.2000)");
    expect(resizeHook).not.toContain("stackEl.style.width");
    expect(resizeHook).not.toContain("cardEl.style.maxHeight");
    expect(resizeHook).toContain('target.addEventListener("pointercancel", onCancel)');
    expect(resizeHook).toContain('window.addEventListener("blur", onCancel)');
  });
});

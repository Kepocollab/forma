import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DAYS,
  DAYS_SHORT,
  OutilContextMenu,
  OutilFrame,
  addSharedTimer,
  appendSharedShoppingItems,
  applyOutilSelection,
  buildOutilMenuItems,
  buildStroke,
  clearLastToolState,
  computeOutilBudgetBox,
  computePenLead,
  computeSafeTraitPerch,
  createFrameResizeScheduler,
  dayIdx,
  dur,
  eur,
  expandOutil,
  formatLiters,
  getDrawScenario,
  getDrawStats,
  getOutilBudgetSnapshot,
  getSharedShoppingItems,
  getSharedTimers,
  hm,
  isoWeek,
  linePts,
  loadLastToolState,
  mmss,
  now,
  nowMin,
  parseNum,
  registerOutil,
  resetOutilBudgetForTests,
  rrPts,
  sampleStrokeAt,
  saveLastToolState,
  setDrawScenario,
  setOutilClock,
  subscribeSharedShopping,
  subscribeSharedTimers,
} from "./index";

describe("outilKit FR formatting & clock", () => {
  beforeEach(() => {
    setOutilClock(null);
  });

  it("formats liters without trailing zeros (fixes Error #6)", () => {
    expect(formatLiters(1500)).toBe("1,5 L");
    expect(formatLiters(1250)).toBe("1,25 L");
    expect(formatLiters(2000)).toBe("2 L");
    expect(formatLiters(0)).toBe("0 L");
    expect(formatLiters(250)).toBe("0,25 L");
    expect(formatLiters(10000)).toBe("10 L");
  });

  it("formats numbers, currencies, times, and durations in French", () => {
    expect(eur(12.5)).toBe("12,50\u202f€");
    expect(eur(-8)).toBe("−8\u202f€");
    expect(hm(16 * 60 + 40)).toBe("16:40");
    expect(mmss(65)).toBe("01:05");
    expect(dur(95)).toBe("1 h 35");
    expect(dur(45)).toBe("45 min");
    expect(parseNum("12,50")).toBe(12.5);
    expect(DAYS).toHaveLength(7);
    expect(DAYS_SHORT[1]).toBe("Mar.");
  });

  it("supports real-time clock by default and setOutilClock override for QA", () => {
    const tuesday = new Date(2026, 11, 15, 16, 40, 0, 0);
    setOutilClock(tuesday, true);
    expect(now().getHours()).toBe(16);
    expect(now().getMinutes()).toBe(40);
    expect(nowMin()).toBeCloseTo(1000, 1);
    expect(dayIdx()).toBe(1);
    expect(isoWeek()).toBe(51);
    setOutilClock(null);
    expect(Math.abs(now().getTime() - Date.now())).toBeLessThan(100);
  });
});

describe("traitDrawPaths geometry & pen lead", () => {
  it("computes pen lead as speed / 24 (fixes Error #3)", () => {
    expect(computePenLead(1)).toBeCloseTo(1 / 24, 6);
    expect(computePenLead(3)).toBeCloseTo(3 / 24, 6);
    expect(computePenLead(0)).toBe(0);
  });

  it("samples lines and rounded rects cleanly with monotonic arc lengths", () => {
    const line = buildStroke(linePts(0, 0, 100, 0), "struct");
    expect(line.len).toBeCloseTo(100, 1);
    expect(sampleStrokeAt(line, 0)).toEqual([0, 0]);
    expect(sampleStrokeAt(line, 0.5)[0]).toBeCloseTo(50, 1);
    expect(sampleStrokeAt(line, 1)[0]).toBeCloseTo(100, 1);

    const rect = buildStroke(rrPts(0, 0, 120, 80, 10), "contour");
    expect(rect.len).toBeGreaterThan(350);
    expect(rect.d.startsWith("M")).toBe(true);
  });
});

describe("outilSelection multi-select state", () => {
  const order = ["a", "b", "c", "d", "e"] as const;

  it("handles single click, Cmd/Ctrl toggle, and Shift range selection", () => {
    let state = { selectedIds: [] as readonly string[], anchorId: null as string | null };
    state = applyOutilSelection(state, "b", order);
    expect(state.selectedIds).toEqual(["b"]);

    state = applyOutilSelection(state, "d", order, { shiftKey: true });
    expect(state.selectedIds).toEqual(["b", "c", "d"]);

    state = applyOutilSelection(state, "a", order, { shiftKey: true });
    expect(state.selectedIds).toEqual(["a", "b"]);

    state = applyOutilSelection(state, "e", order, { metaKey: true });
    expect(state.selectedIds).toEqual(["a", "b", "e"]);

    state = applyOutilSelection(state, "b", order, { ctrlKey: true });
    expect(state.selectedIds).toEqual(["a", "e"]);
  });
});

describe("outilBudgetStore screen budget & cross-tool entities", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
  });

  it("auto-collapses the oldest expanded widget when a 4th opens", () => {
    registerOutil("t1", { title: "Un", ink: "amber" });
    registerOutil("t2", { title: "Deux", ink: "prussian" });
    registerOutil("t3", { title: "Trois", ink: "terra" });
    expect(getOutilBudgetSnapshot().filter((e) => !e.collapsed).map((e) => e.toolId)).toEqual(["t1", "t2", "t3"]);

    registerOutil("t4", { title: "Quatre", ink: "forest" });
    const snap = getOutilBudgetSnapshot();
    expect(snap.find((e) => e.toolId === "t1")?.collapsed).toBe(true);
    expect(snap.filter((e) => !e.collapsed).map((e) => e.toolId)).toEqual(["t2", "t3", "t4"]);

    expandOutil("t1");
    const afterReopen = getOutilBudgetSnapshot();
    expect(afterReopen.find((e) => e.toolId === "t2")?.collapsed).toBe(true);
    expect(afterReopen.find((e) => e.toolId === "t1")?.collapsed).toBe(false);
  });

  it("shares shopping items and timers reactively across tools and remembers tool state", () => {
    const shopSub = vi.fn();
    const unsubShop = subscribeSharedShopping(shopSub);
    appendSharedShoppingItems([
      { label: "Farine", qty: "250 g", source: "weekly-menu" },
      { label: "Lait", qty: "1 L", source: "weekly-menu" },
    ]);
    appendSharedShoppingItems([{ label: "farine", qty: "500 g" }]);
    expect(getSharedShoppingItems().map((i) => i.label)).toEqual(["Farine", "Lait"]);
    expect(shopSub).toHaveBeenCalledTimes(2);
    unsubShop();

    const timerSub = vi.fn();
    const unsubTimer = subscribeSharedTimers(timerSub);
    addSharedTimer({ label: "Repos pâte", seconds: 1800, source: "recipe-card" });
    expect(getSharedTimers()).toHaveLength(1);
    expect(getSharedTimers()[0]?.seconds).toBe(1800);
    expect(timerSub).toHaveBeenCalledTimes(1);
    unsubTimer();

    saveLastToolState("budget-1", { cap: 420, note: "Semaine" });
    expect(loadLastToolState<{ cap: number; note: string }>("budget-1")).toEqual({ cap: 420, note: "Semaine" });
    clearLastToolState("budget-1");
    expect(loadLastToolState("budget-1")).toBeNull();
  });
});

describe("OutilContextMenu & OutilFrame budget", () => {
  it("exposes exactly 4 actions and disables at scale bounds / empty selection / invalid paste", () => {
    const atMin = buildOutilMenuItems({ scale: 0.7, hasSelection: false, canPaste: false });
    expect(atMin.map((a) => a.label)).toEqual(["Agrandir", "Rétrécir", "Copier", "Coller"]);
    expect(atMin.map((a) => a.disabled)).toEqual([false, true, true, true]);

    const atMax = buildOutilMenuItems({ scale: 1.5, hasSelection: true, canPaste: true });
    expect(atMax.map((a) => a.disabled)).toEqual([true, false, false, false]);

    const html = renderToStaticMarkup(
      createElement(OutilContextMenu, {
        open: true,
        x: 20,
        y: 30,
        scale: 0.7,
        hasSelection: false,
        canPaste: false,
        onGrow: vi.fn(),
        onShrink: vi.fn(),
        onCopy: vi.fn(),
        onPaste: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(html).toContain('role="menu"');
    expect(html.match(/role="menuitem"/g)).toHaveLength(4);
    expect(html).not.toContain("<select");
    const saveClose = { scale: 1, hasSelection: false, canPaste: false, canSave: true, canClose: true };
    expect(buildOutilMenuItems(saveClose).map((a) => a.id)).toEqual(["grow", "shrink", "copy", "paste", "save", "close"]);
    const hideTransform = { ...saveClose, hideTransform: true };
    expect(buildOutilMenuItems(hideTransform).map((a) => a.id)).toEqual(["save", "close"]);
  });

  it("caps OutilFrame size within 580x540 at 1440px, collapses 4th to vignette, and tracks scenario", () => {
    resetOutilBudgetForTests();
    expect(computeOutilBudgetBox(1440, 900, 1)).toEqual({ maxWidth: 580, maxHeight: 540 });
    expect(computeOutilBudgetBox(1024, 768, 1)).toEqual({ maxWidth: 491, maxHeight: 540 });
    expect(computeOutilBudgetBox(390, 844, 1).maxWidth).toBeLessThanOrEqual(374);
    expect(computeOutilBudgetBox(320, 568, 1).maxWidth).toBeLessThanOrEqual(304);

    const frameHtml = renderToStaticMarkup(
      createElement(
        OutilFrame,
        { toolId: "hydration", title: "Hydratation", ink: "prussian", activeDraw: false },
        createElement("div", { className: "obj paper" }, "1,5 L"),
      ),
    );
    expect(frameHtml).toContain('data-outil-id="hydration"');
    expect(frameHtml).toContain('data-ink="prussian"');
    expect(frameHtml).toContain('data-scale="1"');
    expect(frameHtml).toContain('data-collapsed="false"');
    expect(frameHtml).toContain('data-draw-state="drawn"');

    registerOutil("hydration", { title: "Hydratation", ink: "prussian" });
    registerOutil("a", { title: "A" });
    registerOutil("b", { title: "B" });
    registerOutil("c", { title: "C" });
    const vignetteHtml = renderToStaticMarkup(
      createElement(OutilFrame, { toolId: "hydration", title: "Hydratation", ink: "prussian", collapsedLabel: "1,5 L / 2 L" }),
    );
    expect(vignetteHtml).toContain('data-collapsed="true"');
    expect(vignetteHtml).toContain("outil-vignette");
    expect(vignetteHtml).toContain("1,5 L / 2 L");

    setDrawScenario("lent");
    expect(getDrawScenario()).toBe("lent");
    expect(getDrawStats().scenario).toBe("lent");
    setDrawScenario("normal");
  });

  it("keeps Trait perch >= 108px clear of top-right actions and enforces pointer-events: none in outils.css (fixes Error #21)", () => {
    const desk = computeSafeTraitPerch({ left: 480, top: 120, right: 960, width: 480 }, { width: 1440, height: 900 }, { left: 882, width: 64 });
    expect(960 - desk.x).toBeGreaterThanOrEqual(108);
    expect(desk.x + 36).toBeLessThanOrEqual(882);

    const mob = computeSafeTraitPerch({ left: 8, top: 60, right: 312, width: 304 }, { width: 320, height: 568 }, { left: 234, width: 68 });
    expect(312 - mob.x).toBeGreaterThanOrEqual(108);
    expect(mob.x + 36).toBeLessThanOrEqual(234);

    const css = readFileSync(path.resolve(process.cwd(), "src/styles/outils.css"), "utf8");
    expect(css).toContain(".trait-draw-actor");
    expect(css).toContain("pointer-events: none !important");
    expect(css).toContain(".trait-stage");
    expect(css).toContain(".trait-box");
  });

  it("defers ResizeObserver measurements via requestAnimationFrame and cancels on unmount (fixes Error #21)", () => {
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    const queue = new Map<number, FrameRequestCallback>();
    let seq = 0;
    const cancelled: number[] = [];
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => { seq += 1; queue.set(seq, cb); return seq; }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = ((id: number) => { cancelled.push(id); queue.delete(id); }) as typeof cancelAnimationFrame;
    try {
      const measure = vi.fn();
      const scheduler = createFrameResizeScheduler(measure);
      scheduler.schedule();
      scheduler.schedule();
      expect(measure).not.toHaveBeenCalled();
      expect(cancelled).toEqual([1]);
      expect(queue.size).toBe(1);
      const cb2 = queue.get(2);
      queue.delete(2);
      cb2?.(16);
      expect(measure).toHaveBeenCalledTimes(1);
      scheduler.schedule();
      scheduler.cancel();
      expect(cancelled).toEqual([1, 3]);
      expect(queue.size).toBe(0);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });
});

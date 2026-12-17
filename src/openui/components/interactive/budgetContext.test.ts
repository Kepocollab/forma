import { describe, expect, it, vi } from "vitest";
import { SLICE_PALETTE, clampPairSplit, createSliceStore } from "./budgetContext";

describe("budgetContext allocation math & store invariants", () => {
  it("clamps pair splits to 0..100 while preserving left + right total", () => {
    expect(clampPairSplit(40, 60, 55)).toEqual({ left: 55, right: 45, lo: 0, hi: 100 });
    expect(clampPairSplit(40, 60, 120)).toEqual({ left: 100, right: 0, lo: 0, hi: 100 });
    expect(clampPairSplit(40, 60, -10)).toEqual({ left: 0, right: 100, lo: 0, hi: 100 });
    expect(clampPairSplit(80, 60, 25)).toEqual({ left: 40, right: 100, lo: 40, hi: 100 });
    expect(clampPairSplit(30, 30, 75)).toEqual({ left: 60, right: 0, lo: 0, hi: 60 });
  });

  it("rebalancePair updates both snapshot and setters while conserving pair sum", () => {
    const store = createSliceStore("test");
    const setA = vi.fn(), setB = vi.fn();
    store.upsert({ id: "a", label: "Core", pct: 60, tone: "signal" });
    store.upsert({ id: "b", label: "Save", pct: 40, tone: "positive" });
    store.registerSetter("a", setA);
    store.registerSetter("b", setB);

    store.rebalancePair("a", "b", 72, 28);
    expect(store.getSnapshot().map((s) => s.pct)).toEqual([72, 28]);
    expect(setA).toHaveBeenCalledWith(72);
    expect(setB).toHaveBeenCalledWith(28);
    expect(store.shouldAnimateBar()).toBe(false);
  });

  it("balance scales uneven percentages to sum to exactly 100 using largest remainder", () => {
    const store = createSliceStore("test");
    const setA = vi.fn(), setB = vi.fn(), setC = vi.fn();
    store.upsert({ id: "a", label: "A", pct: 10, tone: "signal" });
    store.upsert({ id: "b", label: "B", pct: 10, tone: "positive" });
    store.upsert({ id: "c", label: "C", pct: 10, tone: "neutral" });
    store.registerSetter("a", setA);
    store.registerSetter("b", setB);
    store.registerSetter("c", setC);

    store.balance();
    const values = store.getSnapshot().map((s) => s.pct);
    expect(values).toEqual([34, 33, 33]);
    expect(values.reduce((acc, v) => acc + v, 0)).toBe(100);
    expect(store.shouldAnimateBar()).toBe(true);
  });

  it("applyPreset distributes exact 100 sums for equal (2-5 slices) and 50-30-20", () => {
    for (const count of [2, 3, 4, 5]) {
      const store = createSliceStore("test");
      for (let i = 0; i < count; i += 1) {
        store.upsert({ id: `s${i}`, label: `S${i}`, pct: 10, tone: "neutral" });
      }
      store.applyPreset("equal");
      const vals = store.getSnapshot().map((s) => s.pct);
      expect(vals.reduce((a, b) => a + b, 0)).toBe(100);
      if (count === 3) {
        store.applyPreset("50-30-20");
        expect(store.getSnapshot().map((s) => s.pct)).toEqual([50, 30, 20]);
      }
    }
  });

  it("ignores mutations when readOnly is enabled", () => {
    const store = createSliceStore("test");
    const setA = vi.fn();
    store.upsert({ id: "a", label: "A", pct: 40, tone: "signal" });
    store.upsert({ id: "b", label: "B", pct: 40, tone: "positive" });
    store.registerSetter("a", setA);
    store.setReadOnly(true);

    store.balance();
    store.applyPreset("equal");
    store.rebalancePair("a", "b", 50, 30);
    expect(store.getSnapshot().map((s) => s.pct)).toEqual([40, 40]);
    expect(setA).not.toHaveBeenCalled();
  });

  it("uses architectural non-purple slice palette, isolates order listeners, and clears bar animation on upsert", () => {
    expect(SLICE_PALETTE).not.toContain("var(--violet)");
    expect(SLICE_PALETTE).toEqual(["var(--signal)", "var(--positive)", "var(--warning)", "var(--prism-warm)", "var(--fg-muted)"]);

    const store = createSliceStore("order-test");
    const onOrder = vi.fn();
    store.subscribeOrder(onOrder);
    store.upsert({ id: "a", label: "Stocks", pct: 60, tone: "signal" });
    store.upsert({ id: "b", label: "Bonds", pct: 40, tone: "positive" });
    expect(onOrder).toHaveBeenCalledTimes(2);

    store.upsert({ id: "a", label: "Stocks", pct: 70, tone: "signal" });
    expect(onOrder).toHaveBeenCalledTimes(2);

    store.applyPreset("equal");
    expect(store.shouldAnimateBar()).toBe(true);
    store.upsert({ id: "a", label: "Stocks", pct: 50, tone: "signal" }, false);
    expect(store.shouldAnimateBar()).toBe(false);

    store.setHovered("a");
    expect(store.getHoverState("a")).toBe(1);
    expect(store.getHoverState("b")).toBe(2);
    store.setHovered(null);
    expect(store.getHoverState("a")).toBe(0);
  });
});

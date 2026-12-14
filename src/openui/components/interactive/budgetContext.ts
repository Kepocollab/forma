import { createContext, useContext } from "react";
import { clamp, formatNumber } from "../../format";

export type BudgetTone = "neutral" | "positive" | "signal" | "warning";

export interface BudgetSliceEntry {
  id: string;
  label: string;
  pct: number;
  tone: BudgetTone;
}

export interface BudgetState {
  total: number;
  unit: string;
  symbol: string;
  readOnly: boolean;
  domIdFor: (id: string) => string;
  registerSlice: (entry: BudgetSliceEntry, animate?: boolean) => void;
  removeSlice: (id: string) => void;
  hoveredId: string | null;
  setHoveredId: (id: string | null) => void;
  colorForId: (id: string) => string;
}

export interface SliceStore {
  getSnapshot: () => BudgetSliceEntry[];
  getServerSnapshot: () => BudgetSliceEntry[];
  subscribe: (listener: () => void) => () => void;
  subscribeOrder: (listener: () => void) => () => void;
  upsert: (entry: BudgetSliceEntry, animate?: boolean) => void;
  remove: (id: string) => void;
  registerSetter: (id: string, setter: (pct: number) => void) => void;
  removeSetter: (id: string) => void;
  colorForId: (id: string) => string;
  getHovered: () => string | null;
  getHoverState: (id: string) => 0 | 1 | 2;
  setHovered: (id: string | null) => void;
  subscribeHover: (listener: () => void) => () => void;
  shouldAnimateBar: () => boolean;
  setReadOnly: (readOnly: boolean) => void;
  domIdFor: (id: string) => string;
  balance: () => void;
  applyPreset: (kind: "equal" | "50-30-20") => void;
  rebalancePair: (leftId: string, rightId: string, leftPct: number, rightPct: number, animate?: boolean) => void;
}

/**
 * Warm atelier inks, in architectural order: steel, teal, amber, terracotta, slate.
 * Each semantic token resolves to the very same hue as its ink alias, so the sculpted
 * bar and the slices stay warm in both themes:
 * `--signal` ≡ `--ink-steel`, `--positive` ≡ `--ink-teal`, `--warning` ≡ `--ink-amber`,
 * `--prism-warm` ≡ `--ink-coral`. Never violet, never neon, never `--ink-iris`.
 */
export const SLICE_PALETTE = [
  "var(--signal)",
  "var(--positive)",
  "var(--warning)",
  "var(--prism-warm)",
  "var(--fg-muted)",
] as const;

export function sliceColorForIndex(index: number): string {
  return SLICE_PALETTE[((index % SLICE_PALETTE.length) + SLICE_PALETTE.length) % SLICE_PALETTE.length]!;
}

/** Live allocation registry shared by BudgetSplit with its slice rows. */
export const BudgetContext = createContext<BudgetState | null>(null);
export const BudgetControlContext = createContext<SliceStore | null>(null);

export function useBudget(): BudgetState | null {
  return useContext(BudgetContext);
}

/** Symbol-prefixed share when a symbol exists, otherwise amount plus unit. */
export function formatShare(amount: number, symbol: string, unit: string): string {
  const value = formatNumber(amount);
  return symbol ? `${symbol}${value}` : `${value}${unit}`;
}

const EMPTY_SLICES: BudgetSliceEntry[] = [];

function upsertSlice(list: BudgetSliceEntry[], entry: BudgetSliceEntry): BudgetSliceEntry[] {
  const index = list.findIndex((item) => item.id === entry.id);
  const current = list[index];
  if (index < 0) return [...list, entry];
  if (current && current.label === entry.label && current.pct === entry.pct && current.tone === entry.tone) return list;
  const next = list.slice();
  next[index] = entry;
  return next;
}

/** Clamp a pair split `[left, right]` into `0..100` integers while conserving `left + right`. */
export function clampPairSplit(leftPct: number, rightPct: number, candidateLeft: number): { left: number; right: number; lo: number; hi: number } {
  const total = clamp(Math.round(leftPct + rightPct), 0, 200);
  const lo = Math.max(0, total - 100);
  const hi = Math.min(100, total);
  const left = clamp(Math.round(candidateLeft), lo, hi);
  return { left, right: total - left, lo, hi };
}

export function createSliceStore(prefix = "budget-slice"): SliceStore {
  let slices: BudgetSliceEntry[] = EMPTY_SLICES;
  let hoveredId: string | null = null;
  let animateBar = false;
  let readOnly = false;
  const setters = new Map<string, (pct: number) => void>();
  const listeners = new Set<() => void>();
  const orderListeners = new Set<() => void>();
  const hoverListeners = new Set<() => void>();
  const notify = (): void => { listeners.forEach((listener) => listener()); };
  const notifyOrder = (): void => { orderListeners.forEach((listener) => listener()); };
  const notifyHover = (): void => { hoverListeners.forEach((listener) => listener()); };
  const applyValues = (nextValues: readonly number[], animate: boolean): void => {
    animateBar = animate;
    const nextSlices = slices.map((slice, index) => {
      const value = nextValues[index];
      return value !== undefined ? { ...slice, pct: value } : slice;
    });
    slices = nextSlices;
    notify();
    nextSlices.forEach((slice) => { setters.get(slice.id)?.(slice.pct); });
  };

  return {
    getSnapshot: () => slices,
    getServerSnapshot: () => EMPTY_SLICES,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    subscribeOrder: (listener) => { orderListeners.add(listener); return () => { orderListeners.delete(listener); }; },
    upsert: (entry, animate = false) => {
      const hadId = slices.some((item) => item.id === entry.id);
      const next = upsertSlice(slices, entry);
      if (next === slices) {
        if (!animate && animateBar) animateBar = false;
        return;
      }
      animateBar = animate;
      slices = next;
      notify();
      if (!hadId) notifyOrder();
    },
    remove: (id) => {
      if (!slices.some((entry) => entry.id === id)) return;
      animateBar = false;
      slices = slices.filter((entry) => entry.id !== id);
      notify();
      notifyOrder();
    },
    registerSetter: (id, setter) => { setters.set(id, setter); },
    removeSetter: (id) => { setters.delete(id); },
    colorForId: (id) => {
      const idx = slices.findIndex((entry) => entry.id === id);
      return sliceColorForIndex(idx >= 0 ? idx : 0);
    },
    getHovered: () => hoveredId,
    getHoverState: (id) => (hoveredId === id ? 1 : hoveredId !== null ? 2 : 0),
    setHovered: (id) => {
      if (hoveredId === id) return;
      hoveredId = id;
      notifyHover();
    },
    subscribeHover: (listener) => { hoverListeners.add(listener); return () => { hoverListeners.delete(listener); }; },
    shouldAnimateBar: () => animateBar,
    setReadOnly: (next) => { readOnly = next; },
    domIdFor: (id) => `${prefix}-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
    balance: () => {
      if (readOnly) return;
      const total = slices.reduce((sum, slice) => sum + clamp(slice.pct, 0, 100), 0);
      if (total < 0.01 || Math.abs(total - 100) < 0.01) return;
      const raw = slices.map((slice) => (clamp(slice.pct, 0, 100) * 100) / total);
      const next = raw.map((value) => Math.floor(value));
      const byRemainder = raw.map((_, index) => index).sort(
        (a, b) => (raw[b] ?? 0) - Math.floor(raw[b] ?? 0) - ((raw[a] ?? 0) - Math.floor(raw[a] ?? 0)) || a - b,
      );
      const deficit = 100 - next.reduce((sum, value) => sum + value, 0);
      for (let k = 0; k < deficit; k += 1) {
        const idx = byRemainder[k % Math.max(byRemainder.length, 1)];
        if (idx !== undefined) next[idx] = (next[idx] ?? 0) + 1;
      }
      applyValues(next, true);
    },
    applyPreset: (kind) => {
      if (readOnly || slices.length === 0) return;
      if (kind === "50-30-20" && slices.length === 3) {
        applyValues([50, 30, 20], true);
        return;
      }
      const base = Math.floor(100 / slices.length);
      const rem = 100 - base * slices.length;
      applyValues(slices.map((_, idx) => base + (idx < rem ? 1 : 0)), true);
    },
    rebalancePair: (leftId, rightId, leftPct, rightPct, animate = false) => {
      if (readOnly || !Number.isFinite(leftPct) || !Number.isFinite(rightPct) || leftId === rightId) return;
      const { left: nextLeft, right: nextRight } = clampPairSplit(leftPct, rightPct, leftPct);
      let changed = false;
      const nextSlices = slices.map((slice) => {
        if (slice.id === leftId && slice.pct !== nextLeft) { changed = true; return { ...slice, pct: nextLeft }; }
        if (slice.id === rightId && slice.pct !== nextRight) { changed = true; return { ...slice, pct: nextRight }; }
        return slice;
      });
      if (changed) {
        animateBar = animate;
        slices = nextSlices;
        notify();
      }
      setters.get(leftId)?.(nextLeft);
      setters.get(rightId)?.(nextRight);
    },
  };
}

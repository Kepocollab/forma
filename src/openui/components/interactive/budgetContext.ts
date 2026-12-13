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
  registerSlice: (entry: BudgetSliceEntry) => void;
  removeSlice: (id: string) => void;
  hoveredId: string | null;
  setHoveredId: (id: string | null) => void;
  colorForId: (id: string) => string;
}

export interface SliceStore {
  getSnapshot: () => BudgetSliceEntry[];
  getServerSnapshot: () => BudgetSliceEntry[];
  subscribe: (listener: () => void) => () => void;
  upsert: (entry: BudgetSliceEntry) => void;
  remove: (id: string) => void;
  registerSetter: (id: string, setter: (pct: number) => void) => void;
  removeSetter: (id: string) => void;
  colorForId: (id: string) => string;
  getHovered: () => string | null;
  setHovered: (id: string | null) => void;
  subscribeHover: (listener: () => void) => () => void;
  balance: () => void;
  applyPreset: (kind: "equal" | "50-30-20") => void;
}

/** Distinct vivid harmonious slice hues: cyan, violet, emerald, amber, coral. */
export const SLICE_PALETTE = [
  "var(--signal)",
  "var(--violet)",
  "var(--positive)",
  "var(--warning)",
  "var(--prism-warm)",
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

export function createSliceStore(): SliceStore {
  let slices: BudgetSliceEntry[] = EMPTY_SLICES;
  let hoveredId: string | null = null;
  const setters = new Map<string, (pct: number) => void>();
  const listeners = new Set<() => void>();
  const hoverListeners = new Set<() => void>();
  const notify = (): void => { listeners.forEach((listener) => listener()); };
  const notifyHover = (): void => { hoverListeners.forEach((listener) => listener()); };
  return {
    getSnapshot: () => slices,
    getServerSnapshot: () => EMPTY_SLICES,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    upsert: (entry) => {
      const next = upsertSlice(slices, entry);
      if (next === slices) return;
      slices = next;
      notify();
    },
    remove: (id) => {
      if (!slices.some((entry) => entry.id === id)) return;
      slices = slices.filter((entry) => entry.id !== id);
      notify();
    },
    registerSetter: (id, setter) => { setters.set(id, setter); },
    removeSetter: (id) => { setters.delete(id); },
    colorForId: (id) => {
      const idx = slices.findIndex((entry) => entry.id === id);
      return sliceColorForIndex(idx >= 0 ? idx : 0);
    },
    getHovered: () => hoveredId,
    setHovered: (id) => {
      if (hoveredId === id) return;
      hoveredId = id;
      notifyHover();
    },
    subscribeHover: (listener) => { hoverListeners.add(listener); return () => { hoverListeners.delete(listener); }; },
    balance: () => {
      const total = slices.reduce((sum, slice) => sum + clamp(slice.pct, 0, 100), 0);
      if (total < 0.01 || Math.abs(total - 100) < 0.01) return;
      const current = slices;
      const raw = current.map((slice) => (clamp(slice.pct, 0, 100) * 100) / total);
      const next = raw.map((value) => Math.floor(value));
      const byRemainder = raw.map((_, index) => index).sort((a, b) => (raw[b] ?? 0) - Math.floor(raw[b] ?? 0) - ((raw[a] ?? 0) - Math.floor(raw[a] ?? 0)) || a - b);
      const deficit = 100 - next.reduce((sum, value) => sum + value, 0);
      for (let k = 0; k < deficit; k += 1) {
        const idx = byRemainder[k % Math.max(byRemainder.length, 1)];
        if (idx !== undefined) next[idx] = (next[idx] ?? 0) + 1;
      }
      current.forEach((slice, index) => { const value = next[index]; if (value !== undefined) setters.get(slice.id)?.(value); });
    },
    applyPreset: (kind) => {
      if (slices.length === 0) return;
      if (kind === "50-30-20" && slices.length === 3) {
        [50, 30, 20].forEach((val, idx) => { const s = slices[idx]; if (s) setters.get(s.id)?.(val); });
        return;
      }
      const base = Math.floor(100 / slices.length);
      const rem = 100 - base * slices.length;
      slices.forEach((s, idx) => setters.get(s.id)?.(base + (idx < rem ? 1 : 0)));
    },
  };
}

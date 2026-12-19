import { createContext, useContext } from "react";
import { clamp } from "../../format";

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
  lang: "fr" | "en";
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

/** Warm atelier inks, in architectural order: steel, teal, amber, terracotta, slate. */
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

const RATE_UNIT_RE = /^\/\s*(?:mo|mois|month|yr|year|an|wk|week|sem|day|jour)s?$/i;

function formatDecimalNumber(value: number, lang: "fr" | "en", forceDecimals: boolean): string {
  if (!Number.isFinite(value)) return forceDecimals ? (lang === "fr" ? "0,00" : "0.00") : "0";
  const cents = Math.round(value * 100);
  const useDecimals = forceDecimals || cents % 100 !== 0;
  const sign = cents < 0 ? "-" : "";
  const absCents = Math.abs(cents);
  const intStr = String(Math.floor(absCents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, lang === "fr" ? "\u202f" : ",");
  if (!useDecimals) return `${sign}${intStr}`;
  const fracStr = String(absCents % 100).padStart(2, "0");
  return `${sign}${intStr}${lang === "fr" ? "," : "."}${fracStr}`;
}

/** Locale-accurate exact currency/unit formatter keeping 2 decimals on fractional totals or line items. */
export function formatExactAmount(
  amount: number,
  symbol: string,
  unit: string,
  lang: "fr" | "en",
  forceDecimals = false,
): string {
  const sym = symbol.trim();
  const u = unit.trim();
  const num = formatDecimalNumber(amount, lang, forceDecimals);
  const isEuro = sym === "€" || (!sym && /^eur$/i.test(u));
  if (isEuro) {
    if (lang === "fr") return `${num}\u202f€`;
    return sym ? `${sym}${num}` : `${num} ${u}`;
  }
  if (sym) return `${sym}${num}`;
  if (!u) return num;
  return /^[A-Za-z/]/.test(u) ? `${num} ${u}` : `${num}${u}`;
}

/** Formats a BudgetSlice share, suppressing rate suffixes like "/ mo" when a currency symbol leads. */
export function formatSliceShare(
  amount: number,
  symbol: string,
  unit: string,
  lang: "fr" | "en",
  forceDecimals = false,
): string {
  const sym = symbol.trim();
  const u = unit.trim();
  const effectiveUnit = sym && RATE_UNIT_RE.test(u) ? "" : u;
  return formatExactAmount(amount, sym, effectiveUnit, lang, forceDecimals);
}

const LABEL_AMOUNT_RE =
  /(?:([€$£])\s*(\d{1,3}(?:[ \u00a0\u202f.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)|(\d{1,3}(?:[ \u00a0\u202f.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(€|\$|£|\bEUR\b|\bUSD\b|\bGBP\b))/gi;

function parseLocaleAmount(raw: string): number | null {
  const cleaned = raw.replace(/[ \u00a0\u202f]/g, "");
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  let normalized = cleaned;
  if (lastComma > lastDot) normalized = cleaned.replace(/\./g, "").replace(",", ".");
  else if (lastDot > lastComma) normalized = cleaned.replace(/,/g, "");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Recovers an exact line amount explicitly written inside a slice label when `props.amount` is omitted. */
export function extractCurrencyAmountFromLabel(label: string, total: number, pct: number): number | null {
  if (!label || !Number.isFinite(total) || total <= 0) return null;
  LABEL_AMOUNT_RE.lastIndex = 0;
  let best: { value: number; diff: number } | null = null;
  for (let m = LABEL_AMOUNT_RE.exec(label); m; m = LABEL_AMOUNT_RE.exec(label)) {
    const rawNum = m[2] ?? m[3];
    if (!rawNum) continue;
    const value = parseLocaleAmount(rawNum);
    if (value === null || value > total * 1.05) continue;
    const impliedPct = (value / total) * 100;
    const diff = Math.abs(impliedPct - pct);
    if (diff <= 1.5 && (!best || diff < best.diff)) best = { value, diff };
  }
  return best ? best.value : null;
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
      if (kind === "50-30-20" && slices.length === 3) { applyValues([50, 30, 20], true); return; }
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
      if (changed) { animateBar = animate; slices = nextSlices; notify(); }
      setters.get(leftId)?.(nextLeft);
      setters.get(rightId)?.(nextRight);
    },
  };
}

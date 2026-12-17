/* Budget d'écran (max 3 outils dépliés), entités partagées et mémoire d'état par toolId. */
import { useSyncExternalStore } from "react";

export const MAX_EXPANDED_OUTILS = 3;
const SHOPPING_STORAGE_KEY = "forma-outil-shared-shopping";
const TIMERS_STORAGE_KEY = "forma-outil-shared-timers";
const TOOL_STATE_PREFIX = "forma-outil-state:";

export interface OutilBudgetEntry {
  readonly toolId: string;
  readonly title: string;
  readonly ink: string;
  readonly collapsed: boolean;
  readonly order: number;
}

export interface SharedShoppingItem {
  readonly id: string;
  readonly label: string;
  readonly qty?: string;
  readonly category?: string;
  readonly checked?: boolean;
  readonly source?: string;
}

export interface SharedTimerItem {
  readonly id: string;
  readonly label: string;
  readonly seconds: number;
  readonly createdAt: number;
  readonly source?: string;
}

type Listener = () => void;
const budgetListeners = new Set<Listener>();
const shoppingListeners = new Set<Listener>();
const timerListeners = new Set<Listener>();
const memoryStorage = new Map<string, string>();
let budgetMap = new Map<string, OutilBudgetEntry>();
let activeMaxExpanded = MAX_EXPANDED_OUTILS;
let orderSeq = 0;
let budgetSnapshot: readonly OutilBudgetEntry[] = [];
let shoppingCache: readonly SharedShoppingItem[] | null = null;
let timersCache: readonly SharedTimerItem[] | null = null;

function readStorage(key: string): string | null {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") return window.localStorage.getItem(key);
  } catch { /* fallback to in-memory mirror */ }
  return memoryStorage.get(key) ?? null;
}

function writeStorage(key: string, value: string | null): void {
  if (value === null) memoryStorage.delete(key);
  else memoryStorage.set(key, value);
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    }
  } catch { /* ignore private mode quota errors */ }
}

function commitBudget(): void {
  if (Number.isFinite(activeMaxExpanded)) {
    const expanded = Array.from(budgetMap.values()).filter((item) => !item.collapsed).sort((a, b) => a.order - b.order);
    const overflow = expanded.length - activeMaxExpanded;
    for (let i = 0; i < overflow; i += 1) {
      const oldest = expanded[i];
      if (oldest) budgetMap.set(oldest.toolId, { ...oldest, collapsed: true });
    }
  }
  budgetSnapshot = Array.from(budgetMap.values());
  budgetListeners.forEach((fn) => fn());
}

/** Overrides the auto-collapse cap (e.g. Infinity on free Desktop mode so every widget stays expanded). */
export function setOutilBudgetLimit(limit: number): void {
  activeMaxExpanded = limit;
  if (!Number.isFinite(limit)) {
    for (const [id, entry] of budgetMap.entries()) {
      if (entry.collapsed) budgetMap.set(id, { ...entry, collapsed: false });
    }
  }
  commitBudget();
}

export function registerOutil(toolId: string, opts: { title?: string; ink?: string; collapsed?: boolean } = {}): void {
  const existing = budgetMap.get(toolId);
  if (existing) {
    budgetMap.set(toolId, { ...existing, title: opts.title ?? existing.title, ink: opts.ink ?? existing.ink });
  } else {
    budgetMap.set(toolId, { toolId, title: opts.title ?? toolId, ink: opts.ink ?? "amber", collapsed: Boolean(opts.collapsed), order: ++orderSeq });
  }
  commitBudget();
}

export function unregisterOutil(toolId: string): void {
  if (budgetMap.delete(toolId)) commitBudget();
}

export function expandOutil(toolId: string): void {
  const existing = budgetMap.get(toolId);
  if (!existing) { registerOutil(toolId, { collapsed: false }); return; }
  budgetMap.set(toolId, { ...existing, collapsed: false, order: ++orderSeq });
  commitBudget();
}

export function collapseOutil(toolId: string): void {
  const existing = budgetMap.get(toolId);
  if (!existing || existing.collapsed) return;
  budgetMap.set(toolId, { ...existing, collapsed: true });
  commitBudget();
}

export const getOutilBudgetSnapshot = (): readonly OutilBudgetEntry[] => budgetSnapshot;
export function subscribeOutilBudget(listener: Listener): () => void { budgetListeners.add(listener); return () => budgetListeners.delete(listener); }

export function useOutilBudget() {
  const entries = useSyncExternalStore(subscribeOutilBudget, getOutilBudgetSnapshot, getOutilBudgetSnapshot);
  return {
    entries,
    expandedIds: entries.filter((e) => !e.collapsed).map((e) => e.toolId),
    isCollapsed: (id: string) => entries.find((e) => e.toolId === id)?.collapsed ?? false,
  };
}

function parseJsonArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try { const parsed: unknown = JSON.parse(raw); return Array.isArray(parsed) ? (parsed as T[]) : []; }
  catch { return []; }
}

/* ── Shared Shopping Items (WeeklyMenu -> ShoppingList) ── */
export function getSharedShoppingItems(): readonly SharedShoppingItem[] {
  if (shoppingCache === null) shoppingCache = parseJsonArray<SharedShoppingItem>(readStorage(SHOPPING_STORAGE_KEY));
  return shoppingCache;
}

export function setSharedShoppingItems(items: readonly SharedShoppingItem[]): void {
  shoppingCache = items.slice();
  writeStorage(SHOPPING_STORAGE_KEY, JSON.stringify(shoppingCache));
  shoppingListeners.forEach((fn) => fn());
}

export function appendSharedShoppingItems(
  items: readonly (Omit<SharedShoppingItem, "id"> & { id?: string })[],
): readonly SharedShoppingItem[] {
  const current = getSharedShoppingItems();
  const next = current.slice();
  const seen = new Set(current.map((item) => item.label.trim().toLowerCase()));
  items.forEach((item, idx) => {
    const key = item.label.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    next.push({
      id: item.id ?? `shop-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      label: item.label.trim(),
      ...(item.qty ? { qty: item.qty } : {}),
      ...(item.category ? { category: item.category } : {}),
      checked: Boolean(item.checked),
      ...(item.source ? { source: item.source } : {}),
    });
  });
  setSharedShoppingItems(next);
  return next;
}

export function subscribeSharedShopping(listener: Listener): () => void { shoppingListeners.add(listener); return () => shoppingListeners.delete(listener); }
export const useSharedShoppingItems = (): readonly SharedShoppingItem[] => useSyncExternalStore(subscribeSharedShopping, getSharedShoppingItems, getSharedShoppingItems);

/* ── Shared Timers (RecipeCard -> KitchenTimer) ── */
export function getSharedTimers(): readonly SharedTimerItem[] {
  if (timersCache === null) timersCache = parseJsonArray<SharedTimerItem>(readStorage(TIMERS_STORAGE_KEY));
  return timersCache;
}

export function setSharedTimers(timers: readonly SharedTimerItem[]): void {
  timersCache = timers.slice();
  writeStorage(TIMERS_STORAGE_KEY, JSON.stringify(timersCache));
  timerListeners.forEach((fn) => fn());
}

export function addSharedTimer(
  timer: Omit<SharedTimerItem, "id" | "createdAt"> & { id?: string; createdAt?: number },
): SharedTimerItem {
  const created: SharedTimerItem = {
    id: timer.id ?? `timer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: timer.label,
    seconds: Math.max(1, Math.round(timer.seconds)),
    createdAt: timer.createdAt ?? Date.now(),
    ...(timer.source ? { source: timer.source } : {}),
  };
  setSharedTimers([...getSharedTimers(), created]);
  return created;
}

export function subscribeSharedTimers(listener: Listener): () => void { timerListeners.add(listener); return () => timerListeners.delete(listener); }
export const useSharedTimers = (): readonly SharedTimerItem[] => useSyncExternalStore(subscribeSharedTimers, getSharedTimers, getSharedTimers);

/* ── Per-tool State Memory (Contract Case #3) ── */
export function saveLastToolState<T = unknown>(toolId: string, state: T): void {
  writeStorage(`${TOOL_STATE_PREFIX}${toolId}`, JSON.stringify(state));
}

export function loadLastToolState<T = unknown>(toolId: string): T | null {
  const raw = readStorage(`${TOOL_STATE_PREFIX}${toolId}`);
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

export function clearLastToolState(toolId: string): void {
  writeStorage(`${TOOL_STATE_PREFIX}${toolId}`, null);
}

/** Clears every persisted per-tool state (`forma-outil-state:*`) across memory and localStorage. */
export function clearAllSavedToolStates(): void {
  for (const key of Array.from(memoryStorage.keys())) {
    if (key.startsWith(TOOL_STATE_PREFIX)) memoryStorage.delete(key);
  }
  try {
    if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key?.startsWith(TOOL_STATE_PREFIX)) keys.push(key);
      }
      keys.forEach((key) => window.localStorage.removeItem(key));
    }
  } catch { /* ignore storage access errors */ }
}

/** Resets in-memory caches and budget registry for isolated tests. */
export function resetOutilBudgetForTests(): void {
  budgetMap = new Map(); activeMaxExpanded = MAX_EXPANDED_OUTILS; orderSeq = 0; budgetSnapshot = [];
  shoppingCache = null; timersCache = null; memoryStorage.clear();
  clearAllSavedToolStates();
  try { if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") { window.localStorage.removeItem(SHOPPING_STORAGE_KEY); window.localStorage.removeItem(TIMERS_STORAGE_KEY); } } catch { /* ignore */ }
  budgetListeners.forEach((fn) => fn()); shoppingListeners.forEach((fn) => fn()); timerListeners.forEach((fn) => fn());
}

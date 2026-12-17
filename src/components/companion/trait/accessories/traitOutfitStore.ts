/** Shared outfit state & command bus for Trait d’atelier accessories (preset + live AI custom SVGs). */
import { ACCESSORY_BY_ID } from "./catalog";
import { isValidCustomAccessoryDef } from "./customAccessory";
import type {
  AccessoryAction, AccessoryCategory, AccessoryDef, AccessoryId, AccessoryOutfit,
  AnyAccessoryId, CustomAccessoryId, CustomAccessoryMap, EyeAccessoryId, HandAccessoryId, HeadAccessoryId,
} from "./types";

const STORAGE_KEY = "forma-trait-outfit-v1";
const EMPTY: AccessoryOutfit = { eyes: null, head: null, hand: null };
const ALL_CATS: readonly AccessoryCategory[] = ["eyes", "head", "hand"];

type OutfitListener = (action: AccessoryAction, next: AccessoryOutfit) => void;

const listeners = new Set<OutfitListener>();
let current: AccessoryOutfit = loadInitial();

function cloneOutfit(o: AccessoryOutfit): AccessoryOutfit {
  return { eyes: o.eyes, head: o.head, hand: o.hand, ...(o.custom && Object.keys(o.custom).length > 0 ? { custom: { ...o.custom } } : {}) };
}

function loadInitial(): AccessoryOutfit {
  if (typeof window === "undefined") return cloneOutfit(EMPTY);
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneOutfit(EMPTY);
    const parsed = JSON.parse(raw) as Partial<Record<AccessoryCategory, unknown>> & { custom?: Partial<Record<AccessoryCategory, unknown>> };
    const custom: CustomAccessoryMap = {};
    for (const cat of ALL_CATS) {
      const candidate = parsed.custom?.[cat];
      if (isValidCustomAccessoryDef(candidate, cat)) custom[cat] = candidate;
    }
    const pick = <T extends AnyAccessoryId>(cat: AccessoryCategory, val: unknown): T | null => {
      if (typeof val !== "string") return null;
      const preset = ACCESSORY_BY_ID.get(val as AccessoryId);
      if (preset && preset.cat === cat) return preset.id as T;
      if (custom[cat] && custom[cat]!.id === val) return val as T;
      return null;
    };
    return {
      eyes: pick<EyeAccessoryId | CustomAccessoryId>("eyes", parsed.eyes),
      head: pick<HeadAccessoryId | CustomAccessoryId>("head", parsed.head),
      hand: pick<HandAccessoryId | CustomAccessoryId>("hand", parsed.hand),
      ...(Object.keys(custom).length > 0 ? { custom } : {}),
    };
  } catch {
    return cloneOutfit(EMPTY);
  }
}

function save(outfit: AccessoryOutfit): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(outfit));
  } catch { /* Quota or private mode — keep in-memory only. */ }
}

/** Resolves the active `AccessoryDef` for a slot from either the built-in catalog or custom AI defs. */
export function resolveOutfitDef(outfit: AccessoryOutfit, cat: AccessoryCategory): AccessoryDef | null {
  const id = outfit[cat];
  if (!id) return null;
  const preset = ACCESSORY_BY_ID.get(id);
  if (preset && preset.cat === cat) return preset;
  const custom = outfit.custom?.[cat];
  return custom && custom.id === id ? custom : null;
}

export function getTraitOutfit(): AccessoryOutfit {
  return cloneOutfit(current);
}

export function resetTraitOutfit(): void {
  current = cloneOutfit(EMPTY);
  save(current);
}

export function applyTraitAccessoryAction(action: AccessoryAction): AccessoryOutfit {
  if (action.kind === "custom_style") return cloneOutfit(current);
  const next: AccessoryOutfit = cloneOutfit(current);
  const nextCustom: CustomAccessoryMap = { ...(next.custom ?? {}) };

  if (action.kind === "remove") {
    for (const cat of action.categories) {
      next[cat] = null;
      delete nextCustom[cat];
    }
  } else if (action.kind === "swap") {
    const def = ACCESSORY_BY_ID.get(action.item);
    if (def) {
      delete nextCustom[def.cat];
      if (def.cat === "eyes") next.eyes = def.id as EyeAccessoryId;
      else if (def.cat === "head") next.head = def.id as HeadAccessoryId;
      else next.hand = def.id as HandAccessoryId;
    }
  } else if (action.kind === "custom") {
    if (action.clearOthers) {
      for (const cat of ALL_CATS) { next[cat] = null; delete nextCustom[cat]; }
    }
    for (const def of action.defs) {
      nextCustom[def.cat] = def;
      if (def.cat === "eyes") next.eyes = def.id as CustomAccessoryId;
      else if (def.cat === "head") next.head = def.id as CustomAccessoryId;
      else next.hand = def.id as CustomAccessoryId;
    }
  } else {
    if (action.clearOthers) {
      for (const cat of ALL_CATS) { next[cat] = null; delete nextCustom[cat]; }
    }
    for (const id of action.items) {
      const def = ACCESSORY_BY_ID.get(id);
      if (!def) continue;
      delete nextCustom[def.cat];
      if (def.cat === "eyes") next.eyes = def.id as EyeAccessoryId;
      else if (def.cat === "head") next.head = def.id as HeadAccessoryId;
      else next.hand = def.id as HandAccessoryId;
    }
  }

  if (Object.keys(nextCustom).length > 0) next.custom = nextCustom;
  else delete next.custom;

  current = next;
  save(current);
  const snapshot = cloneOutfit(current);
  for (const fn of listeners) fn(action, snapshot);
  return snapshot;
}

export function subscribeTraitOutfit(listener: OutfitListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

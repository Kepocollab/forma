/* Hydratation des 5 outils Vivant depuis $state, mémoire par toolId et props OpenUI. */
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { clamp, pad } from "../cadre/outilKit";
import {
  inferPlantKind,
  type DrinkEntry,
  type FridgeItem,
  type FridgeState,
  type HabitItem,
  type HabitState,
  type PillState,
  type PlantItem,
  type PlantState,
  type WaterState,
} from "./vivantLogic";

interface SavedWrapper<T> {
  readonly sig: string;
  readonly data: T;
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const DEFAULT_TOOL_SIGS: Readonly<Record<string, string>> = {
  pilulier: "[]",
  eau: JSON.stringify({ goalMl: 2000, initDrinks: [] }),
  habitudes: "[]",
  arrosage: "[]",
  frigo: "[]",
};

export function isDefaultVivantSig(toolId: string, sig: string): boolean {
  return DEFAULT_TOOL_SIGS[toolId] === sig;
}

export function readToolFallback<T>(toolId: string, sig: string): T | null {
  const saved = loadLastToolState<SavedWrapper<T>>(toolId);
  if (!saved || typeof saved !== "object" || !saved.data) return null;
  if (saved.sig === sig || isDefaultVivantSig(toolId, sig)) return saved.data;
  return null;
}

export function writeToolSnapshot<T>(toolId: string, sig: string, data: T): void {
  saveLastToolState(toolId, { sig, data });
}

/* ── 16 · Pilulier ── */
function defaultPillState(slots: readonly string[], t: number, nowMins: number): PillState {
  const rowsOn: [boolean, boolean, boolean] = [true, false, true];
  const taken: Record<string, string> = {};
  if (slots.length > 0) {
    let anySlot = false;
    const nextRows: [boolean, boolean, boolean] = [false, false, false];
    slots.forEach((raw) => {
      const low = raw.trim().toLowerCase();
      const dMatch = /^(\d):(\d)=(\d{1,2}:\d{2})$/.exec(low);
      if (dMatch) {
        const d = Number(dMatch[1]);
        const r = Number(dMatch[2]);
        if (d >= 0 && d <= 6 && r >= 0 && r <= 2 && dMatch[3]) taken[`${d}:${r}`] = dMatch[3];
        return;
      }
      const off = /:(off|0|false)$/.test(low);
      if (/^(matin|morning)\b/.test(low)) { nextRows[0] = !off; anySlot = true; }
      else if (/^(midi|noon|midday)\b/.test(low)) { nextRows[1] = !off; anySlot = true; }
      else if (/^(soir|evening|night)\b/.test(low)) { nextRows[2] = !off; anySlot = true; }
    });
    if (anySlot && nextRows.some(Boolean)) {
      rowsOn[0] = nextRows[0]; rowsOn[1] = nextRows[1]; rowsOn[2] = nextRows[2];
    }
  }
  if (Object.keys(taken).length === 0) {
    const lastActive = rowsOn[2] ? 2 : rowsOn[1] ? 1 : 0;
    for (let d = 0; d < t; d += 1) {
      if (rowsOn[0]) taken[`${d}:0`] = `08:0${d % 9}`;
      if (rowsOn[1] && d !== t - 1) taken[`${d}:1`] = `12:3${d % 9}`;
      if (rowsOn[2] && (lastActive !== 2 || d !== t - 2)) taken[`${d}:2`] = `20:${pad(10 + d * 4)}`;
    }
    if (rowsOn[0] && nowMins > 480) taken[`${t}:0`] = "08:12";
  }
  return { rowsOn, taken };
}

export function hydratePillState(
  rawState: unknown,
  slots: readonly string[],
  t: number,
  nowMins: number,
  fallback: PillState | null,
): PillState {
  const obj = parseJsonObject(rawState);
  if (obj && Array.isArray(obj.rowsOn) && obj.rowsOn.length === 3 && obj.taken && typeof obj.taken === "object") {
    const r0 = Boolean(obj.rowsOn[0]), r1 = Boolean(obj.rowsOn[1]), r2 = Boolean(obj.rowsOn[2]);
    const rowsOn: [boolean, boolean, boolean] = r0 || r1 || r2 ? [r0, r1, r2] : [true, false, true];
    const taken: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj.taken as Record<string, unknown>)) {
      if (/^[0-6]:[0-2]$/.test(k) && typeof v === "string") taken[k] = v;
    }
    return { rowsOn, taken };
  }
  return fallback ?? defaultPillState(slots, t, nowMins);
}

/* ── 17 · Hydratation ── */
const DEFAULT_DRINKS: readonly DrinkEntry[] = [
  { t: 490, ml: 250 },
  { t: 630, ml: 250 },
  { t: 765, ml: 500 },
  { t: 920, ml: 250 },
];

export function hydrateWaterState(
  rawState: unknown,
  initialDrinks: readonly number[],
  fallback: WaterState | null,
): WaterState {
  const obj = parseJsonObject(rawState);
  if (obj && Array.isArray(obj.drinks)) {
    const drinks = obj.drinks
      .filter((d): d is { t: number; ml: number } => Boolean(d && typeof d === "object" && typeof (d as DrinkEntry).t === "number" && typeof (d as DrinkEntry).ml === "number"))
      .map((d) => ({ t: d.t, ml: clamp(Math.round(d.ml), 25, 3000) }));
    return { drinks };
  }
  if (fallback) return fallback;
  if (initialDrinks.length > 0) {
    return {
      drinks: initialDrinks
        .filter((ml) => typeof ml === "number" && Number.isFinite(ml) && ml > 0)
        .slice(0, 12)
        .map((ml, i) => ({ t: clamp(490 + i * 140, 480, 1310), ml: clamp(Math.round(ml), 25, 3000) })),
    };
  }
  return { drinks: DEFAULT_DRINKS };
}

/* ── 18 · Habitudes ── */
const DEFAULT_HABITS = ["Marcher 20 min:9", "Lire 10 pages:2", "Écran coupé à 22 h:0", "Étirements:4"] as const;
const DEFAULT_HABITS_EN = ["Deep focus 90 min:5", "Walk 20 min:9", "Read 10 pages:2", "Screens off 10 PM:0"] as const;

export function hydrateHabitState(
  rawState: unknown,
  propsHabits: readonly string[],
  t: number,
  fallback: HabitState | null,
  lang: "fr" | "en" = "fr",
): HabitState {
  const obj = parseJsonObject(rawState);
  if (obj && Array.isArray(obj.habits) && obj.habits.length > 0) {
    const habits = obj.habits
      .filter((h): h is HabitItem => Boolean(h && typeof h === "object" && typeof (h as HabitItem).label === "string" && Array.isArray((h as HabitItem).marks)))
      .map((h, i) => ({
        id: typeof h.id === "string" ? h.id : `h-${i}`,
        label: h.label,
        prior: typeof h.prior === "number" && Number.isFinite(h.prior) ? Math.max(0, Math.round(h.prior)) : 0,
        marks: Array.from({ length: 7 }, (_, d) => Boolean(h.marks[d])),
      }));
    if (habits.length > 0) return { habits };
  }
  if (fallback) return fallback;
  const source = propsHabits.length > 0 ? propsHabits : (lang === "en" ? DEFAULT_HABITS_EN : DEFAULT_HABITS);
  const habits: HabitItem[] = source.slice(0, 8).map((raw, i) => {
    const [labelPart, priorPart, weekPart] = raw.split(":");
    const label = (labelPart ?? "").trim() || `${lang === "en" ? "Habit" : "Habitude"} ${i + 1}`;
    const prior = priorPart !== undefined && /^\d+$/.test(priorPart.trim()) ? Number(priorPart.trim()) : 0;
    const marks = Array(7).fill(false) as boolean[];
    if (weekPart && /^[01]{7}$/.test(weekPart.trim())) {
      weekPart.trim().split("").forEach((ch, d) => { marks[d] = ch === "1"; });
    } else if (propsHabits.length === 0) {
      if (t >= 1 && (i === 0 || i === 1 || i === 3)) marks[t - 1] = true;
      if (i === 0) marks[t] = true;
    }
    return { id: `h-${i}`, label, prior, marks };
  });
  return { habits };
}

/* ── 19 · Arrosage ── */
const DEFAULT_PLANTS = ["Monstera:7:5:monstera", "Basilic:2:3:basil", "Cactus:21:10:cactus", "Pothos:5:5:pothos"] as const;
const DEFAULT_PLANTS_EN = ["Monstera:7:5:monstera", "Basil:2:2:basil", "Cactus:14:9:cactus", "Pothos:5:1:pothos"] as const;

export function hydratePlantState(
  rawState: unknown,
  propsPlants: readonly string[],
  fallback: PlantState | null,
  lang: "fr" | "en" = "fr",
): PlantState {
  const obj = parseJsonObject(rawState);
  if (obj && Array.isArray(obj.plants) && obj.plants.length > 0) {
    const plants = obj.plants
      .filter((p): p is PlantItem => Boolean(p && typeof p === "object" && typeof (p as PlantItem).name === "string"))
      .map((p, i) => ({
        id: typeof p.id === "string" ? p.id : `p-${i}`,
        name: p.name,
        every: typeof p.every === "number" && Number.isFinite(p.every) ? Math.max(1, Math.round(p.every)) : 7,
        ago: typeof p.ago === "number" && Number.isFinite(p.ago) ? Math.max(0, Math.round(p.ago)) : 0,
        kind: inferPlantKind(p.name, p.kind),
      }));
    if (plants.length > 0) return { plants };
  }
  if (fallback) return fallback;
  const source = propsPlants.length > 0 ? propsPlants : (lang === "en" ? DEFAULT_PLANTS_EN : DEFAULT_PLANTS);
  return {
    plants: source.slice(0, 8).map((raw, i) => {
      const [nameRaw, everyRaw, agoRaw, kindRaw] = raw.split(":");
      const name = (nameRaw ?? "").trim() || `${lang === "en" ? "Plant" : "Plante"} ${i + 1}`;
      const every = Math.max(1, Number(everyRaw) || 7);
      const ago = Math.max(0, Number.isFinite(Number(agoRaw)) ? Number(agoRaw) : 0);
      return { id: `p-${i}`, name, every: Math.round(every), ago: Math.round(ago), kind: inferPlantKind(name, kindRaw?.trim()) };
    }),
  };
}

/* ── 20 · Frigo ── */
const DEFAULT_FRIDGE = ["Poulet:2", "Comté:9", "Yaourts nature:1", "Jambon:4", "Épinards:3"] as const;
const DEFAULT_FRIDGE_EN = ["Spinach:1", "Chicken:2", "Yogurt:3", "Eggs:6", "Carrots:9"] as const;

export function hydrateFridgeState(
  rawState: unknown,
  propsItems: readonly string[],
  fallback: FridgeState | null,
  lang: "fr" | "en" = "fr",
): FridgeState {
  const obj = parseJsonObject(rawState);
  if (obj && Array.isArray(obj.items)) {
    const items: FridgeItem[] = obj.items
      .filter((it): it is FridgeItem => Boolean(it && typeof it === "object" && typeof (it as FridgeItem).name === "string"))
      .map((it, i) => ({
        id: typeof it.id === "number" ? it.id : i + 1,
        name: it.name,
        days: typeof it.days === "number" && Number.isFinite(it.days) ? Math.round(it.days) : 3,
      }));
    const waste = typeof obj.waste === "number" && Number.isFinite(obj.waste) ? Math.max(0, Math.round(obj.waste)) : 0;
    const seq = typeof obj.seq === "number" && Number.isFinite(obj.seq) ? obj.seq : items.length;
    return { items, waste, seq };
  }
  if (fallback) return fallback;
  const source = propsItems.length > 0 ? propsItems : (lang === "en" ? DEFAULT_FRIDGE_EN : DEFAULT_FRIDGE);
  const items: FridgeItem[] = source.slice(0, 12).map((raw, i) => {
    const [nameRaw, daysRaw] = raw.split(":");
    const name = (nameRaw ?? "").trim() || `${lang === "en" ? "Item" : "Produit"} ${i + 1}`;
    const days = Number.isFinite(Number(daysRaw)) ? Math.round(Number(daysRaw)) : 3;
    return { id: i + 1, name, days };
  });
  return { items, waste: 0, seq: items.length };
}

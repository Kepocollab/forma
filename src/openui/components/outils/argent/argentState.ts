/* JSON state validators for the 5 Argent OpenUI tools. */
import { clamp } from "../cadre/outilKit";
import {
  UNITS,
  type BillItemData,
  type BillSplitState,
  type EnvelopeEntry,
  type EnvelopesState,
  type SavingsState,
  type ScaleItemData,
  type SubDialState,
  type SubEntry,
  type UnitKind,
  type UnitPriceScaleState,
} from "./argentLogic";

export function validateEnvelopesState(raw: unknown): EnvelopesState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { envelopes?: unknown; last?: unknown; period?: unknown };
  if (!Array.isArray(obj.envelopes) || obj.envelopes.length === 0) return null;
  const envelopes: EnvelopeEntry[] = [];
  for (const item of obj.envelopes) {
    if (!item || typeof item !== "object") return null;
    const row = item as Partial<EnvelopeEntry>;
    if (typeof row.id !== "string" || typeof row.name !== "string") return null;
    if (typeof row.budget !== "number" || typeof row.left !== "number") return null;
    envelopes.push({ id: row.id, name: row.name, budget: row.budget, left: row.left });
  }
  const last =
    obj.last &&
    typeof obj.last === "object" &&
    typeof (obj.last as { idx?: unknown }).idx === "number" &&
    typeof (obj.last as { amount?: unknown }).amount === "number"
      ? { idx: (obj.last as { idx: number }).idx, amount: (obj.last as { amount: number }).amount }
      : null;
  const period = obj.period === "week" || obj.period === "month" ? obj.period : undefined;
  return period ? { envelopes, last, period } : { envelopes, last };
}

export function validateBillState(raw: unknown, fallbackPeopleCount: number): BillSplitState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { place?: unknown; people?: unknown; items?: unknown; tip?: unknown; payer?: unknown; paid?: unknown };
  if (!Array.isArray(obj.items)) return null;
  const validPeople = Array.isArray(obj.people)
    ? obj.people
        .filter((p): p is string => typeof p === "string")
        .map((p) => p.trim().slice(0, 20))
        .filter(Boolean)
        .slice(0, 6)
    : [];
  const hasCustomPeople = validPeople.length >= 1;
  const effectiveCount = hasCustomPeople ? validPeople.length : Math.max(1, fallbackPeopleCount);
  const items: BillItemData[] = [];
  for (const row of obj.items) {
    if (!row || typeof row !== "object") return null;
    const r = row as Partial<BillItemData>;
    if (typeof r.id !== "string" || typeof r.name !== "string" || typeof r.price !== "number" || !Array.isArray(r.who)) {
      return null;
    }
    const who = Array.from({ length: effectiveCount }, (_, i) => Boolean(r.who?.[i]));
    if (!who.some(Boolean)) who[0] = true;
    items.push({ id: r.id, name: r.name, price: r.price, who });
  }
  const tip = typeof obj.tip === "number" && Number.isFinite(obj.tip) ? obj.tip : 0;
  const payer = typeof obj.payer === "number" && Number.isFinite(obj.payer)
    ? Math.max(0, Math.min(effectiveCount - 1, Math.trunc(obj.payer)))
    : 0;
  const place = typeof obj.place === "string" && obj.place.trim().length > 0 ? obj.place.trim().slice(0, 48) : undefined;
  const paid = Array.isArray(obj.paid)
    ? Array.from({ length: effectiveCount }, (_, i) => {
        const v = (obj.paid as unknown[])[i];
        return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0;
      })
    : undefined;
  return {
    ...(place !== undefined ? { place } : {}),
    ...(hasCustomPeople ? { people: validPeople } : {}),
    ...(paid && paid.some((v) => v > 0) ? { paid } : {}),
    items,
    tip,
    payer,
  };
}

export function validateSubState(raw: unknown): SubDialState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { subs?: unknown };
  if (!Array.isArray(obj.subs)) return null;
  const subs: SubEntry[] = [];
  for (const row of obj.subs) {
    if (!row || typeof row !== "object") return null;
    const s = row as Partial<SubEntry>;
    if (typeof s.id !== "string" || typeof s.name !== "string" || typeof s.day !== "number" || typeof s.price !== "number") {
      return null;
    }
    subs.push({ id: s.id, name: s.name, day: clamp(Math.round(s.day), 1, 31), price: s.price, on: Boolean(s.on) });
  }
  return { subs };
}

export function validateSavingsState(raw: unknown, maxWeekly?: number): SavingsState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<SavingsState>;
  if (typeof obj.goal !== "string" || typeof obj.saved !== "number" || typeof obj.weekly !== "number") return null;
  if (!Number.isFinite(obj.saved) || !Number.isFinite(obj.weekly)) return null;
  const cap = maxWeekly !== undefined ? Math.max(100, maxWeekly) : Math.max(100, Math.ceil(Math.max(5, obj.weekly) / 5) * 5);
  return {
    goal: obj.goal,
    saved: Math.max(0, obj.saved),
    weekly: clamp(Math.round(obj.weekly / 5) * 5, 5, cap),
  };
}

function validateScaleItem(raw: unknown): ScaleItemData | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<ScaleItemData>;
  if (typeof item.name !== "string" || typeof item.price !== "number" || typeof item.qty !== "number") return null;
  if (!UNITS.includes(item.unit as UnitKind)) return null;
  return { name: item.name, price: Math.max(0, item.price), qty: Math.max(0, item.qty), unit: item.unit as UnitKind };
}

export function validateScaleState(raw: unknown): UnitPriceScaleState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { a?: unknown; b?: unknown };
  const a = validateScaleItem(obj.a);
  const b = validateScaleItem(obj.b);
  return a && b ? { a, b } : null;
}

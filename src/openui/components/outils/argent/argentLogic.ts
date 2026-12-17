/* Pure domain math & geometry for the 5 Argent tools (Prussian ink). */
import { clamp, dayIdx, fmtDate, num, today } from "../cadre/outilKit";
export * from "./argentParsers";

export type Lang = "fr" | "en";

export interface EnvelopeEntry {
  readonly id: string;
  readonly name: string;
  readonly budget: number;
  readonly left: number;
}

export interface EnvelopesState {
  readonly envelopes: readonly EnvelopeEntry[];
  readonly last: { readonly idx: number; readonly amount: number } | null;
}

export interface BillItemData {
  readonly id: string;
  readonly name: string;
  readonly price: number;
  readonly who: readonly boolean[];
}

export interface BillSplitState {
  readonly items: readonly BillItemData[];
  readonly tip: number;
  readonly payer: number;
}

export interface BillSplitResult {
  readonly share: readonly number[];
  readonly total: number;
}

export interface SubEntry {
  readonly id: string;
  readonly name: string;
  readonly day: number;
  readonly price: number;
  readonly on: boolean;
}

export interface SubDialState {
  readonly subs: readonly SubEntry[];
}

export interface SavingsState {
  readonly goal: string;
  readonly saved: number;
  readonly weekly: number;
}

export const UNITS = ["g", "kg", "cl", "L", "pièce"] as const;
export type UnitKind = (typeof UNITS)[number];

export interface ScaleItemData {
  readonly name: string;
  readonly price: number;
  readonly qty: number;
  readonly unit: UnitKind;
}

export interface UnitPriceScaleState {
  readonly a: ScaleItemData;
  readonly b: ScaleItemData;
}

const UNIT_FACTORS: Record<UnitKind, readonly [string, number]> = {
  g: ["kg", 1000],
  kg: ["kg", 1],
  cl: ["L", 100],
  L: ["L", 1],
  pièce: ["pièce", 1],
};

/** Remaining days in the ISO week (Monday=0 -> 7, Tuesday=1 -> 6, Sunday=6 -> 1). */
export function daysLeft(idx: number = dayIdx()): number {
  return clamp(7 - Math.trunc(idx), 1, 7);
}

/** Daily allowance from remaining envelope balance, clamped at 0 when overspent. */
export function perDay(left: number, days: number): number {
  return days > 0 ? Math.max(0, left) / days : 0;
}

/** Splits receipt items evenly among assigned people, assigning rounding cent to payer. */
export function splitBill(
  items: readonly { readonly price: number; readonly who: readonly boolean[] }[],
  tip: number,
  payer: number,
  peopleCount = 3,
): BillSplitResult {
  const count = Math.max(1, items[0]?.who.length ?? peopleCount);
  const share = new Array<number>(count).fill(0);
  for (const item of items) {
    const indices: number[] = [];
    for (let i = 0; i < count; i += 1) {
      if (item.who[i]) indices.push(i);
    }
    if (indices.length > 0) {
      const part = item.price / indices.length;
      for (const idx of indices) share[idx] = (share[idx] ?? 0) + part;
    }
  }
  const factor = 1 + tip / 100;
  const total = items.reduce((acc, item) => acc + item.price, 0) * factor;
  const rounded = share.map((s) => Math.round(s * factor * 100) / 100);
  const payerIdx = clamp(Math.trunc(payer), 0, count - 1);
  const others = rounded.reduce((acc, s, i) => (i === payerIdx ? acc : acc + s), 0);
  rounded[payerIdx] = Math.round((total - others) * 100) / 100;
  return { share: rounded, total: Math.round(total * 100) / 100 };
}

/** Monthly recurring spend across enabled subscriptions. */
export function monthlyTotal(subs: readonly { readonly on: boolean; readonly price: number }[]): number {
  return subs.filter((s) => s.on).reduce((acc, s) => acc + s.price, 0);
}

/** Next upcoming active debit from `day` (1..31), wrapping to earliest next month. */
export function nextDebit<T extends { readonly on: boolean; readonly day: number }>(
  subs: readonly T[],
  day: number = today().getDate(),
): T | null {
  const active = subs.filter((s) => s.on).slice().sort((a, b) => a.day - b.day);
  return active.find((s) => s.day >= day) ?? active[0] ?? null;
}

/** Formats next debit date concisely for SubDial. */
export function formatNextDebitDate(debitDay: number, refDay: number = today().getDate(), lang: Lang = "fr"): string {
  const base = today();
  const dt = new Date(base.getFullYear(), base.getMonth() + (debitDay < refDay ? 1 : 0), debitDay);
  if (lang === "en") return dt.toLocaleDateString("en-US", { weekday: "short", day: "numeric" });
  return fmtDate(dt, { weekday: "short", day: "numeric" });
}

/** Weeks remaining to reach target savings at `weekly` pace. */
export function savingsEta(saved: number, target: number, weekly: number): number {
  if (saved >= target) return 0;
  const pace = Math.max(1, weekly);
  return Math.max(0, Math.ceil((target - saved) / pace));
}

/** Vertical translateY inside the 150x200 SVG jar for fill level. */
export function jarFillY(saved: number, target: number): number {
  const ratio = target > 0 ? clamp(saved / target, 0, 1) : 1;
  return 190 - ratio * 152;
}

/** Normalizes unit (`g`, `kg`, `cl`, `L`, `pièce`) to `[baseUnit, divisor]`. */
export function unitInfo(u: UnitKind): readonly [string, number] {
  return UNIT_FACTORS[u] ?? UNIT_FACTORS["pièce"];
}

/** Computes normalized price per base unit (`€/kg`, `€/L`, `€/pièce`). */
export function perUnit(price: number, q: number, u: UnitKind): { readonly v: number; readonly base: string } {
  const [base, div] = unitInfo(u);
  return { v: price / (q / div), base };
}

/** Angle (deg) for day `1..31` around the 31-tick subscription ring. */
export const dialAngle = (day: number): number => ((day - 1) * 360) / 31;

/** Polar coordinates around center `(95, 95)` inside the `190x190` ring viewBox. */
export function dialPolar(deg: number, radius: number): readonly [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [95 + Math.sin(rad) * radius, 95 - Math.cos(rad) * radius];
}

export interface ScaleVerdict {
  readonly theta: number;
  readonly winner: "a" | "b" | null;
  readonly diffPct: number;
  readonly text: string;
}

/** Computes beam tilt angle (`±12°`), winner, and localized verdict text. */
export function computeScaleVerdict(
  a: ScaleItemData,
  b: ScaleItemData,
  lang: Lang = "fr",
): {
  readonly pa: { readonly v: number; readonly base: string } | null;
  readonly pb: { readonly v: number; readonly base: string } | null;
  readonly verdict: ScaleVerdict;
} {
  const pa = a.price > 0 && a.qty > 0 ? perUnit(a.price, a.qty, a.unit) : null;
  const pb = b.price > 0 && b.qty > 0 ? perUnit(b.price, b.qty, b.unit) : null;
  const fr = lang === "fr";
  if (!pa || !pb) {
    return { pa, pb, verdict: { theta: 0, winner: null, diffPct: 0, text: fr ? "Complète les deux étiquettes." : "Fill in both tags." } };
  }
  if (pa.base !== pb.base) {
    return {
      pa,
      pb,
      verdict: {
        theta: 0,
        winner: null,
        diffPct: 0,
        text: fr
          ? "Unités différentes : compare des g avec des kg, des cl avec des L."
          : "Incompatible units: compare g with kg, or cl with L.",
      },
    };
  }
  if (Math.abs(pa.v - pb.v) < 0.005) {
    const byUnit = fr
      ? `Même prix ${pa.base === "L" ? "au litre" : pa.base === "kg" ? "au kilo" : "au détail"}.`
      : `Same price per ${pa.base === "L" ? "liter" : pa.base === "kg" ? "kg" : "unit"}.`;
    return { pa, pb, verdict: { theta: 0, winner: null, diffPct: 0, text: byUnit } };
  }
  const aWin = pa.v < pb.v;
  const diff = (Math.abs(pa.v - pb.v) / Math.max(pa.v, pb.v)) * 100;
  const theta = (aWin ? -1 : 1) * clamp(diff * 0.6, 2.5, 12);
  const diffPct = Math.round(diff);
  const unitPhrase = fr
    ? pa.base === "L" ? "au litre" : pa.base === "kg" ? "au kilo" : "à la pièce"
    : pa.base === "L" ? "per liter" : pa.base === "kg" ? "per kg" : "each";
  const text = fr
    ? `${aWin ? "A" : "B"} est ${diffPct} % moins cher ${unitPhrase}.`
    : `${aWin ? "A" : "B"} is ${diffPct}% cheaper ${unitPhrase}.`;
  return { pa, pb, verdict: { theta, winner: aWin ? "a" : "b", diffPct, text } };
}

/** Formats concise unit-price label (`"4,98 €/kg"`). */
export function formatPerUnit(val: { readonly v: number; readonly base: string } | null): string {
  return val ? `${num(val.v)} €/${val.base}` : "—";
}

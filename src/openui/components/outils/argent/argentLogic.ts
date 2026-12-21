/* Pure domain math & geometry for the 5 Argent tools (Prussian ink). */
import { clamp, dayIdx, fmtDate, today } from "../cadre/outilKit";
export * from "./argentParsers";
export * from "./unitScaleLogic";
export * from "./billSettlement";

export type Lang = "fr" | "en";
export type EnvelopePeriod = "week" | "month";

export interface EnvelopeEntry {
  readonly id: string;
  readonly name: string;
  readonly budget: number;
  readonly left: number;
}

export interface EnvelopesState {
  readonly envelopes: readonly EnvelopeEntry[];
  readonly last: { readonly idx: number; readonly amount: number } | null;
  readonly period?: EnvelopePeriod;
}

export interface BillItemData {
  readonly id: string;
  readonly name: string;
  readonly price: number;
  readonly who: readonly boolean[];
}

export interface BillSplitState {
  readonly place?: string;
  readonly people?: readonly string[];
  readonly items: readonly BillItemData[];
  readonly tip: number;
  readonly payer: number;
  readonly paid?: readonly number[];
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

/** Remaining days in the ISO week (Monday=0 -> 7, Tuesday=1 -> 6, Sunday=6 -> 1). */
export function daysLeft(idx: number = dayIdx()): number {
  return clamp(7 - Math.trunc(idx), 1, 7);
}

/** Remaining calendar days in the current month, inclusive of today (1..31). */
export function monthDaysLeft(ref: Date = today()): number {
  const total = new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate();
  return clamp(total - ref.getDate() + 1, 1, total);
}

const MONTH_PERIOD_RE = /\b(?:month(?:ly)?|per\s+month|mensuel(?:le)?s?|par\s+mois|du\s+mois|ce\s+mois|pour\s+le\s+mois)\b/i;
const WEEK_PERIOD_RE = /\b(?:week(?:ly)?|per\s+week|semaine|hebdo(?:madaire)?)\b/i;

/** Resolves envelope cadence from explicit prop or user prompt ("month" vs default "week"). */
export function detectEnvelopePeriod(explicit?: string, prompt?: string, rawEnvelopes?: readonly string[]): EnvelopePeriod {
  if (explicit === "month" || explicit === "week") return explicit;
  const text = `${prompt ?? ""} ${(rawEnvelopes ?? []).join(" ")}`;
  return MONTH_PERIOD_RE.test(text) && !WEEK_PERIOD_RE.test(text) ? "month" : "week";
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

/** Dynamic weekly slider ceiling (`max(100, ceil(target/4), ceil(weekly*2))` bounded to `max(100, target)`). */
export function computeSavingsMaxWeekly(target: number, weekly: number): number {
  const safeTarget = Math.max(10, Number.isFinite(target) ? target : 600);
  const safeWeekly = Math.max(5, Number.isFinite(weekly) ? weekly : 25);
  const upperBound = Math.max(100, Math.ceil(safeTarget / 5) * 5);
  const desired = Math.max(100, Math.ceil(safeTarget / 4), Math.ceil(safeWeekly * 2));
  return Math.min(upperBound, Math.ceil(desired / 5) * 5);
}

/** Vertical translateY inside the 150x200 SVG jar for fill level. */
export function jarFillY(saved: number, target: number): number {
  const ratio = target > 0 ? clamp(saved / target, 0, 1) : 1;
  return 190 - ratio * 152;
}

/** Angle (deg) for day `1..31` around the 31-tick subscription ring. */
export const dialAngle = (day: number): number => ((day - 1) * 360) / 31;

/** Polar coordinates around center `(95, 95)` inside the `190x190` ring viewBox. */
export function dialPolar(deg: number, radius: number): readonly [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [95 + Math.sin(rad) * radius, 95 - Math.cos(rad) * radius];
}

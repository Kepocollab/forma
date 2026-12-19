/* Pure domain math & geometry for the 5 Argent tools (Prussian ink). */
import { clamp, dayIdx, fmtDate, formatMoney, today, type CurrencyCode } from "../cadre/outilKit";
export * from "./argentParsers";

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

export const UNITS = ["g", "kg", "ml", "cl", "L", "pièce"] as const;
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
  ml: ["L", 1000],
  cl: ["L", 100],
  L: ["L", 1],
  pièce: ["pièce", 1],
};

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

/** Vertical translateY inside the 150x200 SVG jar for fill level. */
export function jarFillY(saved: number, target: number): number {
  const ratio = target > 0 ? clamp(saved / target, 0, 1) : 1;
  return 190 - ratio * 152;
}

/** Normalizes unit (`g`, `kg`, `ml`, `cl`, `L`, `pièce`) to `[baseUnit, divisor]`. */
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
          ? "Unités différentes : compare des g avec des kg, ou des ml/cl avec des L."
          : "Incompatible units: compare g with kg, or ml with L.",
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

/** Formats concise unit-price label (`"4,98 €/kg"` FR / `"$4.98/kg"` EN). */
export function formatPerUnit(val: { readonly v: number; readonly base: string } | null, currency: CurrencyCode = "EUR", lang: Lang = "fr"): string {
  if (!val) return "—";
  const unit = val.base === "pièce" && lang === "en" ? "unit" : val.base;
  return `${formatMoney(val.v, currency, lang)}/${unit}`;
}

export interface BillSummaryInput {
  readonly place: string;
  readonly people: readonly string[];
  readonly items: readonly BillItemData[];
  readonly tip: number;
  readonly payer: number;
  readonly share: readonly number[];
  readonly total: number;
  readonly lang: Lang;
  readonly currency?: CurrencyCode;
}

const SELF_EN_RE = /^(?:you|me)$/i;
const SELF_FR_RE = /^(?:toi|moi|vous)$/i;

/** Formats one settlement clause using "you"/"te" only when payer is the user. */
export function formatOweClause(debtor: string, payerName: string, amount: string, lang: Lang): string {
  const self = (lang === "fr" ? SELF_FR_RE : SELF_EN_RE).test(payerName.trim());
  if (lang === "fr") return self ? `${debtor} te doit ${amount}` : `${debtor} doit ${amount} à ${payerName}`;
  return self ? `${debtor} owes you ${amount}` : `${debtor} owes ${payerName} ${amount}`;
}

/** Formats a clean plain-text receipt summary for clipboard export. */
export function formatBillSummary({ place, people, items, tip, payer, share, total, lang, currency }: BillSummaryInput): string {
  const fr = lang === "fr";
  const fmt = (n: number) => formatMoney(n, currency ?? (fr ? "EUR" : "USD"), lang);
  const tipSuffix = tip > 0 ? ` (${fr ? "pourboire" : "tip"} ${tip}%)` : "";
  const lines: string[] = [`${place} — ${fmt(total)}${tipSuffix}`];
  for (const it of items) {
    const who = people.filter((_, i) => it.who[i]).join(", ");
    lines.push(`- ${it.name}: ${fmt(it.price)}${who ? ` (${who})` : ""}`);
  }
  const payerIdx = clamp(Math.trunc(payer), 0, Math.max(0, people.length - 1));
  const payerName = people[payerIdx] ?? people[0] ?? "";
  lines.push("");
  people.forEach((p, i) => lines.push(`${p}: ${fmt(share[i] ?? 0)}${i === payerIdx ? (fr ? " (a payé)" : " (paid)") : ""}`));
  const owes = people.map((p, i) => (i === payerIdx ? null : formatOweClause(p, payerName, fmt(share[i] ?? 0), lang))).filter(Boolean).join(" · ");
  if (owes) lines.push(owes);
  return lines.join("\n");
}

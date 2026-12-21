/* Pure unit-price math supporting metric (g/kg/ml/cl/L), imperial mass (oz/lb), and count (pièce). */
import { clamp, formatMoney, type CurrencyCode } from "../cadre/outilKit";
import type { Lang } from "./argentLogic";

export const UNITS = ["g", "kg", "oz", "lb", "ml", "cl", "L", "pièce"] as const;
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

export interface ScaleVerdict {
  readonly theta: number;
  readonly winner: "a" | "b" | null;
  readonly diffPct: number;
  readonly text: string;
}

const OZ_PER_LB = 16;
const KG_PER_OZ = 0.028349523125;
const KG_PER_LB = 0.45359237;

const UNIT_FACTORS: Record<UnitKind, readonly [string, number]> = {
  g: ["kg", 1000],
  kg: ["kg", 1],
  oz: ["oz", 1],
  lb: ["oz", 1 / OZ_PER_LB],
  ml: ["L", 1000],
  cl: ["L", 100],
  L: ["L", 1],
  pièce: ["pièce", 1],
};

const isMetricMass = (u: UnitKind): boolean => u === "g" || u === "kg";
const isImperialMass = (u: UnitKind): boolean => u === "oz" || u === "lb";
const isMass = (u: UnitKind): boolean => isMetricMass(u) || isImperialMass(u);

/** Normalizes unit (`g`, `kg`, `oz`, `lb`, `ml`, `cl`, `L`, `pièce`) to `[baseUnit, divisor]`. */
export function unitInfo(u: UnitKind): readonly [string, number] {
  return UNIT_FACTORS[u] ?? UNIT_FACTORS["pièce"];
}

/** Computes normalized price per base unit (`€/kg`, `$/oz`, `€/L`, `€/pièce`). */
export function perUnit(price: number, q: number, u: UnitKind): { readonly v: number; readonly base: string } {
  const [base, div] = unitInfo(u);
  return { v: price / (q / div), base };
}

function perKg(price: number, q: number, u: UnitKind): { readonly v: number; readonly base: "kg" } {
  const kgQty = u === "kg" ? q : u === "g" ? q / 1000 : u === "lb" ? q * KG_PER_LB : q * KG_PER_OZ;
  return { v: price / kgQty, base: "kg" };
}

function pairPerUnit(
  item: ScaleItemData,
  peer: ScaleItemData,
): { readonly v: number; readonly base: string } | null {
  if (!(item.price > 0) || !(item.qty > 0)) return null;
  if (item.unit === "lb" && peer.unit === "lb") {
    return { v: item.price / item.qty, base: "lb" };
  }
  if (isMass(item.unit) && isMass(peer.unit) && isMetricMass(item.unit) !== isMetricMass(peer.unit)) {
    return perKg(item.price, item.qty, item.unit);
  }
  return perUnit(item.price, item.qty, item.unit);
}

function unitPhraseFor(base: string, fr: boolean): string {
  if (base === "L") return fr ? "au litre" : "per liter";
  if (base === "kg") return fr ? "au kilo" : "per kg";
  if (base === "oz") return fr ? "à l’once" : "per oz";
  if (base === "lb") return fr ? "à la livre" : "per lb";
  return fr ? "à la pièce" : "each";
}

function samePricePhraseFor(base: string, fr: boolean): string {
  if (base === "L") return fr ? "Même prix au litre." : "Same price per liter.";
  if (base === "kg") return fr ? "Même prix au kilo." : "Same price per kg.";
  if (base === "oz") return fr ? "Même prix à l’once." : "Same price per oz.";
  if (base === "lb") return fr ? "Même prix à la livre." : "Same price per lb.";
  return fr ? "Même prix au détail." : "Same price per unit.";
}

/** Computes beam tilt angle (`±12°`), winner, and localized verdict text across metric & imperial units. */
export function computeScaleVerdict(
  a: ScaleItemData,
  b: ScaleItemData,
  lang: Lang = "fr",
): {
  readonly pa: { readonly v: number; readonly base: string } | null;
  readonly pb: { readonly v: number; readonly base: string } | null;
  readonly verdict: ScaleVerdict;
} {
  const pa = pairPerUnit(a, b);
  const pb = pairPerUnit(b, a);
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
          ? "Unités différentes : compare des g/kg/oz/lb entre eux, ou des ml/cl avec des L."
          : "Incompatible units: compare g/kg/oz/lb together, or ml/cl with L.",
      },
    };
  }
  if (Math.abs(pa.v - pb.v) < 0.005) {
    return { pa, pb, verdict: { theta: 0, winner: null, diffPct: 0, text: samePricePhraseFor(pa.base, fr) } };
  }
  const aWin = pa.v < pb.v;
  const diff = (Math.abs(pa.v - pb.v) / Math.max(pa.v, pb.v)) * 100;
  const theta = (aWin ? -1 : 1) * clamp(diff * 0.6, 2.5, 12);
  const diffPct = Math.round(diff);
  const unitPhrase = unitPhraseFor(pa.base, fr);
  const text = fr
    ? `${aWin ? "A" : "B"} est ${diffPct} % moins cher ${unitPhrase}.`
    : `${aWin ? "A" : "B"} is ${diffPct}% cheaper ${unitPhrase}.`;
  return { pa, pb, verdict: { theta, winner: aWin ? "a" : "b", diffPct, text } };
}

/** Formats concise unit-price label (`"4,98 €/kg"` FR / `"$0.70/oz"` EN). */
export function formatPerUnit(val: { readonly v: number; readonly base: string } | null, currency: CurrencyCode = "EUR", lang: Lang = "fr"): string {
  if (!val) return "—";
  const unit = val.base === "pièce" && lang === "en" ? "unit" : val.base;
  return `${formatMoney(val.v, currency, lang)}/${unit}`;
}

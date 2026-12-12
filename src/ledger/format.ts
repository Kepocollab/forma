import type { ContextLang } from "@/context/types";
import type { LedgerView } from "./model";

const prices = new Map<string, Intl.NumberFormat>();
const months = new Map<string, Intl.DateTimeFormat>();

type Unit = Pick<LedgerView, "lang" | "currency">;

function priceFormat(view: Unit, decimals: number, signed: boolean) {
  const locale = view.lang === "fr" ? "fr-FR" : "en-US";
  const key = `${locale}:${view.currency}:${decimals}:${signed}`;
  let formatter = prices.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      ...(view.currency ? { style: "currency", currency: view.currency } : {}),
      minimumFractionDigits: decimals, maximumFractionDigits: decimals,
      signDisplay: signed ? "exceptZero" : "auto",
    });
    if (prices.size >= 32) prices.clear();
    prices.set(key, formatter);
  }
  return formatter;
}

export function money(cents: number, view: Unit, signed = false) {
  return priceFormat(view, cents % 100 ? 2 : 0, signed).format(cents / 100);
}

/** The symbol money() would render for this currency, for compact input suffixes. */
export function currencySymbol(view: Unit) {
  if (!view.currency) return "";
  const part = priceFormat(view, 0, false).formatToParts(0).find((p) => p.type === "currency");
  return part?.value ?? view.currency;
}

export function monthLabel(month: string, lang: ContextLang, short = false) {
  const date = new Date(`${month}-01T00:00:00Z`);
  const locale = lang === "fr" ? "fr-FR" : "en-US";
  const key = `${locale}:${short}`;
  let formatter = months.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      timeZone: "UTC", month: short ? "short" : "long", year: "numeric",
    });
    months.set(key, formatter);
  }
  const label = Number.isNaN(date.getTime()) ? "Invalid Date" : formatter.format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

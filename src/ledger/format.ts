import type { ContextLang } from "@/context/types";
import type { LedgerView } from "./model";

export function money(cents: number, view: Pick<LedgerView, "lang" | "currency">, signed = false) {
  const locale = view.lang === "fr" ? "fr-FR" : "en-US";
  const decimals = cents % 100 ? 2 : 0;
  return new Intl.NumberFormat(locale, {
    ...(view.currency ? { style: "currency", currency: view.currency } : {}),
    minimumFractionDigits: decimals, maximumFractionDigits: decimals,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(cents / 100);
}

/** The symbol money() would render for this currency, for compact input suffixes. */
export function currencySymbol(view: Pick<LedgerView, "lang" | "currency">) {
  if (!view.currency) return "";
  const part = new Intl.NumberFormat(view.lang === "fr" ? "fr-FR" : "en-US", {
    style: "currency", currency: view.currency,
  }).formatToParts(0).find((p) => p.type === "currency");
  return part?.value ?? view.currency;
}

export function monthLabel(month: string, lang: ContextLang, short = false) {
  const date = new Date(`${month}-01T00:00:00Z`);
  const label = date.toLocaleString(lang === "fr" ? "fr-FR" : "en-US", {
    timeZone: "UTC", month: short ? "short" : "long", year: "numeric",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

import type { ContextLang } from "@/context/types";

const currencyToken = /[€£$]|\b(?:eur|usd|gbp|chf|cad|aud|nzd|sek|nok|dkk|pln|czk|inr|brl|mxn|sgd|hkd|zar)\b/gi;
export function currencies(raw: string): string[] {
  return (raw.match(currencyToken) ?? []).map(token =>
    token === "€" ? "EUR" : token === "£" ? "GBP" : token === "$" ? "$" : token.toUpperCase());
}

export function onlyCurrency(tokens: Set<string>): string | null {
  const unique = new Set(tokens);
  if (unique.has("$")) {
    unique.delete("$");
    if (![...unique].some(unit => /^(USD|AUD|CAD|NZD|SGD|HKD|MXN)$/.test(unit))) unique.add("USD");
  }
  return unique.size > 1 ? null : [...unique][0] ?? "";
}

/** Validate grouping and decimals ahead of conversion, never round or use a floating-point sum. */
export function exactCents(raw: string, lang?: ContextLang): number | null {
  const clean = raw.replace(currencyToken, "").replace(/\u2212/g, "-").trim();
  const normalized = clean.replace(/^\((.+)\)$/, "-$1").replace(/^([+-])\s+/, "$1");
  const digits = normalized.replace(/^[+-]/, "");
  if ((lang === "fr" && /^\d{1,3},\d{3}$/.test(digits)) || (lang === "en" && /^\d{1,3}\.\d{3}$/.test(digits))) return null;
  const sign = normalized.startsWith("-") ? -1 : 1;
  const parts = /^(\d{1,3}(?:[ \u00a0\u202f']\d{3})+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+|\d+)(?:([.,])(\d{1,2}))?$/.exec(digits);
  const whole = parts?.[1];
  if (!whole || (parts?.[2] && whole.includes(parts[2]))) return null;
  const amount = Number(whole.replace(/\D/g, "") + (parts?.[3] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(amount) && amount <= 100_000_000_000 ? sign * amount : null;
}

export function dateOrder(rows: string[][], index: number, fallback: ContextLang): ContextLang | null {
  let order: ContextLang | undefined;
  for (const cells of rows) {
    const parts = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}/.exec(cells[index]?.trim() ?? "");
    if (!parts) continue;
    const next = Number(parts[1]) > 12 ? "fr" : Number(parts[2]) > 12 ? "en" : undefined;
    if (!next) continue;
    if (order && order !== next) return null;
    order = next;
  }
  return order ?? fallback;
}

export function postedDate(raw: string, lang: ContextLang) {
  const date = raw.trim().split(/[T ]/)[0] ?? "";
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(date);
  const local = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(date);
  if (!iso && !local) return null;
  const a = Number(local?.[1]), b = Number(local?.[2]);
  const us = lang === "en";
  const y = Number(iso?.[1] ?? local?.[3]);
  const m = Number(iso?.[2] ?? (us ? a : b));
  const d = Number(iso?.[3] ?? (us ? b : a));
  if (y < 1000 || m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

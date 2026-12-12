import { defineFunction } from "@openuidev/react-lang";
import { z } from "zod";

/** Formats integer cents cleanly without floating-point drift (FR: "1 135,50 €", EN: "$1,135.50"). */
export function formatCentsValue(cents: number, symbol = "€"): string {
  if (!Number.isFinite(cents)) return "—";
  const rounded = Math.round(cents);
  const neg = rounded < 0;
  const abs = Math.abs(rounded);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const isEuro = symbol === "€" || symbol.toUpperCase() === "EUR";
  if (isEuro) {
    const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
    const body = frac === 0 ? grouped : `${grouped},${String(frac).padStart(2, "0")}`;
    return `${neg ? "-" : ""}${body}\u00a0€`;
  }
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const body = frac === 0 ? grouped : `${grouped}.${String(frac).padStart(2, "0")}`;
  return `${neg ? "-" : ""}${symbol}${body}`;
}

export const FormatCents = defineFunction({
  name: "FormatCents",
  description: 'Format an integer amount in cents as currency (e.g. 113550, "€" -> "1 135,50 €").',
  params: z.object({ cents: z.number(), symbol: z.string().optional() }),
  returns: z.string(),
  fn: ({ cents, symbol }) => formatCentsValue(cents, symbol && symbol.length > 0 ? symbol : "€"),
});

export const SumCents = defineFunction({
  name: "SumCents",
  description: "Sum integer cent values accurately. Negative sentinel values (< 0) indicate missing data and yield -1.",
  params: z.object({ parts: z.array(z.number()) }),
  returns: z.number(),
  fn: ({ parts }) => {
    if (!Array.isArray(parts) || parts.length === 0) return -1;
    let total = 0;
    for (const value of parts) {
      if (!Number.isFinite(value) || value < 0) return -1;
      total += Math.round(value);
    }
    return total;
  },
});

function eligibleQuotes(
  names: readonly string[],
  totals: readonly number[],
  delays: readonly number[],
  maxDays: number,
  filterEnabled: boolean,
  strict = false,
  budget = -1,
): Array<{ name: string; total: number; delay: number }> {
  const limit = Number.isFinite(maxDays) ? maxDays : Number.POSITIVE_INFINITY;
  const out: Array<{ name: string; total: number; delay: number }> = [];
  const count = Math.min(names.length, totals.length, delays.length);
  for (let i = 0; i < count; i += 1) {
    const total = totals[i];
    const delay = delays[i];
    if (total === undefined || !Number.isFinite(total) || total < 0) continue;
    if (budget >= 0 && total > budget) continue;
    if (filterEnabled && (delay === undefined || !Number.isFinite(delay) || delay < 0 || delay > limit || (strict && delay === limit))) continue;
    out.push({ name: names[i] ?? "", total: Math.round(total), delay: delay == null || delay < 0 ? Infinity : delay });
  }
  return out.sort((a, b) => a.total - b.total || a.delay - b.delay);
}

export const QuoteWinner = defineFunction({
  name: "QuoteWinner",
  description: 'Return the cheapest eligible offer name given integer-cent totals, delivery delays in days, maxDays limit and filterEnabled boolean. Returns "Aucun" (or noneLabel) when none fits.',
  params: z.object({
    names: z.array(z.string()),
    totalsCents: z.array(z.number()),
    delays: z.array(z.number()),
    maxDays: z.number(),
    filterEnabled: z.boolean().optional(),
    noneLabel: z.string().optional(),
    strict: z.boolean().optional(), budgetCents: z.number().optional(), tieLabel: z.string().optional(),
  }),
  returns: z.string(),
  fn: ({ names, totalsCents, delays, maxDays, filterEnabled, noneLabel, strict, budgetCents, tieLabel }) => {
    const [best, next] = eligibleQuotes(names, totalsCents, delays, maxDays, filterEnabled !== false, strict, budgetCents);
    if (best && next && best.total === next.total && best.delay === next.delay) return tieLabel ?? "Tied";
    return best ? best.name : (noneLabel || "Aucun");
  },
});

export const QuoteBestTotal = defineFunction({
  name: "QuoteBestTotal",
  description: "Format the cheapest eligible offer total in cents, or an em dash when no offer fits the delivery filter.",
  params: z.object({
    totalsCents: z.array(z.number()),
    delays: z.array(z.number()),
    maxDays: z.number(),
    filterEnabled: z.boolean().optional(),
    symbol: z.string().optional(),
    strict: z.boolean().optional(), budgetCents: z.number().optional(),
  }),
  returns: z.string(),
  fn: ({ totalsCents, delays, maxDays, filterEnabled, symbol, strict, budgetCents }) => {
    const names = totalsCents.map((_, idx) => String(idx));
    const best = eligibleQuotes(names, totalsCents, delays, maxDays, filterEnabled !== false, strict, budgetCents)[0];
    return best ? formatCentsValue(best.total, symbol || "€") : "—";
  },
});

export const QuoteGap = defineFunction({
  name: "QuoteGap",
  description: "Format the savings gap between the cheapest and second-cheapest eligible offers, or an em dash when fewer than two qualify.",
  params: z.object({
    totalsCents: z.array(z.number()),
    delays: z.array(z.number()),
    maxDays: z.number(),
    filterEnabled: z.boolean().optional(),
    symbol: z.string().optional(),
    strict: z.boolean().optional(), budgetCents: z.number().optional(),
  }),
  returns: z.string(),
  fn: ({ totalsCents, delays, maxDays, filterEnabled, symbol, strict, budgetCents }) => {
    const names = totalsCents.map((_, idx) => String(idx));
    const sorted = eligibleQuotes(names, totalsCents, delays, maxDays, filterEnabled !== false, strict, budgetCents);
    if (sorted.length < 2 || sorted[0]!.total === sorted[1]!.total && sorted[0]!.delay === sorted[1]!.delay) return "—";
    const diff = sorted[1]!.total - sorted[0]!.total;
    return formatCentsValue(diff, symbol || "€");
  },
});

export const SumMinutes = defineFunction({
  name: "SumMinutes",
  description: "Sum minutes for items whose boolean doneFlags are true.",
  params: z.object({ durations: z.array(z.number()), doneFlags: z.array(z.boolean()) }),
  returns: z.number(),
  fn: ({ durations, doneFlags }) => {
    let total = 0;
    const count = Math.min(durations.length, doneFlags.length);
    for (let i = 0; i < count; i += 1) {
      const mins = durations[i] ?? 0;
      if (doneFlags[i] === true && Number.isFinite(mins) && mins > 0) total += Math.round(mins);
    }
    return total;
  },
});

export const RemainingMinutes = defineFunction({
  name: "RemainingMinutes",
  description: "Sum remaining minutes for items whose boolean doneFlags are false.",
  params: z.object({ durations: z.array(z.number()), doneFlags: z.array(z.boolean()) }),
  returns: z.number(),
  fn: ({ durations, doneFlags }) => {
    let total = 0;
    const count = Math.min(durations.length, doneFlags.length);
    for (let i = 0; i < count; i += 1) {
      const mins = durations[i] ?? 0;
      if (doneFlags[i] !== true && Number.isFinite(mins) && mins > 0) total += Math.round(mins);
    }
    return total;
  },
});

export const FormatMinutes = defineFunction({
  name: "FormatMinutes",
  description: 'Format an integer number of minutes cleanly (e.g. 50 -> "50 min", 0 -> "0 min").',
  params: z.object({ minutes: z.number() }),
  returns: z.string(),
  fn: ({ minutes }) => `${Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0} min`,
});

import { defineFunction } from "@openuidev/react-lang";
import { z } from "zod";
import { groupDigits } from "./format";

/**
 * Custom pure `@Functions` for Forma surfaces. They run in the browser, take
 * positional arguments in schema key order, and never touch state or the clock.
 */

export const FormatCurrency = defineFunction({
  name: "FormatCurrency",
  description:
    'Format a rounded amount as currency with thousands separators, e.g. "$18,420". symbol defaults to "$".',
  params: z.object({ amount: z.number(), symbol: z.string().optional() }),
  returns: z.string(),
  fn: ({ amount, symbol }) => {
    const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
    const sign = safe < 0 ? "-" : "";
    const prefix = symbol && symbol.length > 0 ? symbol : "$";
    return `${sign}${prefix}${groupDigits(safe)}`;
  },
});

export const Percent = defineFunction({
  name: "Percent",
  description: 'Format part / total as a whole percentage, e.g. "28%". Returns "0%" when total is 0 or less.',
  params: z.object({ part: z.number(), total: z.number() }),
  returns: z.string(),
  fn: ({ part, total }) => {
    if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return "0%";
    return `${Math.round((part / total) * 100)}%`;
  },
});

export const CompoundTotal = defineFunction({
  name: "CompoundTotal",
  description:
    "Future value of a monthly contribution compounded monthly at annualRatePct, rounded to a whole number of currency units. months is a whole count of months.",
  params: z.object({ monthly: z.number(), annualRatePct: z.number(), months: z.number() }),
  returns: z.number(),
  fn: ({ monthly, annualRatePct, months }) => {
    if (!Number.isFinite(monthly) || !Number.isFinite(annualRatePct) || !Number.isFinite(months)) return 0;
    const count = Math.max(0, Math.floor(months));
    if (count === 0) return 0;
    const rate = annualRatePct / 100 / 12;
    const total =
      rate === 0 ? monthly * count : monthly * ((Math.pow(1 + rate, count) - 1) / rate);
    return Number.isFinite(total) ? Math.round(total) : 0;
  },
});

export const MonthlyAmount = defineFunction({
  name: "MonthlyAmount",
  description: "Round a percentage of an income to a whole currency amount, e.g. @MonthlyAmount(8200, 16) -> 1312.",
  params: z.object({ income: z.number(), pct: z.number() }),
  returns: z.number(),
  fn: ({ income, pct }) => {
    if (!Number.isFinite(income) || !Number.isFinite(pct)) return 0;
    return Math.round((income * pct) / 100);
  },
});

export const HoursPerDay = defineFunction({
  name: "HoursPerDay",
  description: 'Spread weekly hours over days and format one decimal, e.g. "4.4 h/day". Returns "0 h/day" when days is 0.',
  params: z.object({ weeklyHours: z.number(), days: z.number() }),
  returns: z.string(),
  fn: ({ weeklyHours, days }) => {
    if (!Number.isFinite(weeklyHours) || !Number.isFinite(days) || days <= 0) return "0 h/day";
    return `${(weeklyHours / days).toFixed(1)} h/day`;
  },
});

function sampleStepCount(months: number): number {
  const count = Math.max(0, Math.floor(months));
  return count <= 1 ? 1 : Math.min(count, 24);
}

export const CompoundSeries = defineFunction({
  name: "CompoundSeries",
  description:
    "Sampled monthly compound-growth curve from month 0 to months, ending at CompoundTotal(monthly, annualRatePct, months).",
  params: z.object({ monthly: z.number(), annualRatePct: z.number(), months: z.number() }),
  returns: z.array(z.number()),
  fn: ({ monthly, annualRatePct, months }) => {
    if (!Number.isFinite(monthly) || !Number.isFinite(annualRatePct) || !Number.isFinite(months)) {
      return [0];
    }
    const count = Math.max(0, Math.floor(months));
    if (count === 0) return [0];
    const steps = sampleStepCount(count);
    const rate = annualRatePct / 100 / 12;
    const series: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const m = (count * i) / steps;
      const value = rate === 0 ? monthly * m : monthly * ((Math.pow(1 + rate, m) - 1) / rate);
      series.push(Number.isFinite(value) ? Math.round(value) : 0);
    }
    return series;
  },
});

export const LinearSeries = defineFunction({
  name: "LinearSeries",
  description:
    "Sampled principal-only cumulative contribution curve matching CompoundSeries sample count across months.",
  params: z.object({ monthly: z.number(), months: z.number() }),
  returns: z.array(z.number()),
  fn: ({ monthly, months }) => {
    if (!Number.isFinite(monthly) || !Number.isFinite(months)) return [0];
    const count = Math.max(0, Math.floor(months));
    if (count === 0) return [0];
    const steps = sampleStepCount(count);
    const series: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const m = (count * i) / steps;
      const value = monthly * m;
      series.push(Number.isFinite(value) ? Math.round(value) : 0);
    }
    return series;
  },
});

export const OffsetSeries = defineFunction({
  name: "OffsetSeries",
  description: "Add a numeric starting offset (such as closing costs or initial capital) to every point in a numeric series.",
  params: z.object({ points: z.array(z.number()), offset: z.number() }),
  returns: z.array(z.number()),
  fn: ({ points, offset }) => {
    const shift = Number.isFinite(offset) ? Math.round(offset) : 0;
    return (Array.isArray(points) ? points : []).map((v) => Math.round((Number.isFinite(v) ? v : 0) + shift));
  },
});

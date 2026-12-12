import { formatCentsValue } from "@/openui/contextFunctions";

/** Same arithmetic as the reactive program, using saved inputs before defaults. */
export function subscriptionVerdict(
  scope: string,
  read: (names: string[], fallback: number) => number,
  money: (amount: number) => string,
  symbol: string,
) {
  const total = read(["monthlyBurn", "total", "monthly", "burn"], 420);
  const baseCents = Math.round(total * 100);
  const cap = Math.round(read(["cap", "limit", "target"], Number.NaN) * 100);
  const format = (cents: number) => cents % 100 ? formatCentsValue(cents, symbol) : money(cents / 100);
  const pct = read(["cutPct"], 0);
  const defaults = new Map([["Cloud", 35], ["Tools", 30], ["Media", 20], ["Other", 15]]);
  const part = defaults.get(scope);
  const share = part === undefined ? 100 : read(["s" + scope], part);
  const projected = Math.round(baseCents * (10000 - pct * share) / 10000);
  const numericValue = projected / 100;
  const pill = format(projected) + "/mo";
  const label = pct > 0 ? "Projected " + pill : pill;
  if (!Number.isFinite(cap)) return { pill, headline: label + " subscriptions", numericValue };
  const comparison = projected < cap ? "under " : projected === cap ? "at " : "";
  const headline = label + " · " + comparison + format(cap) + " cap";
  return { pill, headline, numericValue };
}

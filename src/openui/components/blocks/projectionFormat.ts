import { formatNumber } from "../../format";

export function breakEvenLabel(horizon: string, fraction: number, crossings: number): string {
  const marker = crossings > 1 ? "First break-even" : "Break-even";
  const years = /(\d+)\s*years?/i.exec(horizon)?.[1];
  if (years) return `${marker} · Yr ${(Number(years) * fraction).toFixed(1)}`;
  const months = /(\d+)\s*months?/i.exec(horizon)?.[1];
  if (months) return `${marker} · Mo ${Math.round(Number(months) * fraction)}`;
  return `${marker} · ${Math.round(fraction * 100)}%`;
}

/** Format compact Y-axis ticks ("48.2k", "50k") with trailing ".0" stripped. */
export function compactAmount(value: number, decimals = 1): string {
  const abs = Math.abs(value);
  const text =
    abs >= 1_000_000
      ? `${formatNumber(abs / 1_000_000, decimals)}M`
      : abs >= 1_000
        ? `${formatNumber(abs / 1_000, decimals)}k`
        : formatNumber(abs, decimals);
  return text.replace(/\.0+(?=[kM]?$)/, "");
}

/** Exact integer grouping or trimmed 2-decimal precision; rounds >=100 currency figures to clean whole units. */
export function preciseAmount(value: number, currency = false): string {
  const abs = Math.abs(value);
  const text = Number.isInteger(abs)
    ? formatNumber(abs)
    : currency && abs >= 100
      ? formatNumber(Math.round(abs))
      : formatNumber(abs, 2).replace(/0+$/, "").replace(/\.$/, "");
  return `${value < 0 ? "-" : ""}${text}`;
}

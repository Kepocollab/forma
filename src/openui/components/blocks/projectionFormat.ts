import { formatNumber } from "../../format";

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

/** Exact integer grouping or trimmed 2-decimal precision for hero readouts. */
export function preciseAmount(value: number): string {
  const abs = Math.abs(value);
  const text = Number.isInteger(abs)
    ? formatNumber(abs)
    : formatNumber(abs, 2).replace(/0+$/, "").replace(/\.$/, "");
  return `${value < 0 ? "-" : ""}${text}`;
}

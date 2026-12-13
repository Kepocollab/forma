import { formatNumber } from "../../format";

export type ProjectionLang = "fr" | "en";

export function parsePinnedBaseline(raw: unknown): number[] | null {
  const value =
    raw && typeof raw === "object" && !Array.isArray(raw) && "value" in raw
      ? (raw as { value: unknown }).value
      : raw;
  if (!Array.isArray(value) || value.length < 2) return null;
  return value.every((item) => typeof item === "number" && Number.isFinite(item)) ? value : null;
}

export function breakEvenLabel(
  horizon: string,
  fraction: number,
  crossings: number,
  lang: ProjectionLang = "en",
): string {
  const fr = lang === "fr";
  const marker = crossings > 1 ? (fr ? "Premier seuil" : "First break-even") : fr ? "Seuil" : "Break-even";
  const years = /(\d+)\s*(?:years?|ans?|ann[eé]es?)/i.exec(horizon)?.[1];
  if (years) return `${marker} · ${fr ? "An" : "Yr"} ${(Number(years) * fraction).toFixed(1)}`;
  const months = /(\d+)\s*(?:months?|mois)/i.exec(horizon)?.[1];
  if (months) return `${marker} · ${fr ? "Mois" : "Mo"} ${Math.round(Number(months) * fraction)}`;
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

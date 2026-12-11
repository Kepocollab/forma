/**
 * Pure, locale-stable number helpers shared by Forma's OpenUI components and
 * `@Functions`. Kept deterministic so streamed surfaces format the same on
 * every machine.
 */

/** Thousands-separated absolute integer: 18420 -> "18,420". */
export function groupDigits(value: number): string {
  const safe = Number.isFinite(value) ? Math.abs(Math.trunc(value)) : 0;
  return String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Grouped number with at most `decimals` fractional digits and a leading sign. */
export function formatNumber(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "0";
  const places = Math.max(0, Math.min(6, Math.trunc(decimals)));
  const rounded = Number(value.toFixed(places));
  const sign = rounded < 0 ? "-" : "";
  const [intPart = "0", fracPart] = Math.abs(rounded).toString().split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${grouped}${fracPart ? `.${fracPart}` : ""}`;
}

/** Keep a number inside an inclusive range; non-finite input falls back to `min`. */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

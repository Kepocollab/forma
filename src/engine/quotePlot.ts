import type { QuoteLimits } from "@/context/impact/quoteLimits";

type Arrival = { deliveryDays: number | null; unavailable?: boolean };
type Deadline = Pick<QuoteLimits, "filterDelay" | "strictDays" | "maxDays">;
export interface QuotePlot {
  type: "quotes";
  ceiling: number;
  boundary: number | null;
  title: string;
  unit: string;
  portion: string;
  rows: { days: number; chosen: boolean }[];
}

/** Only arrival days are public on the miniature. Don't carry a second supplier's details. */
export function quotePlot(offers: Arrival[], winner: Arrival | null, limits: Deadline, fr: boolean): QuotePlot | undefined {
  const known = offers.flatMap(offer => offer.deliveryDays == null || offer.unavailable ? []
    : [{ days: offer.deliveryDays, chosen: offer === winner }]).sort((a, b) => a.days - b.days);
  if (!known.length) return;
  const rows = known.slice(0, 5);
  const selected = known.find(row => row.chosen);
  if (selected && !rows.includes(selected)) rows[rows.length - 1] = selected;
  const boundary = limits.filterDelay ? limits.maxDays : null;
  const unit = fr ? "j" : "d";
  const title = boundary == null ? fr ? "Réception" : "Arrival"
    : `${fr ? "Limite" : "Limit"} ${limits.strictDays ? "<" : "≤"} ${boundary} ${unit}`;
  const portion = rows.length === offers.length ? "" : `${rows.length} ${fr ? "sur" : "of"} ${offers.length}`;
  return { type: "quotes", rows, unit, boundary, title, portion,
    ceiling: Math.max(1, boundary ?? 0, ...rows.map(row => row.days)) };
}

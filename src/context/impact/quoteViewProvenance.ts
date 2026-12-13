import type { ProvenanceEntry } from "@/context/types";
import { formatCentsValue } from "@/openui/contextFunctions";
import type { QuoteModel } from "./quoteModel";
import { rankingEntries, totalEntry } from "./quoteProvenance";

/**
 * Workspace values are mirrored synchronously; the source record can reach disk
 * later. Derive the calculation from the shown decision, not that older record.
 */
export function quoteViewProvenance(refId: string, model: QuoteModel, stored?: ProvenanceEntry): ProvenanceEntry | undefined {
  if (/^quotes:(?:winner|best|gap)$/.test(refId)) return rankingEntries(model).find(entry => entry.refId === refId);
  if (!stored) return undefined;
  const { table, book } = model;
  const money = (cents: number | null) => cents === null ? "—" : formatCentsValue(cents, book.currency);
  for (const offer of table.offers) {
    if (refId === `quotes:row:${offer.id}`) {
      const current = totalEntry(offer, book.currency);
      const originalValue = stored.originalValue ?? (stored.valueDisplay !== current.valueDisplay ? stored.valueDisplay : undefined);
      return { ...stored, ...current, originalValue };
    }
    const delay = refId === `quotes:delay:${offer.id}`;
    const cell = !delay && offer.cells.find(input => refId === `quotes:cell:${offer.id}:${input.col}`);
    if (!delay && !cell) continue;
    const valueDisplay = cell ? money(cell.cents) : offer.deliveryDays === null ? "—" : `${offer.deliveryDays} ${book.lang === "fr" ? "j" : "d"}`;
    if (stored.valueDisplay === valueDisplay) return stored;
    // An older record can prove only the earlier value. Without a matching
    // fact, never present any passage as evidence for the new number.
    return { refId, label: stored.label, valueDisplay, origin: "proposed", originalValue: stored.valueDisplay };
  }
  return undefined;
}

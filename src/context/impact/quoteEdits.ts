import type { ProvenanceEntry } from "@/context/types";
import { formatCentsValue } from "@/openui/contextFunctions";
import { detectBudget, detectDayLimit } from "./quoteLimits";
import { quoteSummary, readQuotes } from "./quoteModel";
import { rankingEntries, totalEntry } from "./quoteProvenance";
import { foldKey } from "@/plan/planTokens";

export function correctionEntries(code: string, state: Record<string, unknown>, changes: Record<string, number>, original: Record<string, ProvenanceEntry>) {
  const model = readQuotes(code, { ...state, ...changes });
  if (!model) return null;
  const { book, table } = model;
  const entries = rankingEntries(model);
  const fr = book.lang === "fr";
  for (const [i, offer] of table.offers.entries()) {
    const changed = (refId: string, valueDisplay: string, label: string) => {
      const entry = original[refId];
      entries.push({ ...entry, refId, label, valueDisplay, origin: "user", originalValue: entry?.originalValue ?? entry?.valueDisplay });
    };
    if (`$lead${i}` in changes) {
      changed(`quotes:delay:${offer.id}`, offer.deliveryDays === null ? "—" : `${offer.deliveryDays} ${fr ? "j" : "d"}`, `${offer.name} · ${fr ? "Réception" : "Arrival"}`);
    }
    let recalc = false;
    offer.cells.forEach((c, j) => {
      if (!(`$q${i}_${j}` in changes)) return;
      recalc = true;
      changed(`quotes:cell:${offer.id}:${c.col}`, c.cents === null ? "—" : formatCentsValue(c.cents, book.currency), `${offer.name} · ${c.header}`);
    });
    if (recalc) {
      const total = totalEntry(offer, book.currency);
      entries.push({ ...original[total.refId], ...total, originalValue: original[total.refId]?.valueDisplay });
    }
  }
  return { entries, fr };
}

/** A user's new constraint is separate from changes to the vendors' promises. */
export function parseLimitChange(prompt: string, state: Record<string, unknown>, code: string) {
  const model = readQuotes(code, state);
  if (!model) return null;
  const clean = foldKey(prompt);
  if (model.table.offers.some((o) => clean.includes(foldKey(o.name)))) return null;
  const changes: Record<string, unknown> = {};
  const limit = detectDayLimit(prompt);
  const budget = detectBudget(prompt, model.book.currency);
  if (/sans (?:limite de )?delai|no deadline|any time/.test(clean)) changes.$filterDelay = false;
  else if (limit) Object.assign(changes, { $filterDelay: true, $maxDays: limit.maxDays, $strictDays: limit.strictDays });
  if (/sans (?:limite de )?budget|no budget|remove budget/.test(clean)) changes.$budgetCents = -1;
  else if (budget >= 0) changes.$budgetCents = budget;
  if (!Object.keys(changes).length) return null;
  const next = readQuotes(code, { ...state, ...changes })!;
  return { changes, summary: quoteSummary(next), lang: model.book.lang };
}

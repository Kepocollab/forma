import type { ProvenanceEntry, VerifiedFact } from "@/context/types";
import { formatCentsValue } from "@/openui/contextFunctions";
import { quoteStatus, rankQuotes, type QuoteModel } from "./quoteModel";
import type { ParsedQuoteOffer } from "./quotesMath";

export function totalEntry(offer: ParsedQuoteOffer, symbol: string): ProvenanceEntry {
  return {
    refId: `quotes:row:${offer.id}`, label: offer.name, origin: "calculated",
    valueDisplay: offer.totalCents === null ? "—" : formatCentsValue(offer.totalCents, symbol),
    formula: offer.cells.map((c) => c.header).join(" + "),
    inputs: offer.cells.map((c) => ({
      label: c.header, value: c.cents === null ? "—" : formatCentsValue(c.cents, symbol), refId: `quotes:cell:${offer.id}:${c.col}`,
    })),
  };
}

export function rankingEntries({ limits, table, book }: QuoteModel): ProvenanceEntry[] {
  const fr = book.lang === "fr";
  const single = table.offers.length === 1 ? table.offers[0] : undefined;
  if (single) {
    const total = totalEntry(single, book.currency);
    return [{
      refId: "quotes:winner", label: fr ? "Offre reçue" : "Offer received", valueDisplay: single.name, origin: "observed",
      inputs: [{ label: single.name, value: total.valueDisplay, refId: total.refId }],
    }, { ...total, refId: "quotes:best", label: fr ? "Total de l’offre" : "Offer total" }];
  }
  const { winner, gapCents, tied } = rankQuotes(table.offers, limits);
  const none = tied.length ? fr ? "À égalité" : "Tied" : fr ? "Aucun" : "None";
  const money = (n: number | null | undefined) => n == null ? "—" : formatCentsValue(n, book.currency);
  const filter = [
    limits.filterDelay && `${limits.strictDays ? "<" : "≤"} ${limits.maxDays} ${fr ? "j" : "d"}`,
    limits.budgetCents >= 0 && `≤ ${money(limits.budgetCents)}`,
  ].filter(Boolean).join(" · ");
  const inputs = table.offers.map((o) => ({
    label: o.name, value: [money(o.totalCents), o.deliveryDays !== null && `${o.deliveryDays} ${fr ? "j" : "d"}`,
      (limits.filterDelay || o.unavailable || limits.budgetCents >= 0) && quoteStatus(o, limits, fr)].filter(Boolean).join(" · "),
    refId: `quotes:row:${o.id}`,
  }));
  const common = { origin: "calculated" as const, inputs, formula: [filter, "min(total)"].filter(Boolean).join(" → ") };
  return [
    { ...common, refId: "quotes:winner", label: fr ? "Meilleure offre" : "Best offer", valueDisplay: winner?.name ?? none },
    { ...common, refId: "quotes:best", label: fr ? "Meilleur total" : "Best total", valueDisplay: money(winner?.totalCents) },
    { ...common, refId: "quotes:gap", label: fr ? "Écart au 2e" : "Gap to 2nd", valueDisplay: money(gapCents),
      formula: fr ? "2e total admissible − 1er total" : "Second eligible total − first total" },
  ];
}

export function quoteSources(model: QuoteModel) {
  const { table, book } = model;
  const facts: VerifiedFact[] = [];
  const provenance: ProvenanceEntry[] = [];
  for (const offer of table.offers) {
    const sourceId = offer.sourceId ?? table.sourceId;
    const source = {
      sourceId, sourceTitle: table.sourceTitle, sourceKind: table.sourceKind ?? "csv",
      sourceVersion: table.sourceVersion, excerptId: offer.excerptId,
    };
    const excerptIds = [offer.excerptId ?? sourceId];
    const inputFactIds: string[] = [];
    for (const cell of offer.cells) {
      const id = `fact:quote:${offer.id}:${cell.col}`;
      const label = `${offer.name} · ${cell.header}`;
      const valueDisplay = cell.cents === null ? "—" : formatCentsValue(cell.cents, book.currency);
      facts.push({ id, key: `quote:${offer.id}:${cell.header}`, label, rawValue: cell.rawValue, normalizedValue: cell.cents, unit: "cents", origin: "observed", excerptIds });
      provenance.push({
        ...source, refId: `quotes:cell:${offer.id}:${cell.col}`, label, valueDisplay,
        origin: "observed", anchor: cell.anchor, quote: `${label} = ${cell.rawValue || "—"}`,
      });
      inputFactIds.push(id);
    }
    const label = `${offer.name} · ${book.lang === "fr" ? "Réception" : "Arrival"}`;
    const valueDisplay = offer.deliveryDays === null ? "—" : `${offer.deliveryDays} ${book.lang === "fr" ? "j" : "d"}`;
    facts.push({ id: `fact:quote:${offer.id}:delay`, key: `quote:${offer.id}:delay`, label, rawValue: valueDisplay, normalizedValue: offer.deliveryDays, unit: "days", origin: "observed", excerptIds });
    provenance.push({ ...source, refId: `quotes:delay:${offer.id}`, label, valueDisplay, origin: "observed", anchor: offer.deliveryAnchor, quote: `${label} = ${valueDisplay}` });
    const total = totalEntry(offer, book.currency);
    facts.push({ id: `fact:quote:${offer.id}:total`, key: `quote:${offer.id}:total`, label: `${offer.name} · Total`,
      rawValue: total.valueDisplay, normalizedValue: offer.totalCents, unit: "cents", origin: "calculated", excerptIds: [],
      formula: total.formula, inputFactIds });
    provenance.push({ ...source, ...total, anchor: offer.nameAnchor });
  }
  return { facts, provenance: [...provenance, ...rankingEntries(model)] };
}

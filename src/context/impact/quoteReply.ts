import { formatCentsValue } from "@/openui/contextFunctions";
import { dayWord, effectiveDays, unitFor } from "./quoteLimits";
import { rankQuotes, type QuoteModel } from "./quoteModel";
import type { ParsedQuoteOffer } from "./quotesMath";

export function decideQuote({ table, limits }: QuoteModel) {
  const rank = rankQuotes(table.offers, limits);
  const current = rank.winner;
  const target = current?.deliveryDays;
  const faster = target != null && target > 0
    ? rankQuotes(table.offers, { ...limits, filterDelay: true, strictDays: false, maxDays: target - 1 }).winner : null;
  const earlierDays = target != null && faster?.deliveryDays != null ? target - faster.deliveryDays : 0;
  const extra = current?.totalCents != null && faster?.totalCents != null ? faster.totalCents - current.totalCents : null;
  const missing = table.offers.filter((offer) => !offer.unavailable &&
    (limits.budgetCents < 0 || offer.totalCents == null || offer.totalCents <= limits.budgetCents) &&
    (!limits.filterDelay || offer.deliveryDays === null || offer.deliveryDays <= effectiveDays(limits)) &&
    (offer.totalCents === null || limits.filterDelay && offer.deliveryDays === null));
  return { ...rank, faster, earlierDays, extra, missing };
}

export function quoteTradeoff(model: QuoteModel) {
  const { book, limits, table } = model;
  const { winner, faster, extra, earlierDays, tied, missing, eligible } = decideQuote(model);
  const fr = book.lang === "fr";
  if (book.mixed) return fr ? "Plusieurs devises. Comparez les offres dans une seule devise." : "Use one currency to compare these offers.";
  if (tied.length) return tied.map((o) => o.name).join(" · ");
  if (faster && extra != null) {
    const cost = formatCentsValue(extra, book.currency);
    const time = `${earlierDays} ${unitFor(earlierDays, fr)}`;
    return fr ? `${faster.name} livre ${time} plus tôt pour ${cost} de plus.` : `${faster.name} arrives ${time} earlier for ${cost} more.`;
  }
  if (missing.length && (!winner || missing.some((o) => o.totalCents === null || o.totalCents < winner.totalCents!))) {
    const pending = missing.find((o) => o.totalCents === null || !winner || o.totalCents < winner.totalCents!)!;
    return pending.totalCents === null
      ? fr ? `Prix à confirmer chez ${pending.name}.` : `Confirm the price with ${pending.name}.`
      : fr ? `Réception à confirmer chez ${pending.name}.` : `Confirm arrival with ${pending.name}.`;
  }
  if (winner) {
    const n = eligible.length;
    return fr ? `${n} offre${n > 1 ? "s" : ""} sur ${table.offers.length} respecte${n > 1 ? "nt" : ""} tes critères.`
      : `${n} of ${table.offers.length} meet your requirements.`;
  }
  const earliest = table.offers.filter((o) => !o.unavailable && o.totalCents !== null && (limits.budgetCents < 0 || o.totalCents <= limits.budgetCents))
    .filter((o) => o.deliveryDays !== null).sort((a, b) => a.deliveryDays! - b.deliveryDays!)[0];
  if (earliest && limits.filterDelay) {
    return fr ? `Au plus tôt, ${earliest.name} livre en ${earliest.deliveryDays} j.` : `Earliest arrival in ${earliest.deliveryDays}d with ${earliest.name}.`;
  }
  return fr ? "Aucune offre ne remplit tous les critères." : "No offer meets all requirements.";
}

export interface Draft { key: string; vendor: string; text: string; edited: boolean }

function requestFor(offer: ParsedQuoteOffer, { book }: QuoteModel): string {
  const { shipping, subject, lang } = book;
  const fr = lang === "fr";
  const price = offer.totalCents === null ? "" : formatCentsValue(offer.totalCents, book.currency);
  const days = offer.deliveryDays;
  if (fr) {
    const item = subject ? ` des ${subject}` : "";
    const fees = shipping ? ", livraison comprise" : "";
    const arrival = days == null ? "le délai de réception" : `la réception${item} sous ${dayWord(days, fr)} ${unitFor(days, fr)}`;
    const total = price ? ` pour ${price} au total` : " et le prix total";
    return `Bonjour, pouvez-vous confirmer ${arrival}${days === null ? item : ""}${total}${fees} ?`;
  }
  const item = subject ? ` of the ${subject}` : "";
  const arrival = days === null ? `the delivery time${item}` : `delivery${item} within ${dayWord(days, fr)} ${unitFor(days, fr)}`;
  const total = price ? ` for a total of ${price}` : " and the total price";
  return `Hello, could you confirm ${arrival}${total}${shipping ? ", including shipping" : ""}?`;
}

export function quoteDraft(model: QuoteModel, vendorId?: string): Draft | null {
  const { winner, tied, missing, eligible } = decideQuote(model);
  const target = vendorId ? [...eligible, ...missing].find((o) => o.id === vendorId) : winner ?? (tied.length ? null : missing[0]);
  if (!target || model.book.mixed) return null;
  const text = requestFor(target, model);
  const key = JSON.stringify([target.id, target.totalCents, target.deliveryDays, model.book.currency, model.book.subject, model.book.shipping]);
  return { key, vendor: target.name, text, edited: false };
}

export function readDraft(value: string, current: Draft | null): Draft & { stale: boolean } {
  if (value) {
    try {
      const obj: Partial<Draft> = JSON.parse(value);
      if (obj.edited === true && typeof obj.text === "string" && typeof obj.key === "string" && typeof obj.vendor === "string") {
        return { ...obj, key: obj.key, vendor: obj.vendor, text: obj.text, edited: true, stale: obj.key !== current?.key };
      }
    } catch { /* An incomplete streamed draft falls back to the current facts. */ }
  }
  return { ...(current ?? { key: "", text: "", vendor: "", edited: false }), stale: false };
}

import type { ContextLang, ProvenanceEntry, VerifiedFact } from "@/context/types";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { initialLimits, limitState, quoteSubject, type QuoteLimits } from "./quoteLimits";
import type { ParsedQuotesTable } from "./quotesMath";
import { makeBook } from "./quoteModel";
import { quoteSources } from "./quoteProvenance";

export interface QuotesSurfaceResult {
  code: string;
  initialState: Record<string, unknown>;
  title: string;
  lang: ContextLang;
  table: ParsedQuotesTable;
  facts: VerifiedFact[];
  provenance: ProvenanceEntry[];
}

const q = (s: string) => JSON.stringify(s);
const list = (items: string[]) => `[${items.join(", ")}]`;

/** The program contains only selected facts. All eligibility inputs are live OpenUI bindings. */
export function buildQuotesSurface(params: {
  table: ParsedQuotesTable; prompt?: string; lang: ContextLang; limits?: QuoteLimits; subject?: string; reply?: string;
}): QuotesSurfaceResult {
  const { table, prompt = "", lang, reply = "" } = params;
  const fr = lang === "fr";
  const limits = params.limits ?? initialLimits(table.offers, prompt, table.currency);
  const book = makeBook(table, lang, params.subject ?? quoteSubject(prompt));
  const single = table.offers.length === 1;
  const title = book.subject ? `${fr ? "Devis" : "Quotes"} · ${book.subject}`
    : single ? fr ? "Devis reçu" : "Received quote" : fr ? "Comparatif devis" : "Quote comparison";
  const bestLabel = single ? fr ? "Admissibilité de l’offre" : "Offer eligibility" : fr ? "Meilleure offre" : "Best offer";
  const initialState: Record<string, unknown> = {
    ...limitState(limits), $quoteBook: JSON.stringify(book), $quoteReply: reply,
  };
  const names = list(table.offers.map((o) => q(o.name)));
  const prices: string[] = [];
  const delays = list(table.offers.map((offer, i) => {
    const key = `$lead${i}`;
    initialState[key] = offer.deliveryDays ?? -1;
    return key;
  }));
  const totals = list(table.offers.map((offer, i) => {
    const parts = offer.cells.map((cell, c) => {
      const key = `$q${i}_${c}`;
      initialState[key] = cell.cents ?? -1;
      prices.push(key);
      return key;
    });
    return offer.unavailable || book.mixed ? "-1" : `@SumCents(${list(parts)})`;
  }));
  const args = `${totals}, ${delays}, $maxDays, $filterDelay`;
  const winner = `@QuoteWinner(${names}, ${args}, ${q(fr ? "Aucun" : "None")}, $strictDays, $budgetCents, ${q(fr ? "À égalité" : "Tied")})`;
  const gap = `@QuoteGap(${args}, ${q(table.currency)}, $strictDays, $budgetCents)`;
  const code = [
    ...Object.entries(initialState).map(([k, v]) => `${k} = ${JSON.stringify(k === "$quoteReply" ? "" : v)}`),
    "root = Surface([decision])",
    `decision = QuoteDecision($quoteBook, ${list(prices)}, ${delays}, $filterDelay, $maxDays, $strictDays, $budgetCents, $quoteReply, best, gap)`,
    `best = MetricTile(${q(bestLabel)}, ${winner}, null, "neutral", "quotes:winner")`,
    `gap = MetricTile(${q(fr ? "Écart au 2e" : "Gap to 2nd")}, ${gap}, null, "neutral", "quotes:gap")`,
  ].join("\n");
  const check = validateOpenUiProgram(code);
  if (!check.ok) throw new Error(`Invalid quote program · ${check.errors.join("; ")}`);
  return { code, initialState, title, lang, table, ...quoteSources({ table, book, limits, reply }) };
}

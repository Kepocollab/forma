import { z } from "zod";
import type { ContextLang, SourceAnchor } from "@/context/types";
import { formatCentsValue } from "@/openui/contextFunctions";
import { readStateDecls } from "@/plan/planCode";
import { effectiveDays, type QuoteLimits } from "./quoteLimits";
import { computeQuotesRanking, sumQuoteCells, type ParsedQuoteOffer, type ParsedQuotesTable } from "./quotesMath";

const bookSchema = z.object({
  lang: z.enum(["fr", "en"]), subject: z.string().max(85), currency: z.string().max(5), sourceId: z.string(),
  mixed: z.boolean(), shipping: z.boolean(),
  columns: z.array(z.object({ col: z.number(), header: z.string() })).min(1).max(30),
  offers: z.array(z.object({
    id: z.string(), name: z.string(), sourceId: z.string().optional(), excerptId: z.string().optional(),
    unavailable: z.boolean().optional(), dispatchOnly: z.boolean().optional(),
  })).min(1).max(100),
});
export type QuoteBook = z.infer<typeof bookSchema>;
export interface QuoteModel {
  book: QuoteBook;
  table: ParsedQuotesTable;
  limits: QuoteLimits;
  reply: string;
}

export function makeBook(table: ParsedQuotesTable, lang: ContextLang, subject: string): QuoteBook {
  return {
    lang, subject, currency: table.currency, sourceId: table.sourceId, mixed: Boolean(table.mixedCurrency),
    shipping: table.costColumns.some((c) => /livraison|port\b|delivery|transport|shipping|freight|expédition/i.test(c.header)),
    columns: table.costColumns,
    offers: table.offers.map(({ id, name, unavailable, dispatchOnly, sourceId, excerptId }) =>
      ({ id, name, unavailable, dispatchOnly, sourceId, excerptId })),
  };
}

export function decodeBook(text: unknown): QuoteBook | null {
  if (typeof text !== "string" || text.length > 200000) return null;
  try {
    const result = bookSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch { return null; }
}

const valid = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** Rebuild the comparison using only selected, normalized values. Raw attachments are optional. */
export function bookTable(book: QuoteBook, get: (name: string) => unknown): ParsedQuotesTable {
  const offers: ParsedQuoteOffer[] = book.offers.map((row, i) => {
    const anchor = (col: number, header: string, rawValue: string): SourceAnchor => ({ kind: "csv", row: i, col, header, rawValue });
    const cells = book.columns.map(({ col, header }, c) => {
      const cents = valid(get(`$q${i}_${c}`));
      const rawValue = cents === null ? "" : formatCentsValue(cents, book.currency);
      return { col, header, cents, rawValue, anchor: anchor(col, header, rawValue) };
    });
    const deliveryDays = valid(get(`$lead${i}`));
    return {
      ...row, cells, rowIndex: i, nameAnchor: anchor(0, "", row.name), deliveryDays,
      totalCents: book.mixed ? null : sumQuoteCells(cells),
    };
  });
  return { sourceId: book.sourceId, sourceVersion: 1, sourceTitle: "", vendorHeader: "", currency: book.currency,
    mixedCurrency: book.mixed, costColumns: book.columns, offers };
}

export function readQuotes(code: string, state: Record<string, unknown> = {}): QuoteModel | null {
  if (!code.includes("QuoteDecision(")) return null;
  const decls = readStateDecls(code);
  const get = (key: string) => state[key] ?? decls.get(key);
  const book = decodeBook(get("$quoteBook"));
  if (!book) return null;
  const limits: QuoteLimits = {
    maxDays: valid(get("$maxDays")) ?? 0, filterDelay: get("$filterDelay") === true,
    strictDays: get("$strictDays") === true, budgetCents: valid(get("$budgetCents")) ?? -1,
  };
  return { book, limits, table: bookTable(book, get), reply: String(get("$quoteReply") ?? "") };
}

export function rankQuotes(offers: ParsedQuoteOffer[], limits: QuoteLimits) {
  return computeQuotesRanking(offers, limits.filterDelay, limits.maxDays, limits.strictDays, limits.budgetCents);
}

export function quoteStatus(o: ParsedQuoteOffer, limits: QuoteLimits, fr: boolean): string {
  if (o.unavailable) return fr ? "Indisponible" : "Unavailable";
  if (o.totalCents === null) return fr ? "Prix à confirmer" : "Price unknown";
  if (limits.budgetCents >= 0 && o.totalCents > limits.budgetCents) return fr ? "Hors budget" : "Over budget";
  if (o.deliveryDays === null) return o.dispatchOnly || limits.filterDelay ? fr ? "Réception à confirmer" : "Arrival unknown" : "—";
  const late = o.deliveryDays - effectiveDays(limits);
  if (limits.filterDelay && late > 0) return fr ? `${late} j de retard` : `${late}d late`;
  return fr ? "Dans les délais" : "On time";
}

export function quoteSummary(model: QuoteModel): string {
  const { book, limits, table } = model;
  const fr = book.lang === "fr";
  const { winner, tied } = rankQuotes(table.offers, limits);
  const delay = limits.filterDelay ? `${limits.strictDays ? "<" : "≤"} ${limits.maxDays} ${fr ? "j" : "d"}` : "";
  const budget = limits.budgetCents >= 0 ? `≤ ${formatCentsValue(limits.budgetCents, book.currency)}` : "";
  const outcome = winner ? [winner.name, formatCentsValue(winner.totalCents!, book.currency),
    winner.deliveryDays !== null ? `${winner.deliveryDays} ${fr ? "j" : "d"}` : ""].filter(Boolean).join(" · ")
    : tied.length ? `${fr ? "À égalité" : "Tied"} · ${tied.map((o) => o.name).join(" / ")}`
    : fr ? "Aucune offre confirmée" : "No confirmed offer";
  return [outcome, delay, budget].filter(Boolean).join(" · ");
}

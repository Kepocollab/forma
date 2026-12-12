import type { ContextLang, SourceAnchor } from "@/context/types";
import { slugId } from "@/plan/planNames";
import { foldKey } from "@/plan/planTokens";

export interface ParsedQuoteCell {
  col: number;
  header: string;
  rawValue: string;
  cents: number | null;
  anchor: SourceAnchor;
}

export interface ParsedQuoteOffer {
  id: string;
  name: string;
  rowIndex: number;
  nameAnchor: SourceAnchor;
  cells: ParsedQuoteCell[];
  totalCents: number | null;
  deliveryDays: number | null;
  deliveryAnchor?: SourceAnchor;
}

export interface ParsedQuotesTable {
  sourceId: string;
  sourceTitle: string;
  sourceVersion: number;
  currency: string;
  vendorHeader: string;
  costColumns: Array<{ col: number; header: string }>;
  delayColumn?: { col: number; header: string };
  offers: ParsedQuoteOffer[];
}

export interface QuotesRanking {
  winner: ParsedQuoteOffer | null;
  runnerUp: ParsedQuoteOffer | null;
  gapCents: number | null;
  eligible: ParsedQuoteOffer[];
}

const DELAY_HEADER_RE = /\b(delai|delay|lead|livraison\s*\(j|jours?|days?|duree|duration|temps)\b/i;
const COST_HEADER_RE = /\b(frais|cout|prix|tarif|montant|base|setup|install|fee|cost|price|shipping|delivery\s+fee|materiel|licence|license|support|maintenance|livraison)\b/i;
const TOTAL_HEADER_RE = /\b(total|somme|sum|grand\s+total)\b/i;
const VENDOR_HEADER_RE = /\b(fournisseur|offre|prestataire|vendeur|vendor|offer|provider|supplier|company|nom|name)\b/i;
const CURRENCY_RE = /(€|EUR|\$|USD|£|GBP)/i;

/** Parses a numeric/money cell strictly into integer cents (no float drift). Missing or non-numeric returns null. */
export function parseCentsStrict(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || /^[-—–?]+$/.test(trimmed) || /^(?:n\/?a|none|null|aucun|manquant)$/i.test(trimmed)) return null;
  const cleaned = trimmed.replace(/(?:EUR|USD|GBP|€|\$|£)/gi, "").replace(/[\s\u00a0\u202f']/g, "");
  if (!/\d/.test(cleaned)) return null;
  const negative = cleaned.startsWith("-");
  const unsigned = cleaned.replace(/^[+-]/, "");
  if (!/^[0-9.,]+$/.test(unsigned)) return null;

  const lastComma = unsigned.lastIndexOf(",");
  const lastDot = unsigned.lastIndexOf(".");
  let decimalPos = -1;
  if (lastComma >= 0 && lastDot >= 0) {
    decimalPos = Math.max(lastComma, lastDot);
  } else if (lastComma >= 0) {
    const tail = unsigned.length - lastComma - 1;
    if (tail >= 1 && tail <= 2) decimalPos = lastComma;
  } else if (lastDot >= 0) {
    const tail = unsigned.length - lastDot - 1;
    if (tail >= 1 && tail <= 2) decimalPos = lastDot;
  }

  let wholeStr = unsigned;
  let fracStr = "00";
  if (decimalPos >= 0) {
    wholeStr = unsigned.slice(0, decimalPos).replace(/[.,]/g, "");
    fracStr = unsigned.slice(decimalPos + 1).replace(/[.,]/g, "").slice(0, 2).padEnd(2, "0");
  } else {
    wholeStr = unsigned.replace(/[.,]/g, "");
  }
  if (!/^\d+$/.test(wholeStr || "0") || !/^\d{2}$/.test(fracStr)) return null;
  const cents = Number(wholeStr || "0") * 100 + Number(fracStr);
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}

/** Parses a delivery lead time in whole days ("5 j", "6 jours", "3 days", "4"). */
export function parseDelayDays(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || CURRENCY_RE.test(trimmed)) return null;
  const m = /^(\d+)(?:\s*(?:j|jours?|days?|d))?$/i.exec(trimmed);
  if (!m?.[1]) return null;
  const val = Number(m[1]);
  return Number.isInteger(val) && val >= 0 ? val : null;
}

function detectCurrency(headers: readonly string[], rows: readonly string[][], cols: readonly number[], fallback: ContextLang = "fr"): string {
  const sample = [
    ...cols.map((c) => headers[c] ?? ""),
    ...rows.slice(0, 12).flatMap((r) => cols.map((c) => r[c] ?? "")),
  ].join(" ");
  if (sample.includes("€") || /\bEUR\b/i.test(sample)) return "€";
  if (sample.includes("$") || /\bUSD\b/i.test(sample)) return "$";
  if (sample.includes("£") || /\bGBP\b/i.test(sample)) return "£";
  return fallback === "fr" ? "€" : "$";
}

function isDelayColumn(header: string, values: readonly string[]): boolean {
  const folded = foldKey(header);
  const nonEmpty = values.filter((v) => v.trim().length > 0);
  if (nonEmpty.length === 0) return false;
  if (nonEmpty.some((v) => CURRENCY_RE.test(v)) || CURRENCY_RE.test(header)) return false;
  if (/\b(frais|cout|prix|tarif|fee|cost|price|shipping)\b/i.test(folded)) return false;
  const allDelayLike = nonEmpty.every((v) => parseDelayDays(v) !== null);
  if (!allDelayLike) return false;
  if (DELAY_HEADER_RE.test(folded)) return true;
  return nonEmpty.every((v) => /\b(?:j|jours?|days?|d)\b/i.test(v));
}

function isNumericColumn(values: readonly string[]): boolean {
  const nonEmpty = values.filter((v) => v.trim().length > 0 && !/^[-—–?]+$/.test(v.trim()));
  if (nonEmpty.length === 0) return false;
  const numericCount = nonEmpty.filter((v) => parseCentsStrict(v) !== null).length;
  return numericCount >= Math.ceil(nonEmpty.length * 0.5);
}

/** Parses any CSV quote table using ONLY includedColumns and preserving pre-sort CSV anchors. */
export function parseQuotesTable(
  headers: string[],
  rows: string[][],
  includedColumns: number[],
  sourceId: string,
  sourceTitle: string,
  sourceVersion: number,
  lang: ContextLang = "fr",
): ParsedQuotesTable {
  const validCols = [...new Set(includedColumns.filter((c) => c >= 0 && c < headers.length))];
  const colValues = (col: number) => rows.map((r) => r[col] ?? "");

  let vendorCol = validCols.find((c) => VENDOR_HEADER_RE.test(foldKey(headers[c] ?? "")));
  if (vendorCol === undefined) {
    vendorCol = validCols.find((c) => !isNumericColumn(colValues(c))) ?? validCols[0] ?? 0;
  }

  let delayColumn: { col: number; header: string } | undefined;
  const costColumns: Array<{ col: number; header: string }> = [];
  const totalColumns: Array<{ col: number; header: string }> = [];

  for (const col of validCols) {
    if (col === vendorCol) continue;
    const header = (headers[col] ?? `Col ${col + 1}`).trim();
    const values = colValues(col);
    if (!delayColumn && isDelayColumn(header, values)) {
      delayColumn = { col, header };
      continue;
    }
    if (TOTAL_HEADER_RE.test(foldKey(header)) && isNumericColumn(values)) {
      totalColumns.push({ col, header });
      continue;
    }
    if (isNumericColumn(values) || COST_HEADER_RE.test(foldKey(header))) {
      costColumns.push({ col, header });
    }
  }
  if (costColumns.length === 0 && totalColumns.length > 0) costColumns.push(...totalColumns);

  const currency = detectCurrency(headers, rows, validCols, lang);
  const vendorHeader = (headers[vendorCol] ?? (lang === "fr" ? "Offre" : "Offer")).trim();
  const taken = new Set<string>();
  const offers: ParsedQuoteOffer[] = [];

  rows.forEach((row, rowIndex) => {
    const rawName = (row[vendorCol] ?? "").trim();
    if (!rawName) return;
    const id = slugId(rawName, taken);
    taken.add(id);
    const cells: ParsedQuoteCell[] = costColumns.map(({ col, header }) => {
      const rawValue = (row[col] ?? "").trim();
      return {
        col, header, rawValue, cents: parseCentsStrict(rawValue),
        anchor: { kind: "csv", row: rowIndex, col, header, rawValue },
      };
    });
    const hasMissing = cells.length === 0 || cells.some((c) => c.cents === null);
    const totalCents = hasMissing ? null : cells.reduce((sum, c) => sum + (c.cents ?? 0), 0);
    const rawDelay = delayColumn ? (row[delayColumn.col] ?? "").trim() : "";
    const deliveryDays = delayColumn ? parseDelayDays(rawDelay) : null;
    const deliveryAnchor: SourceAnchor | undefined = delayColumn
      ? { kind: "csv", row: rowIndex, col: delayColumn.col, header: delayColumn.header, rawValue: rawDelay }
      : undefined;

    offers.push({
      id, name: rawName, rowIndex,
      nameAnchor: { kind: "csv", row: rowIndex, col: vendorCol, header: vendorHeader, rawValue: rawName },
      cells, totalCents, deliveryDays, ...(deliveryAnchor ? { deliveryAnchor } : {}),
    });
  });

  return { sourceId, sourceTitle, sourceVersion, currency, vendorHeader, costColumns, ...(delayColumn ? { delayColumn } : {}), offers };
}

/** Deterministic integer-cent ranking under optional delivery-day ceiling. Incomplete offers (null) never win. */
export function computeQuotesRanking(
  offers: readonly ParsedQuoteOffer[],
  filterDelay: boolean,
  maxDays: number | null,
): QuotesRanking {
  const limit = maxDays !== null && Number.isFinite(maxDays) ? maxDays : Number.POSITIVE_INFINITY;
  const eligible = offers
    .filter((offer) => {
      if (offer.totalCents === null) return false;
      if (filterDelay && (offer.deliveryDays === null || offer.deliveryDays > limit)) return false;
      return true;
    })
    .sort((a, b) => (a.totalCents ?? 0) - (b.totalCents ?? 0) || (a.deliveryDays ?? 999) - (b.deliveryDays ?? 999) || a.rowIndex - b.rowIndex);

  const winner = eligible[0] ?? null;
  const runnerUp = eligible[1] ?? null;
  const gapCents = winner && runnerUp && winner.totalCents !== null && runnerUp.totalCents !== null
    ? runnerUp.totalCents - winner.totalCents
    : null;
  return { winner, runnerUp, gapCents, eligible };
}

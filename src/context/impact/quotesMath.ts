import type { ContextLang, SourceAnchor, SourceKind } from "@/context/types";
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
  dispatchOnly?: boolean;
  unavailable?: boolean;
  excerptId?: string;
  sourceId?: string;
}

export interface ParsedQuotesTable {
  sourceId: string;
  sourceTitle: string;
  sourceVersion: number;
  sourceKind?: SourceKind;
  mixedCurrency?: boolean;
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
  tied: ParsedQuoteOffer[];
}

const DELAY_HEADER_RE = /\b(delais?|delay|lead|reception|delivery\s+time|livraison\s*\(j|jours?|days?|duree|duration|temps)\b/i;
const COST_HEADER_RE = /\b(frais|cout|prix|tarif|montant|base|setup|installation|install|fees?|cost|price|shipping|delivery|materiel|hardware|licence|license|support|maintenance|livraison|impression|printing|location|transport|assurance|taxes?)\b/i;
const TOTAL_HEADER_RE = /\b(total|somme|sum|grand\s+total)\b/i;
const VENDOR_HEADER_RE = /\b(fournisseur|offre|prestataire|vendeur|vendor|offer|provider|supplier|company|nom|name)\b/i;
const CURRENCY_RE = /€|\b(?:eur|usd|gbp)\b|\$|£/i;
const DISPATCH_RE = /\b(?:expedition|depart|ships?|shipping|dispatch|fabrication|production|processing)\b/;
const IGNORE_RE = /%|\b(?:quantite|qty|quantity|taux|rate|id|ref|stock|unites?|nombre|count|note|score|postcode|code|code postal|volume|km|distance|poids|weight)\b/;
const INCLUDED = /^(?:inclus(?:e)?|compris(?:e)?|offert(?:e)?|gratuit(?:e)?|included|free)$/i;

export function moneySymbols(text: string): string[] {
  return [/(€|\beur(?:os?)?\b)/i.test(text) ? "€" : "", /(\$|\busd\b)/i.test(text) ? "$" : "", /(£|\bgbp\b)/i.test(text) ? "£" : ""].filter(Boolean);
}
export function sumQuoteCells(cells: readonly ParsedQuoteCell[]): number | null {
  if (!cells.length || cells.some((c) => c.cents === null || c.cents < 0)) return null;
  const total = cells.reduce((sum, c) => sum + (c.cents ?? 0), 0);
  return Number.isSafeInteger(total) ? total : null;
}

/** Parses a numeric/money cell strictly into integer cents (no float drift). Missing or non-numeric returns null. */
export function parseCentsStrict(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || /^[-—–?]+$/.test(trimmed) || /^(?:n\/?a|none|null|aucun|manquant)$/i.test(trimmed)) return null;
  const cleaned = trimmed.replace(/(?:euros?|EUR|USD|GBP|€|\$|£)/gi, "").replace(/[\s\u00a0\u202f']/g, "");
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

  const intPart = decimalPos < 0 ? unsigned : unsigned.slice(0, decimalPos);
  if (/[.,]/.test(intPart) && !/^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(intPart)) return null;
  if (decimalPos >= 0 && intPart.includes(unsigned[decimalPos]!)) return null;
  let wholeStr = unsigned;
  let fracStr = "00";
  if (decimalPos >= 0) {
    wholeStr = unsigned.slice(0, decimalPos).replace(/[.,]/g, "");
    const fracDigits = unsigned.slice(decimalPos + 1).replace(/[.,]/g, "");
    if (fracDigits.length > 2 || fracDigits.length === 0) return null;
    fracStr = fracDigits.padEnd(2, "0");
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

function isDelayColumn(header: string, values: readonly string[]): boolean {
  const folded = foldKey(header);
  if (CURRENCY_RE.test(header) || values.some((v) => CURRENCY_RE.test(v))) return false;
  if (/\b(frais|cout|prix|tarif|fee|cost|price)\b/.test(folded)) return false;
  if (DELAY_HEADER_RE.test(folded) || /\b(?:j|d)\b/.test(folded)) return true;
  return values.some((v) => /\d\s*(?:j|jours?|days?|d)\b/i.test(v));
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
    vendorCol = validCols.find((c) => !isNumericColumn(colValues(c)) && !isDelayColumn(headers[c] ?? "", colValues(c)) && !COST_HEADER_RE.test(foldKey(headers[c] ?? "")));
  }

  let delayColumn: { col: number; header: string } | undefined;
  let dispatchOnly = false;
  let unavailableCol: number | undefined;
  const costColumns: Array<{ col: number; header: string }> = [];
  const totalColumns: Array<{ col: number; header: string }> = [];

  for (const col of validCols) {
    if (col === vendorCol) continue;
    const header = (headers[col] ?? `Col ${col + 1}`).trim();
    const values = colValues(col);
    const key = foldKey(header);
    if (/\b(?:disponibilite|disponible|available|availability|statut|status)\b/.test(key)) { unavailableCol = col; continue; }
    if (IGNORE_RE.test(key)) continue;
    if (isDelayColumn(header, values)) {
      if (DISPATCH_RE.test(key) && !/\b(?:reception|arrival|delivered)\b/.test(key)) dispatchOnly = true;
      else if (!delayColumn) delayColumn = { col, header };
      continue;
    }
    if (TOTAL_HEADER_RE.test(foldKey(header)) && isNumericColumn(values)) {
      totalColumns.push({ col, header });
      continue;
    }
    if (COST_HEADER_RE.test(key) || CURRENCY_RE.test(header) || values.some((v) => CURRENCY_RE.test(v))) {
      costColumns.push({ col, header });
    }
  }
  if (costColumns.length === 0 && totalColumns.length > 0) costColumns.push(...totalColumns);

  const symbols = moneySymbols(costColumns.map(({ header, col }) => [header, ...colValues(col)].join(" ")).join(" "));
  const currency = symbols[0] ?? (lang === "fr" ? "€" : "$");
  const mixedCurrency = symbols.length > 1;
  if (vendorCol === undefined) return { sourceId, sourceTitle, sourceVersion, currency, vendorHeader: "", costColumns: [], offers: [] };
  const vendorIndex = vendorCol;
  const vendorHeader = (headers[vendorCol] ?? (lang === "fr" ? "Offre" : "Offer")).trim();
  const taken = new Set<string>();
  const offers: ParsedQuoteOffer[] = [];

  rows.forEach((row, rowIndex) => {
    const rawName = (row[vendorIndex] ?? "").trim();
    if (!rawName) return;
    const id = slugId(rawName, taken);
    taken.add(id);
    const cells: ParsedQuoteCell[] = costColumns.map(({ col, header }) => {
      const rawValue = (row[col] ?? "").trim();
      return {
        col, header, rawValue, cents: INCLUDED.test(rawValue) ? 0 : parseCentsStrict(rawValue),
        anchor: { kind: "csv", row: rowIndex, col, header, rawValue },
      };
    });
    const totalCents = mixedCurrency ? null : sumQuoteCells(cells);
    const rawDelay = delayColumn ? (row[delayColumn.col] ?? "").trim() : "";
    const deliveryDays = delayColumn ? parseDelayDays(rawDelay) : null;
    const deliveryAnchor: SourceAnchor | undefined = delayColumn
      ? { kind: "csv", row: rowIndex, col: delayColumn.col, header: delayColumn.header, rawValue: rawDelay }
      : undefined;

    offers.push({
      id, name: rawName, rowIndex,
      nameAnchor: { kind: "csv", row: rowIndex, col: vendorIndex, header: vendorHeader, rawValue: rawName },
      cells, totalCents, deliveryDays, ...(deliveryAnchor ? { deliveryAnchor } : {}),
      dispatchOnly: dispatchOnly && !delayColumn,
      unavailable: unavailableCol !== undefined && /^(?:non|no|indisponible|unavailable|out of stock|rupture|annule|cancelled|false|0)$/.test(foldKey(row[unavailableCol]?.trim() ?? "")),
    });
  });

  return { sourceId, sourceTitle, sourceVersion, currency, mixedCurrency, vendorHeader, costColumns, ...(delayColumn ? { delayColumn } : {}), offers };
}

/** Deterministic integer-cent ranking under optional delivery-day ceiling. Incomplete offers (null) never win. */
export function computeQuotesRanking(
  offers: readonly ParsedQuoteOffer[],
  filterDelay: boolean,
  maxDays: number | null,
  strictDays = false,
  budgetCents = -1,
): QuotesRanking {
  const limit = maxDays !== null && Number.isFinite(maxDays) ? maxDays : Number.POSITIVE_INFINITY;
  const eligible = offers
    .filter((offer) => {
      if (offer.unavailable || offer.totalCents === null || offer.totalCents < 0) return false;
      if (budgetCents >= 0 && offer.totalCents > budgetCents) return false;
      if (filterDelay && (offer.deliveryDays === null || offer.deliveryDays > limit || (strictDays && offer.deliveryDays === limit))) return false;
      return true;
    })
    .sort((a, b) => (a.totalCents ?? 0) - (b.totalCents ?? 0) || (a.deliveryDays ?? Infinity) - (b.deliveryDays ?? Infinity) || a.name.localeCompare(b.name));

  const first = eligible[0];
  const tied = eligible.filter((o) => o.totalCents === first?.totalCents && o.deliveryDays === first?.deliveryDays);
  const winner = tied.length > 1 ? null : first ?? null;
  const runnerUp = eligible[1] ?? null;
  const gapCents = winner && runnerUp && winner.totalCents !== null && runnerUp.totalCents !== null
    ? runnerUp.totalCents - winner.totalCents
    : null;
  return { winner, runnerUp, gapCents, eligible, tied: tied.length > 1 ? tied : [] };
}

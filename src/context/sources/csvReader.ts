import type { LocalSource, RetentionMode, SourceExcerpt } from "../types";
import { MAX_CSV_ROWS, computeFingerprint, makeSourceId } from "./limits";

export interface ParsedCsv {
  delimiter: "," | ";" | "\t";
  headers: string[];
  rows: string[][];
  truncated: boolean;
}

const PRIVATE_COLUMN_RE = /priv[eé]|interne|internal|secret|commentaire\s+priv|confidentiel/i;
const MISSING_VALUE_RE = /^(?:[-–—]+|n\/?a|null|none|aucun|nd|tbd|\?)$/i;
const HEADER_HINT = /^(?:date|libell[ée]s?|description|montant|amount|d[ée]bit|debit|cr[ée]dit|credit|solde|balance|valeur|value|cat[ée]gor(?:ie|y)|category|prix|price|total|fournisseur|prestataire|supplier|vendor|tva|vat|r[ée]f[ée]rence|reference|devise|currency|statut|status|dur[ée]e|duration|quantit[ée]|quantity|type|sens|nature|d[ée]lai)\b/i;
const NUMERIC_CELL = /^[\s\-+()€$£%.,\d\u00a0\u202f]+$/;

function stripBom(raw: string): string {
  return raw.startsWith("\uFEFF") ? raw.slice(1) : raw;
}

function detectDelimiter(raw: string): "," | ";" | "\t" {
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "\"") {
      if (inQuotes && raw[i + 1] === "\"") i += 1;
      else inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    if (ch === ",") commas += 1;
    else if (ch === ";") semis += 1;
    else if (ch === "\t") tabs += 1;
    else if (ch === "\n" || ch === "\r") {
      if (commas > 0 || semis > 0 || tabs > 0) break;
    }
  }
  if (tabs > commas && tabs > semis) return "\t";
  return semis > 0 && semis >= commas ? ";" : ",";
}

function headerScore(cells: string[], modal: number): number {
  const filled = cells.filter((cell) => cell.trim() !== "");
  if (filled.length < 2) return 0;
  const labels = filled.filter((cell) => !NUMERIC_CELL.test(cell.trim()));
  if (labels.length < Math.max(2, Math.ceil(filled.length / 2))) return 0;
  return (filled.length === modal ? 20 : -10) + Math.min(4, labels.filter((cell) => HEADER_HINT.test(cell.trim())).length) * 6 + labels.length;
}

/**
 * Real BNP / SG / Crédit Agricole / Boursorama exports start with 2–8 metadata rows
 * (`Compte;FR76…`, `Solde;…`, blank line) before the actual header row.
 */
function findHeaderIndex(records: string[][]): number {
  const counts = new Map<number, number>();
  for (const record of records) {
    const width = record.filter((cell) => cell.trim() !== "").length;
    if (width > 0) counts.set(width, (counts.get(width) ?? 0) + 1);
  }
  let modal = 0;
  for (const [width, count] of counts) if (count > (counts.get(modal) ?? 0) || (count === (counts.get(modal) ?? 0) && width > modal)) modal = width;
  let best = -1, bestScore = 0, scanned = 0;
  for (let i = 0; i < records.length && scanned < 12; i += 1) {
    const record = records[i] ?? [];
    if (!record.some((cell) => cell.trim() !== "")) continue;
    scanned += 1;
    const score = headerScore(record, modal || 1);
    if (score > bestScore) { best = i; bestScore = score; }
  }
  return best >= 0 ? best : Math.max(0, records.findIndex((record) => record.some((cell) => cell.trim() !== "")));
}

/** Full RFC-4180 CSV/TSV parser with BOM stripping, `,` / `;` / tab auto-detection, and multiline quotes. */
export function parseCsvText(raw: string, maxRows = MAX_CSV_ROWS): ParsedCsv {
  const clean = stripBom(raw);
  const delimiter = detectDelimiter(clean);
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === "\"") {
        if (clean[i + 1] === "\"") { field += "\""; i += 1; }
        else inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === "\"" && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i += 1;
      row.push(field);
      records.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) { row.push(field); records.push(row); }

  const headerIndex = findHeaderIndex(records);
  const headers = (records[headerIndex] ?? []).map((cell) => cell.trim());
  const dataRecords = records.slice(headerIndex + 1)
    .filter((cells) => cells.some((cell) => cell.trim() !== ""));
  const truncated = dataRecords.length > maxRows;
  const rows = (truncated ? dataRecords.slice(0, maxRows) : dataRecords).map((cells) => {
    const normalized = cells.map((cell) => cell.trim());
    while (normalized.length < headers.length) normalized.push("");
    return normalized;
  });

  return { delimiter, headers, rows, truncated };
}

/**
 * Parses French or English currency/number strings into exact integer cents.
 * Missing / empty / `"—"` / `"N/A"` strictly returns `null` (NEVER `0`).
 */
export function parseFrenchOrEnCurrencyToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || MISSING_VALUE_RE.test(trimmed)) return null;

  const stripped = trimmed
    .replace(/(?:eur|usd|gbp|chf)/gi, "")
    .replace(/[€$£\s\u00A0\u202F]/g, "")
    .replace(/\u2212/g, "-");
  if (stripped.length === 0) return null;

  const sign = stripped.startsWith("-") ? -1 : 1;
  const body = stripped.replace(/^[+-]/, "");
  if (!/^[0-9.,]+$/.test(body) || !/\d/.test(body)) return null;

  const lastComma = body.lastIndexOf(",");
  const lastDot = body.lastIndexOf(".");
  let decimalSep: "," | "." | null = null;

  if (lastComma >= 0 && lastDot >= 0) {
    decimalSep = lastComma > lastDot ? "," : ".";
  } else if (lastComma >= 0) {
    const parts = body.split(",");
    const tail = parts[parts.length - 1] ?? "";
    const isThousands = parts.length > 2 || (tail.length === 3 && (parts[0] ?? "") !== "0");
    decimalSep = isThousands ? null : ",";
  } else if (lastDot >= 0) {
    const parts = body.split(".");
    const tail = parts[parts.length - 1] ?? "";
    decimalSep = parts.length > 2 && tail.length === 3 ? null : ".";
  }

  const sepIndex = decimalSep !== null ? body.lastIndexOf(decimalSep) : -1;
  const wholeStr = (sepIndex >= 0 ? body.slice(0, sepIndex) : body).replace(/[.,]/g, "");
  const fracStr = sepIndex >= 0 ? body.slice(sepIndex + 1).replace(/[.,]/g, "") : "";
  if (!/^\d*$/.test(wholeStr) || !/^\d*$/.test(fracStr)) return null;

  const wholeNum = wholeStr.length === 0 ? 0 : Number.parseInt(wholeStr, 10);
  if (!Number.isSafeInteger(wholeNum)) return null;

  const paddedFrac = (fracStr + "000").slice(0, 3);
  const firstTwo = Number.parseInt(paddedFrac.slice(0, 2), 10);
  const thirdDigit = Number.parseInt(paddedFrac.slice(2, 3), 10);
  const totalCents = wholeNum * 100 + (thirdDigit >= 5 ? firstTwo + 1 : firstTwo);
  return totalCents === 0 ? 0 : sign * totalCents;
}

export function isPrivateColumnHeader(header: string): boolean {
  return PRIVATE_COLUMN_RE.test(header);
}

function escapeCsvCell(cell: string, delimiter: "," | ";" | "\t"): string {
  if (cell.includes(delimiter) || cell.includes("\"") || cell.includes("\n") || cell.includes("\r")) {
    return `"${cell.replace(/"/g, "\"\"")}"`;
  }
  return cell;
}

export function serializeCsvColumns(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  includedColumns: readonly number[],
  delimiter: "," | ";" | "\t" = ";",
): string {
  const validCols = Array.from(new Set(includedColumns))
    .filter((index) => Number.isInteger(index) && index >= 0 && index < headers.length)
    .sort((a, b) => a - b);
  if (validCols.length === 0) return "";

  const lines = [validCols.map((col) => escapeCsvCell(headers[col] ?? "", delimiter)).join(delimiter)];
  for (const row of rows) {
    lines.push(validCols.map((col) => escapeCsvCell(row[col] ?? "", delimiter)).join(delimiter));
  }
  return lines.join("\n");
}

function selectionLabel(headers: readonly string[], included: readonly number[], truncated = false): string {
  if (included.length === 0) return "Aucune colonne sélectionnée";
  if (truncated) return `Extrait · ${included.length}/${headers.length} colonnes sélectionnées`;
  if (included.length === headers.length) return `Toutes les colonnes (${headers.length})`;
  return `${included.length}/${headers.length} colonnes sélectionnées`;
}

export function readCsvSource(params: {
  ownerWorkspaceId: string;
  title: string;
  rawText: string;
  sizeBytes: number;
  retention?: RetentionMode;
}): { source: LocalSource; excerpts: SourceExcerpt[] } {
  const parsed = parseCsvText(params.rawText);
  const sourceId = makeSourceId("csv");
  const cleanRaw = stripBom(params.rawText);
  const includedColumns = parsed.headers
    .map((header, idx) => (isPrivateColumnHeader(header) ? -1 : idx))
    .filter((idx) => idx >= 0);
  const firstCol = includedColumns[0] ?? 0;

  const source: LocalSource = {
    id: sourceId,
    ownerWorkspaceId: params.ownerWorkspaceId,
    version: 1,
    kind: "csv",
    title: params.title,
    availability: "ready",
    retention: params.retention ?? "memory",
    fingerprint: computeFingerprint(cleanRaw),
    sizeBytes: params.sizeBytes,
    mimeType: parsed.delimiter === "\t" ? "text/tab-separated-values" : "text/csv",
    rowCount: parsed.rows.length,
    ...(parsed.truncated ? { csvTruncated: true } : {}),
    columnCount: parsed.headers.length,
    addedAt: Date.now(),
    rawText: cleanRaw,
    csvHeaders: parsed.headers,
    csvRows: parsed.rows,
  };

  const excerpt: SourceExcerpt = {
    id: makeSourceId("exc"),
    sourceId,
    version: 1,
    label: selectionLabel(parsed.headers, includedColumns, parsed.truncated),
    anchor: {
      kind: "csv",
      row: 0,
      col: firstCol,
      header: parsed.headers[firstCol] ?? "",
      rawValue: parsed.rows[0]?.[firstCol] ?? "",
    },
    text: serializeCsvColumns(parsed.headers, parsed.rows, includedColumns, parsed.delimiter),
    selected: includedColumns.length > 0,
    includedColumns,
  };

  return { source, excerpts: [excerpt] };
}

/** Recomputes CSV excerpt text and active column list so excluded columns never leak into selection. */
export function updateCsvSelectedColumns(
  source: LocalSource,
  excerpt: SourceExcerpt,
  includedColumns: number[],
): SourceExcerpt {
  const headers = source.csvHeaders ?? [];
  const rows = source.csvRows ?? [];
  const validCols = Array.from(new Set(includedColumns))
    .filter((index) => Number.isInteger(index) && index >= 0 && index < headers.length)
    .sort((a, b) => a - b);
  const delimiter = source.rawText ? detectDelimiter(stripBom(source.rawText)) : ";";
  const firstCol = validCols[0] ?? 0;

  return {
    ...excerpt,
    version: excerpt.version + 1,
    label: selectionLabel(headers, validCols, source.csvTruncated),
    anchor: {
      kind: "csv",
      row: 0,
      col: firstCol,
      header: headers[firstCol] ?? "",
      rawValue: rows[0]?.[firstCol] ?? "",
    },
    text: serializeCsvColumns(headers, rows, validCols, delimiter),
    selected: validCols.length > 0,
    includedColumns: validCols,
  };
}

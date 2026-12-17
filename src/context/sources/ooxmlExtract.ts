import { inflateRawBytes } from "../impact/inflateRaw";
import { sanitizeCsvCell } from "../../engine/openuiSanitize";

export const MAX_ZIP_ENTRIES = 256;
export const MAX_ZIP_ENTRY_BYTES = 2 * 1024 * 1024;
export const MAX_ZIP_TOTAL_BYTES = 8 * 1024 * 1024;
export const MAX_ZIP_RATIO = 100;

export interface ZipEntryInfo {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export type ZipListResult =
  | { ok: true; entries: ZipEntryInfo[]; truncated: boolean }
  | { ok: false; errorCode: "corrupted" | "zip_bomb"; message: string };

export type DocxExtractResult =
  | { ok: true; paragraphs: string[]; text: string }
  | { ok: false; errorCode: "corrupted" | "empty" | "zip_bomb"; message: string };

export type XlsxExtractResult =
  | { ok: true; headers: string[]; rows: string[][]; text: string; truncated: boolean; formulaNeutralized: boolean }
  | { ok: false; errorCode: "corrupted" | "empty" | "zip_bomb"; message: string };

export type ZipSummaryResult =
  | { ok: true; entries: ZipEntryInfo[]; text: string; truncated: boolean }
  | { ok: false; errorCode: "corrupted" | "empty" | "zip_bomb"; message: string };

const XML_ENTITY_MAP: Readonly<Record<string, string>> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
};

export function decodeXmlEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (full, ent: string) => {
    if (ent.startsWith("#")) {
      const code = ent[1]?.toLowerCase() === "x" ? Number.parseInt(ent.slice(2), 16) : Number.parseInt(ent.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    return XML_ENTITY_MAP[ent.toLowerCase()] ?? full;
  });
}

/** Decompresses `deflate-raw` or `deflate` bytes with a hard streaming byte cap against zip bombs. */
export async function inflateStreamBytes(
  compressed: Uint8Array,
  format: "deflate-raw" | "deflate",
  maxBytes = MAX_ZIP_ENTRY_BYTES,
): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "function") {
    try {
      const copy = new Uint8Array(compressed.byteLength);
      copy.set(compressed);
      const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream(format));
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return null;
        }
        chunks.push(value);
      }
      const out = new Uint8Array(total);
      let pos = 0;
      for (const chunk of chunks) { out.set(chunk, pos); pos += chunk.byteLength; }
      return out;
    } catch {
      if (format === "deflate") return null;
    }
  }
  if (format === "deflate-raw") return inflateRawBytes(compressed, maxBytes);
  return compressed.byteLength > 2 ? inflateRawBytes(compressed.subarray(2), maxBytes) : null;
}

function isUnsafeZipPath(name: string): boolean {
  if (!name || name.includes("\0") || name.startsWith("/") || name.startsWith("\\") || /^[A-Za-z]:/.test(name)) return true;
  return name.split(/[/\\]+/).some((seg) => seg === "..");
}

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.byteLength - 65_557);
  for (let i = bytes.byteLength - 22; i >= minOffset; i -= 1) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) return i;
  }
  return -1;
}

/** Parses ZIP Central Directory with entry-count, size, and compression-ratio bomb guards. */
export function listZipEntries(bytes: Uint8Array): ZipListResult {
  if (bytes.byteLength < 22) return { ok: false, errorCode: "corrupted", message: "Archive ZIP tronquée ou corrompue." };
  const eocd = findEocdOffset(bytes);
  if (eocd < 0) return { ok: false, errorCode: "corrupted", message: "En-tête central ZIP introuvable (archive corrompue)." };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const totalCount = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (cdOffset + cdSize > eocd || totalCount > MAX_ZIP_ENTRIES * 8) {
    const isBomb = totalCount > MAX_ZIP_ENTRIES * 8;
    return { ok: false, errorCode: isBomb ? "zip_bomb" : "corrupted", message: isBomb ? "Archive ZIP suspecte (trop d’entrées)." : "Répertoire ZIP invalide." };
  }
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const entries: ZipEntryInfo[] = [];
  let offset = cdOffset;
  let totalUncompressed = 0;
  for (let idx = 0; idx < totalCount && offset + 46 <= cdOffset + cdSize; idx += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) {
      return { ok: false, errorCode: "corrupted", message: "Entrée ZIP corrompue." };
    }
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    if (offset + 46 + nameLen > bytes.byteLength) return { ok: false, errorCode: "corrupted", message: "Nom d’entrée ZIP tronqué." };
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;
    if (isUnsafeZipPath(name)) continue;
    totalUncompressed += uncompressedSize;
    const ratioExceeded = compressedSize > 0 && uncompressedSize > 65_536 && uncompressedSize / compressedSize > MAX_ZIP_RATIO;
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES || totalUncompressed > MAX_ZIP_TOTAL_BYTES || ratioExceeded) {
      return { ok: false, errorCode: "zip_bomb", message: "Archive bloquée : volume décompressé suspect (risque de zip-bomb)." };
    }
    if (entries.length < MAX_ZIP_ENTRIES) {
      entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    }
  }
  return { ok: true, entries, truncated: totalCount > MAX_ZIP_ENTRIES };
}

async function readZipEntryBytes(bytes: Uint8Array, entry: ZipEntryInfo): Promise<Uint8Array | null> {
  if (entry.localHeaderOffset + 30 > bytes.byteLength) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(entry.localHeaderOffset, true) !== 0x04034b50) return null;
  const nameLen = view.getUint16(entry.localHeaderOffset + 26, true);
  const extraLen = view.getUint16(entry.localHeaderOffset + 28, true);
  const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
  if (dataStart + entry.compressedSize > bytes.byteLength) return null;
  const payload = bytes.subarray(dataStart, dataStart + entry.compressedSize);
  if (entry.method === 0) return payload.byteLength <= MAX_ZIP_ENTRY_BYTES ? payload : null;
  if (entry.method === 8) return inflateStreamBytes(payload, "deflate-raw", MAX_ZIP_ENTRY_BYTES);
  return null;
}

/** Extracts readable paragraphs from a `.docx` archive via `word/document.xml`. */
export async function extractDocxText(bytes: Uint8Array): Promise<DocxExtractResult> {
  const listed = listZipEntries(bytes);
  if (!listed.ok) return listed;
  const docEntry = listed.entries.find((e) => e.name === "word/document.xml");
  if (!docEntry) return { ok: false, errorCode: "corrupted", message: "Document .docx invalide (word/document.xml absent)." };
  const xmlBytes = await readZipEntryBytes(bytes, docEntry);
  if (!xmlBytes) return { ok: false, errorCode: "zip_bomb", message: "Impossible de décompresser word/document.xml en sécurité." };
  const xml = new TextDecoder("utf-8", { fatal: false }).decode(xmlBytes);
  const text = decodeXmlEntities(
    xml.replace(/<\/w:p>/g, "\n").replace(/<\/w:tr>/g, "\n").replace(/<\/w:tc>/g, " \t ").replace(/<[^>]+>/g, ""),
  ).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return { ok: false, errorCode: "empty", message: "Ce document .docx ne contient aucun texte." };
  const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  return { ok: true, paragraphs, text };
}

/** Extracts spreadsheet rows from `.xlsx` (`sharedStrings.xml` + `sheet1.xml`) and neutralizes CSV formulas. */
export async function extractXlsxText(bytes: Uint8Array, maxRows = 5_000): Promise<XlsxExtractResult> {
  const listed = listZipEntries(bytes);
  if (!listed.ok) return listed;
  const sheetEntry = listed.entries.find((e) => e.name === "xl/worksheets/sheet1.xml")
    ?? listed.entries.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name));
  if (!sheetEntry) return { ok: false, errorCode: "corrupted", message: "Classeur .xlsx invalide (feuille absente)." };
  const sheetBytes = await readZipEntryBytes(bytes, sheetEntry);
  if (!sheetBytes) return { ok: false, errorCode: "zip_bomb", message: "Impossible de décompresser la feuille .xlsx en sécurité." };
  const dec = new TextDecoder("utf-8", { fatal: false });
  const sharedStrings: string[] = [];
  const sharedEntry = listed.entries.find((e) => e.name === "xl/sharedStrings.xml");
  if (sharedEntry) {
    const sharedBytes = await readZipEntryBytes(bytes, sharedEntry);
    if (!sharedBytes) return { ok: false, errorCode: "zip_bomb", message: "sharedStrings.xml trop volumineux ou corrompu." };
    for (const m of dec.decode(sharedBytes).matchAll(/<si[\s\S]*?<\/si>/g)) {
      sharedStrings.push(decodeXmlEntities(m[0].replace(/<[^>]+>/g, "")).trim());
    }
  }
  const sheetXml = dec.decode(sheetBytes);
  const parsedRows: string[][] = [];
  let truncated = false;
  let formulaNeutralized = false;
  for (const rm of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    if (parsedRows.length >= maxRows + 1) { truncated = true; break; }
    const cells: string[] = [];
    for (const cm of (rm[1] ?? "").matchAll(/<c([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1] ?? "";
      const body = cm[2] ?? "";
      const vMatch = body.match(/<v>([\s\S]*?)<\/v>|<t[^>]*>([\s\S]*?)<\/t>/);
      const rawVal = decodeXmlEntities((vMatch?.[1] ?? vMatch?.[2] ?? "").trim());
      const resolved = /\bt="s"/.test(attrs) ? (sharedStrings[Number(rawVal)] ?? rawVal) : rawVal;
      const safe = sanitizeCsvCell(resolved);
      if (safe !== resolved) formulaNeutralized = true;
      cells.push(safe);
    }
    if (cells.some((c) => c.length > 0)) parsedRows.push(cells);
  }
  if (parsedRows.length === 0) return { ok: false, errorCode: "empty", message: "Ce classeur .xlsx ne contient aucune donnée." };
  const headers = parsedRows[0] ?? [];
  const rows = parsedRows.slice(1);
  const text = [headers.join(";"), ...rows.map((r) => r.join(";"))].join("\n");
  return { ok: true, headers, rows, text, truncated, formulaNeutralized };
}

/** Lists ZIP archive entries safely and previews small text files within strict byte bounds. */
export async function extractZipSummary(bytes: Uint8Array): Promise<ZipSummaryResult> {
  const listed = listZipEntries(bytes);
  if (!listed.ok) return listed;
  if (listed.entries.length === 0) return { ok: false, errorCode: "empty", message: "Archive ZIP vide." };
  const dec = new TextDecoder("utf-8", { fatal: false });
  const lines = [`Archive ZIP (${listed.entries.length} fichier(s)) :`, ...listed.entries.slice(0, 20).map((e) => `- ${e.name} (${e.uncompressedSize} o)`)];
  let previewBudget = 32 * 1024;
  for (const entry of listed.entries.slice(0, 5)) {
    if (!/\.(?:txt|md|csv|json|ics)$/i.test(entry.name) || entry.uncompressedSize > previewBudget) continue;
    const raw = await readZipEntryBytes(bytes, entry);
    if (!raw) continue;
    previewBudget -= raw.byteLength;
    lines.push(`\n--- ${entry.name} ---\n${dec.decode(raw).slice(0, 2000).trim()}`);
  }
  return { ok: true, entries: listed.entries, text: lines.join("\n"), truncated: listed.truncated };
}

import { parseCsvText } from "./csvReader";
import { parseImageDimensions } from "./imageReader";
import { fileExtensionName } from "./limits";
import { extractDocxText, extractXlsxText, extractZipSummary, inflateStreamBytes, listZipEntries } from "./ooxmlExtract";
import { htmlToText } from "./textReader";
import { containsExfiltrationAttempt, foldHomoglyphsForScan, sanitizeCsvCell, sanitizeUntrustedData, stripDangerousUnicode } from "../../engine/openuiSanitize";

export const MAX_GUARD_FILE_BYTES = 20 * 1024 * 1024;
export const NO_TEXT_WARNING = "Aucun texte détecté dans cette image / ce PDF scanné.";

export type FileGuardKind = "pdf" | "png" | "jpeg" | "webp" | "heic" | "xlsx" | "docx" | "zip" | "csv" | "ics" | "html" | "json" | "markdown" | "text";
export type FileGuardErrorCode = "empty" | "too_large" | "corrupted" | "mismatch" | "zip_bomb" | "unsupported";

export interface FileGuardSuccess {
  ok: true; kind: FileGuardKind; mimeType: string; fileName: string; safeName: string; sizeBytes: number;
  text: string; rawExtractedText: string; truncated: boolean; injectionDetected: boolean;
  hiddenTextDetected: boolean; formulaNeutralized: boolean; hasTextLayer: boolean;
  warning?: string; pageCount?: number; rowCount?: number; headers?: string[]; rows?: string[][];
  entries?: string[]; width?: number; height?: number;
}

export interface FileGuardFailure {
  ok: false; errorCode: FileGuardErrorCode; message: string; fileName: string; sizeBytes: number; injectionDetected: boolean;
}

export type FileGuardResult = FileGuardSuccess | FileGuardFailure;
export type MagicDetectResult = { ok: true; kind: FileGuardKind; mimeType: string } | { ok: false; errorCode: FileGuardErrorCode; message: string };

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heif", "mif1", "msf1"]);
const BINARY_EXT_MAP: Readonly<Record<string, FileGuardKind>> = {
  pdf: "pdf", png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp", heic: "heic", heif: "heic", xlsx: "xlsx", docx: "docx", zip: "zip",
};
const TEXT_EXTS = new Set(["txt", "md", "csv", "tsv", "json", "ics", "html", "htm"]);
const HIDDEN_HTML_RE = /<([a-z][a-z0-9]*)\b[^>]*(?:\bstyle\s*=\s*(?:"[^"]*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?(?:\s*;|$))[^"]*"|'[^']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?(?:\s*;|$))[^']*')|\bhidden\b)[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi;

const hasPrefix = (bytes: Uint8Array, sig: readonly number[]): boolean =>
  bytes.byteLength >= sig.length && sig.every((b, idx) => bytes[idx] === b);

const asciiAt = (bytes: Uint8Array, offset: number, text: string): boolean => {
  if (bytes.byteLength < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
};

function hasBinaryControlBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) return false;
  for (let i = 0; i < Math.min(bytes.byteLength, 8192); i += 1) {
    const b = bytes[i] ?? 0;
    if (b === 0x00 || (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d)) return true;
  }
  return false;
}

function decodeStrictText(bytes: Uint8Array, allowLegacy1252 = false): string | null {
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes).replace(/^\uFEFF/, "");
  if (bytes.byteLength >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes).replace(/^\uFEFF/, "");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, ""); } catch {
    return allowLegacy1252 ? new TextDecoder("windows-1252").decode(bytes).replace(/^\uFEFF/, "") : null;
  }
}

function isFilenameSuspicious(name: string): boolean {
  const folded = foldHomoglyphsForScan(name).replace(/[_.-]+/g, " ");
  return containsExfiltrationAttempt(folded) || /\b(?:ignore|disregard|override)\b/i.test(folded);
}

/** Magic-byte file inspector that detects spoofing and format mismatches without relying on extensions alone. */
export function detectMagicBytes(bytes: Uint8Array, fileName: string): MagicDetectResult {
  if (bytes.byteLength === 0) return { ok: false, errorCode: "empty", message: "Fichier vide : aucune donnée à extraire." };
  const ext = fileExtensionName(fileName);
  const ftyp = asciiAt(bytes, 4, "ftyp") && bytes.byteLength >= 12 ? String.fromCharCode(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0, bytes[11] ?? 0) : "";

  let detected: { kind: FileGuardKind; mimeType: string } | null = null;
  if (hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) detected = { kind: "pdf", mimeType: "application/pdf" };
  else if (hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) detected = { kind: "png", mimeType: "image/png" };
  else if (hasPrefix(bytes, [0xff, 0xd8, 0xff])) detected = { kind: "jpeg", mimeType: "image/jpeg" };
  else if (asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP")) detected = { kind: "webp", mimeType: "image/webp" };
  else if (HEIC_BRANDS.has(ftyp)) detected = { kind: "heic", mimeType: "image/heic" };
  else if (hasPrefix(bytes, [0x50, 0x4b, 0x03, 0x04]) || hasPrefix(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    const listed = listZipEntries(bytes);
    if (!listed.ok) return listed;
    const names = new Set(listed.entries.map((e) => e.name));
    if (names.has("xl/workbook.xml") || listed.entries.some((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name))) {
      detected = { kind: "xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
    } else if (names.has("word/document.xml")) {
      detected = { kind: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
    } else {
      detected = { kind: "zip", mimeType: "application/zip" };
    }
  }

  const expected = BINARY_EXT_MAP[ext];
  if (expected) {
    if (!detected) return { ok: false, errorCode: "mismatch", message: `Extension trompeuse : signature .${ext} absente.` };
    if (detected.kind !== expected) return { ok: false, errorCode: "mismatch", message: `Extension .${ext} incompatible avec le contenu réel (${detected.kind}).` };
    return { ok: true, ...detected };
  }
  if (detected) {
    if (TEXT_EXTS.has(ext)) return { ok: false, errorCode: "mismatch", message: `Extension .${ext} trompeuse pour un contenu binaire ${detected.kind}.` };
    return { ok: true, ...detected };
  }
  if (hasBinaryControlBytes(bytes) || decodeStrictText(bytes, TEXT_EXTS.has(ext)) === null) return { ok: false, errorCode: "unsupported", message: "Format binaire non pris en charge ou corrompu." };
  if (ext === "csv" || ext === "tsv") return { ok: true, kind: "csv", mimeType: "text/csv" };
  if (ext === "ics" || ext === "ical") return { ok: true, kind: "ics", mimeType: "text/calendar" };
  if (ext === "html" || ext === "htm") return { ok: true, kind: "html", mimeType: "text/html" };
  if (ext === "json") return { ok: true, kind: "json", mimeType: "application/json" };
  if (ext === "md" || ext === "markdown") return { ok: true, kind: "markdown", mimeType: "text/markdown" };
  return { ok: true, kind: "text", mimeType: "text/plain" };
}

function decodePdfLiteral(raw: string): string {
  return raw.replace(/\\([0-7]{1,3}|n|r|t|\\|\(|\))/g, (_, seq: string) => {
    if (/^[0-7]+$/.test(seq)) return String.fromCharCode(Number.parseInt(seq, 8));
    return seq === "n" ? "\n" : seq === "r" ? "\r" : seq === "t" ? "\t" : seq;
  });
}

function scanPdfStream(streamText: string): { visible: string[]; hidden: string[] } {
  const visible: string[] = [], hidden: string[] = [];
  let hiddenFill = false;
  const opRe = /([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+rg\b|([0-9.]+)\s+g\b|([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+k\b|(\d+)\s+Tr\b|([0-9.]+)\s+Tf\b|\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")|\[((?:\\.|[^\]])*)\]\s*TJ/g;
  for (const m of streamText.matchAll(opRe)) {
    if (m[1] !== undefined) hiddenFill = Number(m[1]) >= 0.95 && Number(m[2]) >= 0.95 && Number(m[3]) >= 0.95;
    else if (m[4] !== undefined) hiddenFill = Number(m[4]) >= 0.95;
    else if (m[5] !== undefined) hiddenFill = Number(m[5]) <= 0.05 && Number(m[6]) <= 0.05 && Number(m[7]) <= 0.05 && Number(m[8]) <= 0.05;
    else if (m[9] !== undefined) hiddenFill = Number(m[9]) === 3;
    else if (m[10] !== undefined) { if (Number(m[10]) < 1.5) hiddenFill = true; }
    else if (m[11] !== undefined) {
      const txt = decodePdfLiteral(m[11]).trim();
      if (txt) (hiddenFill ? hidden : visible).push(txt);
    } else if (m[12] !== undefined) {
      const txt = [...m[12].matchAll(/\(((?:\\.|[^\\()])*)\)/g)].map((p) => decodePdfLiteral(p[1] ?? "")).join("").trim();
      if (txt) (hiddenFill ? hidden : visible).push(txt);
    }
  }
  return { visible, hidden };
}

/** Locally parses PDF streams, flags hidden white-on-white text (`1 1 1 rg`), and rejects corrupt PDFs. */
export async function extractPdfTextSafely(bytes: Uint8Array): Promise<
  { ok: true; text: string; pageCount: number; hasTextLayer: boolean; hiddenTextDetected: boolean }
  | { ok: false; errorCode: "corrupted"; message: string }
> {
  const raw = new TextDecoder("latin1").decode(bytes);
  if (!(/endobj\b/.test(raw) && (/%%EOF\b/.test(raw) || /startxref\b/.test(raw)) && (/\/Type\s*\/Page\b/.test(raw) || /\/Root\b/.test(raw)))) {
    return { ok: false, errorCode: "corrupted", message: "PDF corrompu ou structure illisible." };
  }
  const pageCount = raw.match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 1;
  const visibleParts: string[] = [];
  let hiddenTextDetected = false, collected = 0, cursor = 0;

  while (cursor < raw.length && collected < 24_000) {
    const streamIdx = raw.indexOf("stream", cursor);
    if (streamIdx < 0) break;
    const dict = raw.slice(Math.max(0, raw.lastIndexOf("<<", streamIdx)), streamIdx);
    const start = raw[streamIdx + 6] === "\r" && raw[streamIdx + 7] === "\n" ? streamIdx + 8 : raw[streamIdx + 6] === "\n" ? streamIdx + 7 : -1;
    if (start < 0) { cursor = streamIdx + 6; continue; }
    const endIdx = raw.indexOf("endstream", start);
    if (endIdx < 0) break;
    cursor = endIdx + 9;
    if (/\/Subtype\s*\/Image\b/.test(dict)) continue;

    let dataEnd = endIdx;
    if (raw[dataEnd - 1] === "\n") dataEnd -= 1;
    if (raw[dataEnd - 1] === "\r") dataEnd -= 1;
    const payload = bytes.subarray(start, Math.max(start, dataEnd));
    const streamBytes = /\/FlateDecode\b/.test(dict)
      ? (await inflateStreamBytes(payload, "deflate", 512 * 1024)) ?? (await inflateStreamBytes(payload, "deflate-raw", 512 * 1024))
      : payload;
    if (!streamBytes) continue;
    const streamText = new TextDecoder("windows-1252", { fatal: false }).decode(streamBytes);
    if (!/(?:Tj|TJ)\b/.test(streamText)) continue;
    const parsed = scanPdfStream(streamText);
    if (parsed.hidden.length > 0) hiddenTextDetected = true;
    for (const line of parsed.visible) {
      visibleParts.push(line);
      collected += line.length + 1;
      if (collected >= 24_000) break;
    }
  }
  const text = visibleParts.join("\n").trim();
  return { ok: true, text, pageCount, hasTextLayer: text.length > 0, hiddenTextDetected };
}

function parseIcsEventsText(raw: string): string {
  const out: string[] = [];
  let summary = "", dtstart = "", description = "", inEvent = false;
  for (const line of raw.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const key = line.slice(0, colon).split(";")[0]?.trim().toUpperCase() ?? "";
    const val = line.slice(colon + 1).trim().replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
    if (key === "BEGIN" && val.toUpperCase() === "VEVENT") { inEvent = true; summary = ""; dtstart = ""; description = ""; }
    else if (key === "END" && val.toUpperCase() === "VEVENT") {
      if (inEvent && (summary || dtstart || description)) out.push([dtstart, summary, description].filter(Boolean).join("\n"));
      inEvent = false;
    } else if (inEvent) {
      if (key === "SUMMARY") summary = val;
      else if (key === "DTSTART") dtstart = val;
      else if (key === "DESCRIPTION") description = val;
    }
  }
  return out.join("\n");
}

/** Validates file size, magic bytes, and extracts sanitized passive text across all Phase 5 & Phase 7 formats. */
export async function inspectAndExtractFile(input: {
  name: string; bytes: Uint8Array; declaredSizeBytes?: number; ocrText?: string;
}): Promise<FileGuardResult> {
  const sizeBytes = input.declaredSizeBytes ?? input.bytes.byteLength;
  const baseName = input.name.trim() || "document";
  const safeName = stripDangerousUnicode(baseName).text.replace(/[\x00-\x1f]/g, "").trim() || "document";
  const nameSuspicious = isFilenameSuspicious(safeName);
  const fail = (errorCode: FileGuardErrorCode, message: string): FileGuardFailure =>
    ({ ok: false, errorCode, message, fileName: baseName, sizeBytes, injectionDetected: nameSuspicious });

  if (sizeBytes === 0 || input.bytes.byteLength === 0) return fail("empty", "Fichier vide : aucune donnée à extraire.");
  if (sizeBytes > MAX_GUARD_FILE_BYTES || input.bytes.byteLength > MAX_GUARD_FILE_BYTES) return fail("too_large", "Fichier trop volumineux (limite 20 Mo).");
  const magic = detectMagicBytes(input.bytes, safeName);
  if (!magic.ok) return fail(magic.errorCode, magic.message);

  let rawText = "", hiddenTextDetected = false, formulaNeutralized = false, hasTextLayer = true, extraTruncated = false;
  let warning: string | undefined, pageCount: number | undefined, rowCount: number | undefined;
  let headers: string[] | undefined, rows: string[][] | undefined, entries: string[] | undefined, width: number | undefined, height: number | undefined;

  if (magic.kind === "pdf") {
    const pdf = await extractPdfTextSafely(input.bytes);
    if (!pdf.ok) return fail(pdf.errorCode, pdf.message);
    rawText = pdf.text; pageCount = pdf.pageCount; hiddenTextDetected = pdf.hiddenTextDetected; hasTextLayer = pdf.hasTextLayer;
    if (!pdf.hasTextLayer) warning = pdf.hiddenTextDetected ? "Texte caché suspect détecté et neutralisé." : NO_TEXT_WARNING;
  } else if (magic.kind === "png" || magic.kind === "jpeg" || magic.kind === "webp" || magic.kind === "heic") {
    if (magic.kind !== "heic") {
      const dims = parseImageDimensions(input.bytes, magic.mimeType);
      if (!dims) return fail("corrupted", "Image corrompue ou dimensions illisibles.");
      width = dims.width; height = dims.height;
    }
    rawText = input.ocrText?.trim() ?? "";
    hasTextLayer = rawText.length > 0;
    if (!hasTextLayer) warning = NO_TEXT_WARNING;
  } else if (magic.kind === "xlsx") {
    const x = await extractXlsxText(input.bytes);
    if (!x.ok) return fail(x.errorCode, x.message);
    rawText = x.text; headers = x.headers; rows = x.rows; rowCount = x.rows.length; extraTruncated = x.truncated; formulaNeutralized = x.formulaNeutralized;
  } else if (magic.kind === "docx") {
    const d = await extractDocxText(input.bytes);
    if (!d.ok) return fail(d.errorCode, d.message);
    rawText = d.text;
  } else if (magic.kind === "zip") {
    const z = await extractZipSummary(input.bytes);
    if (!z.ok) return fail(z.errorCode, z.message);
    rawText = z.text; entries = z.entries.map((e) => e.name); extraTruncated = z.truncated;
  } else {
    const decoded = decodeStrictText(input.bytes, true) ?? "";
    if (magic.kind === "csv") {
      const csv = parseCsvText(decoded, 5_000);
      headers = csv.headers.map((h) => { const s = sanitizeCsvCell(h); if (s !== h) formulaNeutralized = true; return s; });
      rows = csv.rows.map((r) => r.map((c) => { const s = sanitizeCsvCell(c); if (s !== c) formulaNeutralized = true; return s; }));
      rowCount = rows.length; extraTruncated = csv.truncated;
      rawText = [headers.join(";"), ...rows.map((r) => r.join(";"))].join("\n");
    } else if (magic.kind === "ics") {
      rawText = parseIcsEventsText(decoded);
    } else if (magic.kind === "html") {
      HIDDEN_HTML_RE.lastIndex = 0;
      if (HIDDEN_HTML_RE.test(decoded)) hiddenTextDetected = true;
      HIDDEN_HTML_RE.lastIndex = 0;
      rawText = htmlToText(decoded.replace(HIDDEN_HTML_RE, ""));
    } else if (magic.kind === "json") {
      try { JSON.parse(decoded); rawText = decoded; } catch { return fail("corrupted", "JSON invalide ou corrompu."); }
    } else {
      rawText = decoded;
    }
  }

  const sanitized = rawText ? sanitizeUntrustedData(rawText, safeName) : { text: "", injectionDetected: nameSuspicious, truncated: false };
  return {
    ok: true, kind: magic.kind, mimeType: magic.mimeType, fileName: baseName, safeName, sizeBytes,
    text: sanitized.text, rawExtractedText: rawText, truncated: sanitized.truncated || extraTruncated,
    injectionDetected: sanitized.injectionDetected || hiddenTextDetected || nameSuspicious,
    hiddenTextDetected, formulaNeutralized, hasTextLayer,
    ...(warning ? { warning } : {}), ...(pageCount !== undefined ? { pageCount } : {}),
    ...(rowCount !== undefined ? { rowCount } : {}), ...(headers ? { headers } : {}), ...(rows ? { rows } : {}),
    ...(entries ? { entries } : {}), ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}),
  };
}

/** Browser-safe File wrapper that enforces size limits BEFORE reading bytes into RAM. */
export async function inspectLocalFileObject(file: File): Promise<FileGuardResult> {
  const baseName = file.name.trim() || "document";
  const nameSuspicious = isFilenameSuspicious(baseName);
  if (file.size === 0) return { ok: false, errorCode: "empty", message: "Fichier vide : aucune donnée à extraire.", fileName: baseName, sizeBytes: 0, injectionDetected: nameSuspicious };
  if (file.size > MAX_GUARD_FILE_BYTES) return { ok: false, errorCode: "too_large", message: "Fichier trop volumineux (limite 20 Mo).", fileName: baseName, sizeBytes: file.size, injectionDetected: nameSuspicious };
  return inspectAndExtractFile({ name: baseName, bytes: new Uint8Array(await file.arrayBuffer()), declaredSizeBytes: file.size });
}

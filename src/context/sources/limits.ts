import type { ContextLang, SourceKind } from "../types";

/** Realistic local caps for an 8 GB Mac — never blocks the main thread or blows RAM. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_TEXT_BYTES = 512 * 1024; // 512 KB
export const MAX_PDF_PAGES = 50;
export const MAX_CSV_ROWS = 5000;
export const MAX_IMAGE_PIXELS = 25_000_000; // 25 MP
export const DECODE_TIMEOUT_MS = 10_000;

export type DetectedBinaryOrTextKind = "pdf" | "image" | "csv" | "markdown" | "text";
export type TextEncoding = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";

export type MagicDetectionResult =
  | { ok: true; kind: DetectedBinaryOrTextKind; mimeType: string }
  | { ok: false; error: string; claimedKind?: SourceKind };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-
const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;

/** Common real-world text formats users actually drop, with their canonical local MIME. */
const TEXT_FORMATS: Record<string, { kind: DetectedBinaryOrTextKind; mime: string }> = {
  csv: { kind: "csv", mime: "text/csv" },
  tsv: { kind: "csv", mime: "text/tab-separated-values" },
  md: { kind: "markdown", mime: "text/markdown" },
  markdown: { kind: "markdown", mime: "text/markdown" },
  txt: { kind: "text", mime: "text/plain" },
  eml: { kind: "text", mime: "message/rfc822" },
  html: { kind: "text", mime: "text/html" },
  htm: { kind: "text", mime: "text/html" },
  ics: { kind: "text", mime: "text/calendar" },
  ical: { kind: "text", mime: "text/calendar" },
  vcs: { kind: "text", mime: "text/calendar" },
};

function matchesBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.byteLength < signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[i] !== signature[i]) return false;
  }
  return true;
}

/** UTF-16 text carries a BOM whose trailing byte is NUL; that is text, not a binary payload. */
export function isUtf16Bom(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 2) return false;
  return (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
}

/** Detects the byte order of a BOM-marked UTF-16 text file, else UTF-8 (with legacy fallback handled at decode time). */
export function detectTextEncoding(bytes: Uint8Array): TextEncoding {
  if (bytes.byteLength >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  }
  return "utf-8";
}

/** UTF-16 BOM aware decoder: strict UTF-8 first, then a clean Windows-1252 fallback for legacy bank exports. */
export function decodeLocalText(bytes: Uint8Array): string {
  const encoding = detectTextEncoding(bytes);
  if (encoding !== "utf-8") return new TextDecoder(encoding).decode(bytes).replace(/^\uFEFF/, "");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function hasBinaryNullBytes(bytes: Uint8Array): boolean {
  if (isUtf16Bom(bytes)) return false;
  const limit = Math.min(bytes.byteLength, 8192);
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] === 0x00) return true;
  }
  return false;
}

export function fileExtensionName(fileName: string): string {
  const trimmed = fileName.trim().toLowerCase();
  const dot = trimmed.lastIndexOf(".");
  return dot >= 0 ? trimmed.slice(dot + 1) : "";
}

function message(lang: ContextLang, fr: string, en: string): string {
  return lang === "en" ? en : fr;
}

/**
 * Inspects file magic bytes and rejects deceptive extensions or corrupt binaries
 * (e.g. plain text claiming `.pdf`, corrupt binary claiming `.png`, binary claiming `.csv`).
 */
export function detectMagicKind(
  bytes: Uint8Array,
  fileName: string,
  mime: string,
  lang: ContextLang = "fr",
): MagicDetectionResult {
  if (bytes.byteLength === 0) {
    return { ok: false, error: message(lang, "Le fichier est vide.", "The file is empty.") };
  }

  const ext = fileExtensionName(fileName);
  const normMime = mime.trim().toLowerCase();
  const isPdfMagic = matchesBytes(bytes, PDF_MAGIC);
  const isPngMagic = matchesBytes(bytes, PNG_MAGIC);
  const isJpegMagic = matchesBytes(bytes, JPEG_MAGIC);

  if (ext === "pdf" || normMime === "application/pdf") {
    if (!isPdfMagic) {
      return {
        ok: false,
        claimedKind: "pdf",
        error: message(lang,
          "Le fichier déclaré comme PDF ne possède pas d’en-tête PDF valide.",
          "This file claims to be a PDF but has no valid PDF header."),
      };
    }
    return { ok: true, kind: "pdf", mimeType: "application/pdf" };
  }

  if (ext === "png" || normMime === "image/png") {
    if (!isPngMagic) {
      return {
        ok: false,
        claimedKind: "image",
        error: message(lang,
          "Le fichier déclaré comme PNG ne correspond pas à une image PNG valide.",
          "This file claims to be a PNG but is not a valid PNG image."),
      };
    }
    return { ok: true, kind: "image", mimeType: "image/png" };
  }

  if (ext === "jpg" || ext === "jpeg" || normMime === "image/jpeg") {
    if (!isJpegMagic) {
      return {
        ok: false,
        claimedKind: "image",
        error: message(lang,
          "Le fichier déclaré comme JPEG ne correspond pas à une image JPEG valide.",
          "This file claims to be a JPEG but is not a valid JPEG image."),
      };
    }
    return { ok: true, kind: "image", mimeType: "image/jpeg" };
  }

  // Reject binary disguised under text extensions, while keeping real UTF-16 CSVs readable.
  const textFormat = TEXT_FORMATS[ext];
  if (textFormat) {
    if (isPdfMagic || isPngMagic || isJpegMagic || hasBinaryNullBytes(bytes)) {
      return {
        ok: false,
        claimedKind: textFormat.kind === "csv" ? "csv" : textFormat.kind === "markdown" ? "markdown" : "text",
        error: message(lang,
          "Ce fichier contient des données binaires incompatibles avec son extension texte.",
          "This file contains binary data that does not match its text extension."),
      };
    }
    return { ok: true, kind: textFormat.kind, mimeType: textFormat.mime };
  }

  // Extension-less or generic MIME: trust magic bytes first.
  if (isPdfMagic) return { ok: true, kind: "pdf", mimeType: "application/pdf" };
  if (isPngMagic) return { ok: true, kind: "image", mimeType: "image/png" };
  if (isJpegMagic) return { ok: true, kind: "image", mimeType: "image/jpeg" };

  if (hasBinaryNullBytes(bytes)) {
    return {
      ok: false,
      error: message(lang,
        "Format binaire non pris en charge (utilisez PDF, PNG, JPEG, CSV, Markdown ou texte).",
        "Unsupported binary format (use PDF, PNG, JPEG, CSV, Markdown, or text)."),
    };
  }

  if (normMime === "text/csv") return { ok: true, kind: "csv", mimeType: "text/csv" };
  if (normMime === "text/tab-separated-values") return { ok: true, kind: "csv", mimeType: "text/tab-separated-values" };
  if (normMime === "text/markdown") return { ok: true, kind: "markdown", mimeType: "text/markdown" };
  if (normMime === "text/calendar") return { ok: true, kind: "text", mimeType: "text/calendar" };
  if (normMime === "message/rfc822") return { ok: true, kind: "text", mimeType: "message/rfc822" };
  if (normMime === "text/html") return { ok: true, kind: "text", mimeType: "text/html" };
  return { ok: true, kind: "text", mimeType: "text/plain" };
}

/** Deterministic local 64-bit fingerprint (dual 32-bit FNV-1a hex) for dedup & replay safety. */
export function computeFingerprint(textOrBytes: string | Uint8Array): string {
  const bytes = typeof textOrBytes === "string" ? new TextEncoder().encode(textOrBytes) : textOrBytes;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    const b = bytes[i] ?? 0;
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b + ((i & 0xff) ^ 0xa5);
    h2 = Math.imul(h2, 0x01000193);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${part1}${part2}`;
}

let opaqueCounter = 0;

/** Opaque local identifier — never embeds file names, folder paths, or user text. */
export function makeSourceId(prefix = "src"): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "") || "src";
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${cleanPrefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  opaqueCounter += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}-${Date.now().toString(36)}-${opaqueCounter.toString(36)}-${rand}`;
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = DECODE_TIMEOUT_MS,
  timeoutMessage = "Délai dépassé lors de la lecture locale du fichier.",
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

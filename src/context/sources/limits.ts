import type { ContextLang, SourceKind } from "../types";
import { sampleFingerprint } from "./mediaUtils";

/** Realistic local caps for an 8 GB Mac — never blocks the main thread or blows RAM. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB (video / audio)
export const MAX_TEXT_BYTES = 512 * 1024; // 512 KB
export const MAX_PDF_PAGES = 50;
export const MAX_CSV_ROWS = 5000;
export const MAX_IMAGE_PIXELS = 25_000_000; // 25 MP
export const DECODE_TIMEOUT_MS = 10_000;
export type DetectedBinaryOrTextKind = "pdf" | "image" | "video" | "audio" | "csv" | "markdown" | "code" | "doc" | "text";
export type TextEncoding = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
export type MagicDetectionResult =
  | { ok: true; kind: DetectedBinaryOrTextKind; mimeType: string }
  | { ok: false; error: string; claimedKind?: SourceKind };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;
const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;
const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3] as const;
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0] as const;
const MP3_SECONDS = new Set([0xfb, 0xf3, 0xf2, 0xfa]);
const TEXT_FORMATS: Record<string, { kind: DetectedBinaryOrTextKind; mime: string }> = {
  csv: { kind: "csv", mime: "text/csv" }, tsv: { kind: "csv", mime: "text/tab-separated-values" },
  md: { kind: "markdown", mime: "text/markdown" }, markdown: { kind: "markdown", mime: "text/markdown" },
  txt: { kind: "text", mime: "text/plain" }, eml: { kind: "text", mime: "message/rfc822" },
  html: { kind: "text", mime: "text/html" }, htm: { kind: "text", mime: "text/html" },
  ics: { kind: "text", mime: "text/calendar" }, ical: { kind: "text", mime: "text/calendar" }, vcs: { kind: "text", mime: "text/calendar" },
};
const CODE_MIMES: Record<string, string> = {
  json: "application/json", yaml: "application/yaml", yml: "application/yaml", xml: "application/xml",
  ts: "text/typescript", tsx: "text/typescript", js: "text/javascript", jsx: "text/javascript", mjs: "text/javascript",
  py: "text/x-python", rs: "text/x-rust", go: "text/x-go", java: "text/x-java", c: "text/x-c", cpp: "text/x-c", h: "text/x-c",
  css: "text/css", scss: "text/x-scss", sql: "application/sql", sh: "application/x-sh", toml: "application/toml",
  ini: "text/plain", env: "text/plain", log: "text/plain",
};
const IMAGE_MIMES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  avif: "image/avif", heic: "image/heic", heif: "image/heif", bmp: "image/bmp", ico: "image/x-icon", svg: "image/svg+xml",
};
const FTYP_IMAGE_BRANDS = new Set(["avif", "avis", "heic", "heix", "hevc", "hevx", "heif", "mif1", "msf1"]);
const VIDEO_EXTS = new Set(["mp4", "m4v", "mov", "webm", "mkv", "avi", "ogv"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "oga", "opus", "m4a", "flac", "aac", "weba"]);
const OFFICE_MIMES: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text", doc: "application/msword",
};

export function imageExtensionMime(ext: string): string | undefined { return IMAGE_MIMES[ext]; }
export function mediaExtensionKind(ext: string): "video" | "audio" | null {
  return VIDEO_EXTS.has(ext) ? "video" : AUDIO_EXTS.has(ext) ? "audio" : null;
}
function matchesBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  for (let i = 0; i < signature.length; i += 1) if (bytes[i] !== signature[i]) return false;
  return true;
}
function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  for (let i = 0; i < text.length; i += 1) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
}
function readAscii4(bytes: Uint8Array, offset: number): string {
  if (bytes.byteLength < offset + 4) return "";
  return String.fromCharCode(bytes[offset] ?? 0, bytes[offset + 1] ?? 0, bytes[offset + 2] ?? 0, bytes[offset + 3] ?? 0);
}
function isSvgHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.byteLength, 1024);
  let i = 0;
  while (i < limit && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i += 1;
  if (i >= limit || bytes[i] !== 0x3c) return false;
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(i, limit)).toLowerCase();
  return head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"));
}

interface SniffResult { kind: DetectedBinaryOrTextKind; mimeType: string; }
/** O(1) magic-byte / header signature inspection for every supported binary format. */
function sniffBinary(bytes: Uint8Array, ext: string, mime: string): SniffResult | null {
  if (matchesBytes(bytes, PDF_MAGIC)) return { kind: "pdf", mimeType: "application/pdf" };
  if (matchesBytes(bytes, PNG_MAGIC)) return { kind: "image", mimeType: "image/png" };
  if (matchesBytes(bytes, JPEG_MAGIC)) return { kind: "image", mimeType: "image/jpeg" };
  if (asciiAt(bytes, 0, "GIF87a") || asciiAt(bytes, 0, "GIF89a")) return { kind: "image", mimeType: "image/gif" };
  if (asciiAt(bytes, 0, "RIFF")) {
    if (asciiAt(bytes, 8, "WEBP")) return { kind: "image", mimeType: "image/webp" };
    if (asciiAt(bytes, 8, "WAVE")) return { kind: "audio", mimeType: "audio/wav" };
    if (asciiAt(bytes, 8, "AVI ")) return { kind: "video", mimeType: "video/x-msvideo" };
  }
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return { kind: "image", mimeType: "image/bmp" };
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return { kind: "image", mimeType: "image/x-icon" };
  if (asciiAt(bytes, 4, "ftyp")) {
    const brand = readAscii4(bytes, 8);
    if (FTYP_IMAGE_BRANDS.has(brand)) {
      const isAvif = brand === "avif" || brand === "avis";
      const isHeic = brand === "heic" || brand === "heix" || brand === "hevc" || brand === "hevx";
      return { kind: "image", mimeType: isAvif ? "image/avif" : isHeic ? "image/heic" : "image/heif" };
    }
    if (brand === "M4A " || ext === "m4a" || mime.startsWith("audio/")) return { kind: "audio", mimeType: "audio/mp4" };
    if (brand === "qt  " || ext === "mov") return { kind: "video", mimeType: "video/quicktime" };
    if (brand === "M4V " || ext === "m4v") return { kind: "video", mimeType: "video/x-m4v" };
    return { kind: "video", mimeType: "video/mp4" };
  }
  if (matchesBytes(bytes, EBML_MAGIC)) {
    if (ext === "weba" || mime.startsWith("audio/")) return { kind: "audio", mimeType: "audio/webm" };
    return { kind: "video", mimeType: ext === "mkv" ? "video/x-matroska" : "video/webm" };
  }
  if (asciiAt(bytes, 0, "OggS")) {
    return ext === "ogv" || mime.startsWith("video/")
      ? { kind: "video", mimeType: "video/ogg" } : { kind: "audio", mimeType: "audio/ogg" };
  }
  if (asciiAt(bytes, 0, "fLaC")) return { kind: "audio", mimeType: "audio/flac" };
  if (asciiAt(bytes, 0, "ID3") || (bytes[0] === 0xff && MP3_SECONDS.has(bytes[1] ?? 0))) return { kind: "audio", mimeType: "audio/mpeg" };
  if (bytes[0] === 0xff && (bytes[1] === 0xf1 || bytes[1] === 0xf9)) return { kind: "audio", mimeType: "audio/aac" };
  if (matchesBytes(bytes, ZIP_MAGIC)) return { kind: "doc", mimeType: "application/zip" };
  if (matchesBytes(bytes, OLE_MAGIC)) return { kind: "doc", mimeType: ext === "xls" ? "application/vnd.ms-excel" : ext === "ppt" ? "application/vnd.ms-powerpoint" : "application/msword" };
  return null;
}
function officeKindFromMime(mime: string): string {
  if (mime.includes("wordprocessingml")) return "docx";
  if (mime.includes("spreadsheetml")) return "xlsx";
  if (mime.includes("presentationml")) return "pptx";
  if (mime.includes("opendocument.text")) return "odt";
  return mime === "application/msword" ? "doc" : "";
}

/** UTF-16 text carries a BOM whose trailing byte is NUL; that is text, not a binary payload. */
export function isUtf16Bom(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 2) return false;
  return (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
}
/** Detects the byte order of a BOM-marked UTF-16 text file, else UTF-8 (legacy fallback happens at decode time). */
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
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("windows-1252").decode(bytes); }
}
function hasBinaryNullBytes(bytes: Uint8Array): boolean {
  if (isUtf16Bom(bytes)) return false;
  const limit = Math.min(bytes.byteLength, 8192);
  for (let i = 0; i < limit; i += 1) if (bytes[i] === 0x00) return true;
  return false;
}
export function fileExtensionName(fileName: string): string {
  const trimmed = fileName.trim().toLowerCase();
  const dot = trimmed.lastIndexOf(".");
  return dot >= 0 ? trimmed.slice(dot + 1) : "";
}
function message(lang: ContextLang, fr: string, en: string): string { return lang === "en" ? en : fr; }
function fail(lang: ContextLang, claimedKind: SourceKind | undefined, fr: string, en: string): MagicDetectionResult {
  const error = message(lang, fr, en);
  return claimedKind ? { ok: false, error, claimedKind } : { ok: false, error };
}

/**
 * Inspects file magic bytes and rejects deceptive extensions or corrupt binaries
 * (e.g. plain text claiming `.pdf`, corrupt binary claiming `.png`, binary claiming `.csv`).
 */
export function detectMagicKind(bytes: Uint8Array, fileName: string, mime: string, lang: ContextLang = "fr"): MagicDetectionResult {
  if (bytes.byteLength === 0) return fail(lang, undefined, "Le fichier est vide.", "The file is empty.");
  const ext = fileExtensionName(fileName);
  const normMime = mime.trim().toLowerCase();
  const sniff = sniffBinary(bytes, ext, normMime);

  if (ext === "pdf" || normMime === "application/pdf") {
    if (sniff?.kind !== "pdf") return fail(lang, "pdf", "Le fichier déclaré comme PDF ne possède pas d’en-tête PDF valide.", "This file claims to be a PDF but has no valid PDF header.");
    return { ok: true, kind: "pdf", mimeType: "application/pdf" };
  }
  const imageClaim = IMAGE_MIMES[ext] ?? (normMime === "image/jpg" ? "image/jpeg" : normMime.startsWith("image/") ? normMime : undefined);
  if (imageClaim) {
    if (imageClaim === "image/svg+xml") {
      if (!isSvgHeader(bytes)) return fail(lang, "image", "Le fichier SVG ne contient pas d’en-tête <svg> valide.", "This SVG file has no valid <svg> header.");
      return { ok: true, kind: "image", mimeType: "image/svg+xml" };
    }
    if (imageClaim === "image/png" && !matchesBytes(bytes, PNG_MAGIC)) {
      return fail(lang, "image", "Le fichier déclaré comme PNG ne correspond pas à une image PNG valide.", "This file claims to be a PNG but is not a valid PNG image.");
    }
    if (imageClaim === "image/jpeg" && !matchesBytes(bytes, JPEG_MAGIC)) {
      return fail(lang, "image", "Le fichier déclaré comme JPEG ne correspond pas à une image JPEG valide.", "This file claims to be a JPEG but is not a valid JPEG image.");
    }
    if (!sniff || sniff.kind !== "image") return fail(lang, "image", "Le fichier déclaré comme image ne correspond pas à une image valide.", "This file claims to be an image but is not a valid image.");
    const ftypImage = sniff.mimeType === "image/avif" || sniff.mimeType === "image/heic" || sniff.mimeType === "image/heif";
    const matches = sniff.mimeType === imageClaim || (ftypImage && (imageClaim === "image/avif" || imageClaim === "image/heic" || imageClaim === "image/heif"));
    if (!matches && normMime !== "image/*") {
      return fail(lang, "image", "Le fichier déclaré comme image ne correspond pas au format annoncé.", "This file claims to be an image but does not match its announced format.");
    }
    return { ok: true, kind: "image", mimeType: sniff.mimeType };
  }
  const audioMime = normMime.startsWith("audio/");
  if (normMime.startsWith("video/") || (VIDEO_EXTS.has(ext) && !audioMime)) {
    if (!sniff || sniff.kind !== "video") return fail(lang, "video", "Le fichier vidéo ne correspond pas à un format vidéo valide (MP4, MOV, WebM, AVI, OGV).", "This video file has no valid video header (MP4, MOV, WebM, AVI, OGV).");
    return { ok: true, kind: "video", mimeType: sniff.mimeType };
  }
  if (audioMime || AUDIO_EXTS.has(ext)) {
    if (!sniff || sniff.kind !== "audio") return fail(lang, "audio", "Le fichier audio ne correspond pas à un format audio valide (MP3, WAV, OGG, M4A, FLAC, AAC).", "This audio file has no valid audio header (MP3, WAV, OGG, M4A, FLAC, AAC).");
    return { ok: true, kind: "audio", mimeType: sniff.mimeType };
  }
  const officeKind = OFFICE_MIMES[ext] ? ext : officeKindFromMime(normMime);
  if (officeKind) {
    const mimeType = OFFICE_MIMES[officeKind] ?? "application/octet-stream";
    if (officeKind === "doc") {
      if (sniff?.mimeType !== "application/msword") return fail(lang, "doc", "Le fichier .doc ne correspond pas à un document Word valide.", "This .doc file has no valid Word header.");
      return { ok: true, kind: "doc", mimeType };
    }
    if (sniff?.mimeType !== "application/zip") {
      return fail(lang, officeKind === "xlsx" ? "csv" : "doc", "Le fichier Office déclaré ne possède pas d’en-tête ZIP valide.", "This Office file has no valid ZIP header.");
    }
    return { ok: true, kind: officeKind === "xlsx" ? "csv" : "doc", mimeType };
  }
  // Reject binary disguised under text/code extensions, while keeping real UTF-16 CSVs readable.
  const codeMime = CODE_MIMES[ext];
  const textFormat = TEXT_FORMATS[ext] ?? (codeMime ? { kind: "code" as const, mime: codeMime } : undefined);
  if (textFormat) {
    const strongSniff = sniff !== null && sniff.mimeType !== "image/bmp" && sniff.mimeType !== "image/x-icon";
    if (strongSniff || hasBinaryNullBytes(bytes)) {
      return fail(lang, textFormat.kind, "Ce fichier contient des données binaires incompatibles avec son extension texte.", "This file contains binary data that does not match its text extension.");
    }
    return { ok: true, kind: textFormat.kind, mimeType: textFormat.mime };
  }
  // Extension-less or generic MIME: trust magic bytes first.
  if (sniff) {
    if (sniff.mimeType === "application/zip") {
      return fail(lang, undefined, "Archive ZIP non prise en charge (formats Office .docx/.xlsx/.pptx/.odt uniquement).", "Unsupported ZIP archive (Office .docx/.xlsx/.pptx/.odt only).");
    }
    return { ok: true, kind: sniff.kind, mimeType: sniff.mimeType };
  }
  if (isSvgHeader(bytes)) return { ok: true, kind: "image", mimeType: "image/svg+xml" };
  if (hasBinaryNullBytes(bytes)) {
    return fail(lang, undefined, "Format binaire non pris en charge (utilisez PDF, image, vidéo, audio, Office, CSV, Markdown, code ou texte).", "Unsupported binary format (use PDF, image, video, audio, Office, CSV, Markdown, code, or text).");
  }
  if (normMime === "text/csv") return { ok: true, kind: "csv", mimeType: "text/csv" };
  if (normMime === "text/tab-separated-values") return { ok: true, kind: "csv", mimeType: "text/tab-separated-values" };
  if (normMime === "text/markdown") return { ok: true, kind: "markdown", mimeType: "text/markdown" };
  if (normMime === "text/calendar") return { ok: true, kind: "text", mimeType: "text/calendar" };
  if (normMime === "message/rfc822") return { ok: true, kind: "text", mimeType: "message/rfc822" };
  if (normMime === "text/html") return { ok: true, kind: "text", mimeType: "text/html" };
  if (normMime === "application/json" || normMime.endsWith("+json") || normMime.includes("yaml") || normMime.includes("xml") || normMime.startsWith("text/x-")) {
    return { ok: true, kind: "code", mimeType: normMime };
  }
  return { ok: true, kind: "text", mimeType: "text/plain" };
}

/** Deterministic local 64-bit fingerprint (dual 32-bit FNV-1a hex) for dedup & replay safety. */
export function computeFingerprint(textOrBytes: string | Uint8Array): string {
  const bytes = typeof textOrBytes === "string" ? new TextEncoder().encode(textOrBytes) : textOrBytes;
  if (bytes.byteLength > 16384) return sampleFingerprint(bytes);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    const b = bytes[i] ?? 0;
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ (b + ((i & 0xff) ^ 0xa5)), 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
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

export function utf8ByteLength(text: string): number { return new TextEncoder().encode(text).byteLength; }
export async function withTimeout<T>(promise: Promise<T>, timeoutMs = DECODE_TIMEOUT_MS, timeoutMessage = "Délai dépassé lors de la lecture locale du fichier."): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

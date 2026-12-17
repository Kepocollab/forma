import type { ContextLang, LocalSource, RetentionMode, SourceExcerpt } from "../types";
import { isPrivateColumnHeader, serializeCsvColumns } from "./csvReader";
import { computeFingerprint, fileExtensionName, makeSourceId } from "./limits";
import { extractDocxText, extractXlsxPreview, createTrackedObjectUrl } from "./mediaUtils";

export interface VideoOrAudioParams {
  ownerWorkspaceId: string; title: string; kind: "video" | "audio"; bytes: Uint8Array;
  sizeBytes: number; mimeType: string; objectUrl?: string; retention?: RetentionMode; lang?: ContextLang;
}
export interface OfficeDocParams {
  ownerWorkspaceId: string; title: string; bytes: Uint8Array;
  sizeBytes: number; mimeType: string; retention?: RetentionMode; lang?: ContextLang;
}

const MIME_FORMATS: Record<string, string> = {
  "video/mp4": "MP4", "video/quicktime": "MOV", "video/webm": "WebM", "video/x-msvideo": "AVI",
  "video/ogg": "OGV", "video/x-matroska": "MKV", "audio/mpeg": "MP3", "audio/wav": "WAV",
  "audio/ogg": "OGG", "audio/mp4": "M4A", "audio/flac": "FLAC", "audio/aac": "AAC", "audio/webm": "WebM",
};

function formatMediaSize(bytes: number, lang: ContextLang): string {
  const mo = bytes / (1024 * 1024);
  if (mo >= 1) return `${mo.toFixed(1)} ${lang === "en" ? "MB" : "Mo"}`;
  const ko = bytes / 1024;
  if (ko >= 1) return `${Math.round(ko)} ${lang === "en" ? "KB" : "Ko"}`;
  return `${bytes} ${lang === "en" ? "B" : "o"}`;
}
function mediaFormat(mimeType: string, title: string): string {
  const ext = fileExtensionName(title);
  if (ext) return ext.toUpperCase();
  return MIME_FORMATS[mimeType] ?? (mimeType.split("/")[1] ?? "MEDIA").toUpperCase();
}
function safeDocxText(bytes: Uint8Array): string { try { return extractDocxText(bytes); } catch { return ""; } }
function safeXlsxPreview(bytes: Uint8Array): ReturnType<typeof extractXlsxPreview> {
  try { return extractXlsxPreview(bytes); } catch { return null; }
}
function mediaFingerprint(bytes: Uint8Array, sizeBytes: number): string {
  const sample = bytes.byteLength > 4096 ? bytes.subarray(0, 4096) : bytes;
  return computeFingerprint(`${sizeBytes}:${computeFingerprint(sample)}`);
}

/** Zero-copy video/audio import: Blob URL preview + auto-selected metadata excerpt for AI awareness. */
export function readVideoOrAudioSource(params: VideoOrAudioParams): { source: LocalSource; excerpts: SourceExcerpt[] } {
  const t0 = performance.now();
  const lang = params.lang ?? "fr";
  const en = lang === "en";
  const sourceId = makeSourceId(params.kind === "video" ? "vid" : "aud");
  const hasFullBytes = params.bytes.byteLength === params.sizeBytes;
  const url = params.objectUrl ?? (hasFullBytes && typeof Blob !== "undefined"
    ? createTrackedObjectUrl(new Blob([new Uint8Array(params.bytes)], { type: params.mimeType }))
    : undefined);
  const format = mediaFormat(params.mimeType, params.title);
  const description = `${params.kind === "video" ? (en ? "Video" : "Vidéo") : "Audio"} ${format} · ${formatMediaSize(params.sizeBytes, lang)}`;
  const source: LocalSource = {
    id: sourceId, ownerWorkspaceId: params.ownerWorkspaceId, version: 1, kind: params.kind, title: params.title,
    availability: "ready", retention: params.retention ?? "memory",
    fingerprint: mediaFingerprint(params.bytes, params.sizeBytes),
    sizeBytes: params.sizeBytes, mimeType: params.mimeType,
    ...(url ? { objectUrl: url, previewDataUrl: url } : {}),
    addedAt: Date.now(), decodeMs: Number((performance.now() - t0).toFixed(2)),
  };
  const excerpt: SourceExcerpt = {
    id: makeSourceId("exc"), sourceId, version: 1, label: description,
    anchor: { kind: "text", start: 0, end: description.length, quote: description },
    text: description, selected: true,
  };
  return { source, excerpts: [excerpt] };
}

function officeError(
  params: OfficeDocParams, kind: "doc" | "csv", errorMessage: string,
): { source: LocalSource; excerpts: SourceExcerpt[] } {
  return {
    source: {
      id: makeSourceId("err"), ownerWorkspaceId: params.ownerWorkspaceId, version: 1, kind, title: params.title,
      availability: "error", retention: params.retention ?? "memory", fingerprint: computeFingerprint(params.bytes),
      sizeBytes: params.sizeBytes, mimeType: params.mimeType, errorMessage, addedAt: Date.now(),
    },
    excerpts: [],
  };
}

/** Extracts real paragraphs from local `.docx` and real table rows from local `.xlsx` (ZIP, zero deps). */
export function readOfficeDocSource(params: OfficeDocParams): { source: LocalSource; excerpts: SourceExcerpt[] } {
  const t0 = performance.now();
  const lang = params.lang ?? "fr";
  const en = lang === "en";
  const ext = fileExtensionName(params.title);
  const mime = params.mimeType.toLowerCase();

  if (ext === "xlsx" || mime.includes("spreadsheetml")) {
    const preview = safeXlsxPreview(params.bytes);
    if (!preview) {
      return officeError(params, "csv", en ? "This spreadsheet is empty or unreadable." : "Ce classeur est vide ou illisible.");
    }
    const cols = preview.headers.map((header, index) => (isPrivateColumnHeader(header) ? -1 : index)).filter((index) => index >= 0);
    const csvText = serializeCsvColumns(preview.headers, preview.rows, cols, ";");
    const firstCol = cols[0] ?? 0;
    const sourceId = makeSourceId("csv");
    const source: LocalSource = {
      id: sourceId, ownerWorkspaceId: params.ownerWorkspaceId, version: 1, kind: "csv", title: params.title,
      availability: "ready", retention: params.retention ?? "memory", fingerprint: computeFingerprint(params.bytes),
      sizeBytes: params.sizeBytes, mimeType: params.mimeType || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      rowCount: preview.rows.length, columnCount: preview.headers.length, addedAt: Date.now(),
      decodeMs: Number((performance.now() - t0).toFixed(2)), rawText: csvText, csvHeaders: preview.headers, csvRows: preview.rows,
    };
    const excerpt: SourceExcerpt = {
      id: makeSourceId("exc"), sourceId, version: 1,
      label: en ? `Spreadsheet · ${preview.rows.length} rows` : `Feuille Excel · ${preview.rows.length} lignes`,
      anchor: { kind: "csv", row: 0, col: firstCol, header: preview.headers[firstCol] ?? "", rawValue: preview.rows[0]?.[firstCol] ?? "" },
      text: csvText, selected: cols.length > 0, includedColumns: cols,
    };
    return { source, excerpts: [excerpt] };
  }

  if (ext === "doc" || (!ext && mime === "application/msword")) {
    return officeError(params, "doc", en
      ? "Legacy .doc files are not supported — save as .docx."
      : "Le format .doc ancien n’est pas pris en charge — enregistrez en .docx.");
  }

  const isDocx = ext === "docx" || mime.includes("wordprocessingml");
  const text = isDocx ? safeDocxText(params.bytes) : "";
  if (isDocx && text.trim().length === 0) {
    return officeError(params, "doc", en ? "This Word document is empty or unreadable." : "Ce document Word est vide ou illisible.");
  }
  const sourceId = makeSourceId("doc");
  const fallback = `Document ${ext ? ext.toUpperCase() : "Office"} · ${formatMediaSize(params.sizeBytes, lang)}`;
  const body = text.trim().length > 0 ? text : fallback;
  const source: LocalSource = {
    id: sourceId, ownerWorkspaceId: params.ownerWorkspaceId, version: 1, kind: "doc", title: params.title,
    availability: "ready", retention: params.retention ?? "memory", fingerprint: computeFingerprint(params.bytes),
    sizeBytes: params.sizeBytes, mimeType: params.mimeType || "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    addedAt: Date.now(), decodeMs: Number((performance.now() - t0).toFixed(2)),
    ...(text.trim().length > 0 ? { rawText: text } : {}),
  };
  const excerpt: SourceExcerpt = {
    id: makeSourceId("exc"), sourceId, version: 1,
    label: isDocx ? (en ? "Word document" : "Document Word") : ext ? ext.toUpperCase() : "Document",
    anchor: { kind: "text", start: 0, end: body.length, quote: body.slice(0, 140) },
    text: body, selected: true,
  };
  return { source, excerpts: [excerpt] };
}

import type { ContextLang, LocalSource, RetentionMode, SourceExcerpt, SourceKind } from "../types";
import { readCsvSource } from "./csvReader";
import { readImageSource } from "./imageReader";
import {
  MAX_FILE_BYTES, MAX_MEDIA_BYTES, MAX_TEXT_BYTES, computeFingerprint, decodeLocalText,
  detectMagicKind, fileExtensionName, imageExtensionMime, isUtf16Bom, makeSourceId,
  mediaExtensionKind, utf8ByteLength,
} from "./limits";
import { readIcsSource } from "./icsReader";
import { readOfficeDocSource, readVideoOrAudioSource } from "./mediaReader";
import { createTrackedObjectUrl, prepareAiVisionDataUrl, revokeTrackedObjectUrl } from "./mediaUtils";
import { readPdfSource } from "./pdfReader";
import { emailToText, htmlToText, readTextSource } from "./textReader";

export interface ImportedSourceResult { source: LocalSource; excerpts: SourceExcerpt[]; }

function makeErrorSource(params: {
  ownerWorkspaceId: string;
  title: string;
  kind: SourceKind;
  sizeBytes: number;
  fingerprint: string;
  errorMessage: string;
  retention?: RetentionMode;
}): ImportedSourceResult {
  return {
    source: {
      id: makeSourceId("err"),
      ownerWorkspaceId: params.ownerWorkspaceId,
      version: 1,
      kind: params.kind,
      title: params.title,
      availability: "error",
      retention: params.retention ?? "memory",
      fingerprint: params.fingerprint,
      sizeBytes: params.sizeBytes,
      errorMessage: params.errorMessage,
      addedAt: Date.now(),
    },
    excerpts: [],
  };
}

function finish(result: ImportedSourceResult, t0: number): ImportedSourceResult {
  result.source.decodeMs = Number((performance.now() - t0).toFixed(2));
  return result;
}
/** Populates a compact Vision AI crop/keyframe off the critical drop path while the user types. */
function attachVision(source: LocalSource, url: string | undefined, kind: "image" | "video"): void {
  if (!url || typeof document === "undefined") return;
  void prepareAiVisionDataUrl(url, kind, source.mimeType).then((vision) => {
    if (vision.dataUrl) source.aiImageDataUrl = vision.dataUrl;
    if (vision.width) source.width = vision.width;
    if (vision.height) source.height = vision.height;
    if (vision.durationSec !== undefined) source.durationSec = vision.durationSec;
  }).catch(() => undefined);
}

/** Unified local file importer: validates size + magic bytes and dispatches locally without sending bytes remotely. */
export async function importLocalFile(
  file: File,
  ownerWorkspaceId: string,
  retention: RetentionMode = "memory",
  lang: ContextLang = "fr",
): Promise<ImportedSourceResult> {
  const t0 = performance.now();
  const title = file.name.trim() || "Document local";
  const ext = fileExtensionName(title);
  const mime = file.type.trim().toLowerCase();
  const mediaHint: "video" | "audio" | null = mime.startsWith("audio/") ? "audio" : mime.startsWith("video/") ? "video" : mediaExtensionKind(ext);
  const maxBytes = mediaHint ? MAX_MEDIA_BYTES : MAX_FILE_BYTES;
  if (file.size > maxBytes) {
    const limitFr = mediaHint ? "50 Mo" : "10 Mo", limitEn = mediaHint ? "50 MB" : "10 MB";
    return finish(makeErrorSource({
      ownerWorkspaceId, title, kind: mediaHint ?? "text", sizeBytes: file.size,
      fingerprint: computeFingerprint(`oversize:${file.size}`),
      errorMessage: lang === "en" ? `The file exceeds the local ${limitEn} limit.` : `Le fichier dépasse la limite locale de ${limitFr}.`,
      retention,
    }), t0);
  }
  // Video/audio: read only the first 16 KB header for O(1) magic detection — never load a 40 MB file into an ArrayBuffer.
  if (mediaHint) {
    const headerBytes = new Uint8Array(await file.slice(0, 16384).arrayBuffer());
    const detected = detectMagicKind(headerBytes, title, file.type, lang);
    if (!detected.ok) {
      return finish(makeErrorSource({
        ownerWorkspaceId, title, kind: detected.claimedKind ?? mediaHint, sizeBytes: file.size,
        fingerprint: computeFingerprint(headerBytes), errorMessage: detected.error, retention,
      }), t0);
    }
    const objectUrl = createTrackedObjectUrl(file);
    const result = readVideoOrAudioSource({
      ownerWorkspaceId, title,
      kind: detected.kind === "video" || detected.kind === "audio" ? detected.kind : mediaHint,
      bytes: headerBytes, sizeBytes: file.size, mimeType: detected.mimeType, objectUrl, retention, lang,
    });
    finish(result, t0);
    if (detected.kind === "video") attachVision(result.source, objectUrl, "video");
    return result;
  }

  const imageHint = mime.startsWith("image/") || Boolean(imageExtensionMime(ext));
  const imageUrl = imageHint ? createTrackedObjectUrl(file) : undefined;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectMagicKind(bytes, title, file.type, lang);

  if (!detected.ok) {
    revokeTrackedObjectUrl(imageUrl);
    return finish(makeErrorSource({
      ownerWorkspaceId, title, kind: detected.claimedKind ?? "text", sizeBytes: bytes.byteLength,
      fingerprint: computeFingerprint(bytes), errorMessage: detected.error, retention,
    }), t0);
  }

  if (detected.kind === "pdf") {
    revokeTrackedObjectUrl(imageUrl);
    return finish(await readPdfSource({ ownerWorkspaceId, title, bytes, sizeBytes: bytes.byteLength, retention }), t0);
  }

  if (detected.kind === "image") {
    const result = readImageSource({
      ownerWorkspaceId, title, bytes, sizeBytes: bytes.byteLength, mimeType: detected.mimeType,
      retention, ...(imageUrl ? { objectUrl: imageUrl } : {}),
    });
    if (result.source.availability !== "ready") revokeTrackedObjectUrl(imageUrl);
    else attachVision(result.source, result.source.objectUrl ?? result.source.previewDataUrl, "image");
    return finish(result, t0);
  }

  revokeTrackedObjectUrl(imageUrl);

  if (detected.kind === "doc" || detected.mimeType.includes("spreadsheetml")) {
    return finish(readOfficeDocSource({
      ownerWorkspaceId, title, bytes, sizeBytes: bytes.byteLength, mimeType: detected.mimeType, retention, lang,
    }), t0);
  }

  if (detected.kind === "video" || detected.kind === "audio") {
    const objectUrl = createTrackedObjectUrl(file);
    const result = readVideoOrAudioSource({
      ownerWorkspaceId, title, kind: detected.kind, bytes, sizeBytes: bytes.byteLength,
      mimeType: detected.mimeType, objectUrl, retention, lang,
    });
    finish(result, t0);
    if (detected.kind === "video") attachVision(result.source, objectUrl, "video");
    return result;
  }

  const isMail = ext === "eml" || detected.mimeType === "message/rfc822";
  const isHtml = ext === "html" || ext === "htm" || detected.mimeType === "text/html";
  const isIcs = detected.mimeType === "text/calendar";
  const largeText = lang === "en" ? "The text file exceeds the local 512 KB limit." : "Le fichier texte dépasse la limite locale de 512 Ko.";

  if (!isMail && !isHtml && !isIcs && bytes.byteLength > (isUtf16Bom(bytes) ? MAX_TEXT_BYTES * 2 + 2 : MAX_TEXT_BYTES)) {
    return finish(makeErrorSource({
      ownerWorkspaceId, title, kind: detected.kind, sizeBytes: bytes.byteLength,
      fingerprint: computeFingerprint(bytes), errorMessage: largeText, retention,
    }), t0);
  }

  const rawText = decodeLocalText(bytes);

  if (isIcs) {
    if (utf8ByteLength(rawText) > MAX_TEXT_BYTES) {
      return finish(makeErrorSource({
        ownerWorkspaceId, title, kind: "text", sizeBytes: bytes.byteLength,
        fingerprint: computeFingerprint(bytes), errorMessage: largeText, retention,
      }), t0);
    }
    return finish(readIcsSource({ ownerWorkspaceId, title, rawText, sizeBytes: bytes.byteLength, retention, lang }), t0);
  }

  // Email and HTML payloads are reduced to their readable text BEFORE the 512 KB cap,
  // so a 600 KB email with an inline logo signature is never rejected.
  if (isMail || isHtml) {
    const extracted = isMail ? emailToText(rawText) : htmlToText(rawText);
    if (extracted.trim().length === 0) {
      return finish(makeErrorSource({
        ownerWorkspaceId, title, kind: "text", sizeBytes: bytes.byteLength,
        fingerprint: computeFingerprint(rawText),
        errorMessage: lang === "en" ? "No readable text in this file." : "Aucun texte lisible dans ce fichier.",
        retention,
      }), t0);
    }
    if (utf8ByteLength(extracted) > MAX_TEXT_BYTES) {
      return finish(makeErrorSource({
        ownerWorkspaceId, title, kind: "text", sizeBytes: bytes.byteLength,
        fingerprint: computeFingerprint(extracted.slice(0, 1024)), errorMessage: largeText, retention,
      }), t0);
    }
    return finish(readTextSource({
      ownerWorkspaceId, title, rawText: extracted, kind: "text", sizeBytes: utf8ByteLength(extracted), retention,
    }), t0);
  }

  if (detected.kind === "csv") {
    return finish(readCsvSource({ ownerWorkspaceId, title, rawText, sizeBytes: bytes.byteLength, retention }), t0);
  }

  if (detected.kind === "code") {
    const result = readTextSource({ ownerWorkspaceId, title, rawText, kind: "text", sizeBytes: bytes.byteLength, retention });
    result.source.kind = "code";
    result.source.mimeType = detected.mimeType;
    return finish(result, t0);
  }

  return finish(readTextSource({ ownerWorkspaceId, title, rawText, kind: detected.kind, sizeBytes: bytes.byteLength, retention }), t0);
}

export function createPastedTextSource(params: {
  ownerWorkspaceId: string;
  title?: string;
  rawText: string;
  kind?: "text" | "markdown";
  retention?: RetentionMode;
}): ImportedSourceResult {
  const kind = params.kind ?? "text";
  const title = params.title?.trim() || "Note collée";
  const sizeBytes = utf8ByteLength(params.rawText);
  if (sizeBytes === 0 || params.rawText.trim().length === 0) {
    return makeErrorSource({
      ownerWorkspaceId: params.ownerWorkspaceId, title, kind, sizeBytes: 0,
      fingerprint: computeFingerprint(""), errorMessage: "Le texte collé est vide.", retention: params.retention,
    });
  }
  if (sizeBytes > MAX_TEXT_BYTES) {
    return makeErrorSource({
      ownerWorkspaceId: params.ownerWorkspaceId, title, kind, sizeBytes,
      fingerprint: computeFingerprint(params.rawText.slice(0, 1024)),
      errorMessage: "Le texte collé dépasse la limite locale de 512 Ko.", retention: params.retention,
    });
  }
  return readTextSource({
    ownerWorkspaceId: params.ownerWorkspaceId, title, rawText: params.rawText, kind, sizeBytes, retention: params.retention,
  });
}

export function createPastedImageSource(params: {
  ownerWorkspaceId: string;
  title?: string;
  bytes: Uint8Array;
  mimeType?: string;
  retention?: RetentionMode;
}): ImportedSourceResult {
  const result = readImageSource({
    ownerWorkspaceId: params.ownerWorkspaceId,
    title: params.title?.trim() || "Capture collée",
    bytes: params.bytes,
    sizeBytes: params.bytes.byteLength,
    mimeType: params.mimeType,
    retention: params.retention,
  });
  if (result.source.availability === "ready") attachVision(result.source, result.source.objectUrl ?? result.source.previewDataUrl, "image");
  return result;
}

/**
 * Returns strictly the text of currently selected excerpts whose owning source is ready.
 * Excluded excerpts, excluded CSV columns, and detached/errored sources are never returned.
 */
export function getSelectedExcerptsText(
  sources: readonly LocalSource[],
  excerpts: readonly SourceExcerpt[],
): string {
  const readySourceIds = new Set(
    sources.filter((src) => src.availability === "ready").map((src) => src.id),
  );
  return excerpts
    .filter((exc) => exc.selected && readySourceIds.has(exc.sourceId) && exc.text.trim().length > 0)
    .map((exc) => exc.text)
    .join("\n\n");
}

export * from "./limits";
export * from "./csvReader";
export * from "./textReader";
export * from "./icsReader";
export * from "./pdfReader";
export * from "./imageReader";
export * from "./mediaReader";
export * from "./mediaUtils";
export * from "./workspaceMention";
export * from "./sampleBrief";
export * from "./contextDb";
export * from "./connectorsRegistry";

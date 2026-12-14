import type { ContextLang, LocalSource, RetentionMode, SourceExcerpt, SourceKind } from "../types";
import { readCsvSource } from "./csvReader";
import { readImageSource } from "./imageReader";
import {
  MAX_FILE_BYTES,
  MAX_TEXT_BYTES,
  computeFingerprint,
  decodeLocalText,
  detectMagicKind,
  fileExtensionName,
  isUtf16Bom,
  makeSourceId,
  utf8ByteLength,
} from "./limits";
import { readIcsSource } from "./icsReader";
import { readPdfSource } from "./pdfReader";
import { emailToText, htmlToText, readTextSource } from "./textReader";

export interface ImportedSourceResult {
  source: LocalSource;
  excerpts: SourceExcerpt[];
}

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

/**
 * Unified local file importer: validates size + magic bytes and dispatches to
 * `pdfReader`, `imageReader`, `csvReader`, `icsReader`, or `textReader` without ever sending bytes remotely.
 */
export async function importLocalFile(
  file: File,
  ownerWorkspaceId: string,
  retention: RetentionMode = "memory",
  lang: ContextLang = "fr",
): Promise<ImportedSourceResult> {
  const title = file.name.trim() || "Document local";
  if (file.size > MAX_FILE_BYTES) {
    return makeErrorSource({
      ownerWorkspaceId,
      title,
      kind: "text",
      sizeBytes: file.size,
      fingerprint: computeFingerprint(`oversize:${file.size}`),
      errorMessage: lang === "en" ? "The file exceeds the local 10 MB limit." : "Le fichier dépasse la limite locale de 10 Mo.",
      retention,
    });
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const detected = detectMagicKind(bytes, title, file.type, lang);

  if (!detected.ok) {
    return makeErrorSource({
      ownerWorkspaceId,
      title,
      kind: detected.claimedKind ?? "text",
      sizeBytes: bytes.byteLength,
      fingerprint: computeFingerprint(bytes),
      errorMessage: detected.error,
      retention,
    });
  }

  if (detected.kind === "pdf") {
    return readPdfSource({
      ownerWorkspaceId,
      title,
      bytes,
      sizeBytes: bytes.byteLength,
      retention,
    });
  }

  if (detected.kind === "image") {
    return readImageSource({
      ownerWorkspaceId,
      title,
      bytes,
      sizeBytes: bytes.byteLength,
      mimeType: detected.mimeType,
      retention,
    });
  }

  const ext = fileExtensionName(title);
  const isMail = ext === "eml" || detected.mimeType === "message/rfc822";
  const isHtml = ext === "html" || ext === "htm" || detected.mimeType === "text/html";
  const isIcs = detected.mimeType === "text/calendar";
  const largeText = lang === "en" ? "The text file exceeds the local 512 KB limit." : "Le fichier texte dépasse la limite locale de 512 Ko.";

  if (!isMail && !isHtml && !isIcs && bytes.byteLength > (isUtf16Bom(bytes) ? MAX_TEXT_BYTES * 2 + 2 : MAX_TEXT_BYTES)) {
    return makeErrorSource({
      ownerWorkspaceId,
      title,
      kind: detected.kind,
      sizeBytes: bytes.byteLength,
      fingerprint: computeFingerprint(bytes),
      errorMessage: largeText,
      retention,
    });
  }

  const rawText = decodeLocalText(bytes);

  if (isIcs) {
    if (utf8ByteLength(rawText) > MAX_TEXT_BYTES) {
      return makeErrorSource({
        ownerWorkspaceId,
        title,
        kind: "text",
        sizeBytes: bytes.byteLength,
        fingerprint: computeFingerprint(bytes),
        errorMessage: largeText,
        retention,
      });
    }
    return readIcsSource({
      ownerWorkspaceId,
      title,
      rawText,
      sizeBytes: bytes.byteLength,
      retention,
      lang,
    });
  }

  // Email and HTML payloads are reduced to their readable text BEFORE the 512 KB cap,
  // so a 600 KB email with an inline logo signature is never rejected.
  if (isMail || isHtml) {
    const extracted = isMail ? emailToText(rawText) : htmlToText(rawText);
    if (extracted.trim().length === 0) {
      return makeErrorSource({
        ownerWorkspaceId,
        title,
        kind: "text",
        sizeBytes: bytes.byteLength,
        fingerprint: computeFingerprint(rawText),
        errorMessage: lang === "en" ? "No readable text in this file." : "Aucun texte lisible dans ce fichier.",
        retention,
      });
    }
    if (utf8ByteLength(extracted) > MAX_TEXT_BYTES) {
      return makeErrorSource({
        ownerWorkspaceId,
        title,
        kind: "text",
        sizeBytes: bytes.byteLength,
        fingerprint: computeFingerprint(extracted.slice(0, 1024)),
        errorMessage: largeText,
        retention,
      });
    }
    return readTextSource({
      ownerWorkspaceId,
      title,
      rawText: extracted,
      kind: "text",
      sizeBytes: utf8ByteLength(extracted),
      retention,
    });
  }

  if (detected.kind === "csv") {
    return readCsvSource({
      ownerWorkspaceId,
      title,
      rawText,
      sizeBytes: bytes.byteLength,
      retention,
    });
  }

  return readTextSource({
    ownerWorkspaceId,
    title,
    rawText,
    kind: detected.kind,
    sizeBytes: bytes.byteLength,
    retention,
  });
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
      ownerWorkspaceId: params.ownerWorkspaceId,
      title,
      kind,
      sizeBytes: 0,
      fingerprint: computeFingerprint(""),
      errorMessage: "Le texte collé est vide.",
      retention: params.retention,
    });
  }

  if (sizeBytes > MAX_TEXT_BYTES) {
    return makeErrorSource({
      ownerWorkspaceId: params.ownerWorkspaceId,
      title,
      kind,
      sizeBytes,
      fingerprint: computeFingerprint(params.rawText.slice(0, 1024)),
      errorMessage: "Le texte collé dépasse la limite locale de 512 Ko.",
      retention: params.retention,
    });
  }

  return readTextSource({
    ownerWorkspaceId: params.ownerWorkspaceId,
    title,
    rawText: params.rawText,
    kind,
    sizeBytes,
    retention: params.retention,
  });
}

export function createPastedImageSource(params: {
  ownerWorkspaceId: string;
  title?: string;
  bytes: Uint8Array;
  mimeType?: string;
  retention?: RetentionMode;
}): ImportedSourceResult {
  return readImageSource({
    ownerWorkspaceId: params.ownerWorkspaceId,
    title: params.title?.trim() || "Capture collée",
    bytes: params.bytes,
    sizeBytes: params.bytes.byteLength,
    mimeType: params.mimeType,
    retention: params.retention,
  });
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
export * from "./workspaceMention";
export * from "./sampleBrief";
export * from "./contextDb";
export * from "./connectorsRegistry";

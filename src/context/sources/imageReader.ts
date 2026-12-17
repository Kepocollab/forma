import type { LocalSource, NormalizedRect, RetentionMode, SourceExcerpt } from "../types";
import { MAX_FILE_BYTES, MAX_IMAGE_PIXELS, computeFingerprint, detectMagicKind, makeSourceId } from "./limits";
import { createTrackedObjectUrl } from "./mediaUtils";

export interface LocalOcrCapability {
  available: boolean;
  reason: string;
}

const DEFAULT_REGION: NormalizedRect = [0, 0, 1, 1];

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}
function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (((bytes[offset] ?? 0) << 24) | ((bytes[offset + 1] ?? 0) << 16) | ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0)) >>> 0;
}
function readUint16LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}
function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (((bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16) | ((bytes[offset + 3] ?? 0) << 24)) >>> 0);
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 25) return null;
  const chunk = String.fromCharCode(bytes[12] ?? 0, bytes[13] ?? 0, bytes[14] ?? 0, bytes[15] ?? 0);
  if (chunk === "VP8X" && bytes.byteLength >= 30) {
    const width = ((bytes[24] ?? 0) | ((bytes[25] ?? 0) << 8) | ((bytes[26] ?? 0) << 16)) + 1;
    const height = ((bytes[27] ?? 0) | ((bytes[28] ?? 0) << 8) | ((bytes[29] ?? 0) << 16)) + 1;
    return { width, height };
  }
  if (chunk === "VP8L") {
    const bits = readUint32LE(bytes, 21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === "VP8 " && bytes.byteLength >= 30) {
    const width = readUint16LE(bytes, 26) & 0x3fff;
    const height = readUint16LE(bytes, 28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

/** Parses PNG/JPEG/GIF/WebP/BMP dimensions from binary headers O(1); SVG/AVIF/ICO fall back to 1×1. */
export function parseImageDimensions(bytes: Uint8Array, mimeType: string): { width: number; height: number } | null {
  if (mimeType === "image/png") {
    if (bytes.byteLength < 24) return null;
    const width = readUint32BE(bytes, 16);
    const height = readUint32BE(bytes, 20);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (mimeType === "image/jpeg") {
    let offset = 2;
    while (offset + 4 < bytes.byteLength) {
      if (bytes[offset] !== 0xff) break;
      let marker = bytes[offset + 1] ?? 0;
      while (marker === 0xff && offset + 2 < bytes.byteLength) {
        offset += 1;
        marker = bytes[offset + 1] ?? 0;
      }
      // Standalone markers without length (SOI, EOI, RST0..7, TEM)
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (offset + 4 > bytes.byteLength) break;
      const segLen = readUint16BE(bytes, offset + 2);
      if (segLen < 2 || offset + 2 + segLen > bytes.byteLength) break;
      const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 9 <= bytes.byteLength) {
        const height = readUint16BE(bytes, offset + 5);
        const width = readUint16BE(bytes, offset + 7);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      offset += 2 + segLen;
    }
    return null;
  }
  if (mimeType === "image/gif") {
    const width = bytes.byteLength >= 10 ? readUint16LE(bytes, 6) : 0;
    const height = bytes.byteLength >= 10 ? readUint16LE(bytes, 8) : 0;
    return width > 0 && height > 0 ? { width, height } : { width: 1, height: 1 };
  }
  if (mimeType === "image/webp") return parseWebpDimensions(bytes) ?? { width: 1, height: 1 };
  if (mimeType === "image/bmp") {
    if (bytes.byteLength >= 26) {
      const width = readUint32LE(bytes, 18);
      const height = Math.abs(readUint32LE(bytes, 22) | 0);
      if (width > 0 && height > 0) return { width, height };
    }
    return { width: 1, height: 1 };
  }
  return { width: 1, height: 1 };
}

function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += 8192) {
    const slice = bytes.subarray(i, Math.min(i + 8192, bytes.byteLength));
    chunks.push(String.fromCharCode(...slice));
  }
  const binaryStr = chunks.join("");
  if (typeof btoa === "function") return `data:${mimeType};base64,${btoa(binaryStr)}`;
  return `data:${mimeType};base64,${Buffer.from(bytes).toString("base64")}`;
}

function canUseBlobUrl(): boolean {
  return typeof document !== "undefined" && typeof Blob !== "undefined" &&
    typeof URL !== "undefined" && typeof URL.createObjectURL === "function";
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function normalizeImageRect(rect: NormalizedRect): NormalizedRect {
  const x = clamp01(rect[0]);
  const y = clamp01(rect[1]);
  const w = Math.max(0.01, Math.min(1 - x, clamp01(rect[2])));
  const h = Math.max(0.01, Math.min(1 - y, clamp01(rect[3])));
  return [x, y, w, h];
}

function buildImageError(params: {
  ownerWorkspaceId: string;
  title: string;
  bytes: Uint8Array;
  sizeBytes: number;
  mimeType?: string;
  retention?: RetentionMode;
  errorMessage: string;
}): { source: LocalSource; excerpts: SourceExcerpt[] } {
  return {
    source: {
      id: makeSourceId("img"),
      ownerWorkspaceId: params.ownerWorkspaceId,
      version: 1,
      kind: "image",
      title: params.title,
      availability: "error",
      retention: params.retention ?? "memory",
      fingerprint: computeFingerprint(params.bytes),
      sizeBytes: params.sizeBytes,
      ...(params.mimeType ? { mimeType: params.mimeType } : {}),
      errorMessage: params.errorMessage,
      addedAt: Date.now(),
    },
    excerpts: [],
  };
}

export function readImageSource(params: {
  ownerWorkspaceId: string;
  title: string;
  bytes: Uint8Array;
  sizeBytes: number;
  mimeType?: string;
  retention?: RetentionMode;
  objectUrl?: string;
}): { source: LocalSource; excerpts: SourceExcerpt[] } {
  const t0 = performance.now();
  if (params.sizeBytes > MAX_FILE_BYTES || params.bytes.byteLength > MAX_FILE_BYTES) {
    return buildImageError({ ...params, errorMessage: "L’image dépasse la limite locale de 10 Mo." });
  }
  const detected = detectMagicKind(params.bytes, params.title, params.mimeType ?? "");
  if (!detected.ok || detected.kind !== "image") {
    return buildImageError({
      ...params,
      errorMessage: detected.ok ? "Format d’image non pris en charge." : detected.error,
    });
  }
  const dims = parseImageDimensions(params.bytes, detected.mimeType);
  if (!dims) {
    return buildImageError({ ...params, mimeType: detected.mimeType, errorMessage: "Dimensions d’image illisibles ou fichier corrompu." });
  }
  if (dims.width * dims.height > MAX_IMAGE_PIXELS) {
    return buildImageError({ ...params, mimeType: detected.mimeType, errorMessage: "L’image dépasse la limite locale de 25 mégapixels." });
  }

  const sourceId = makeSourceId("img");
  // In the browser, zero-copy Blob URL preview avoids synchronous base64 encoding on multi-MB images.
  const blobUrl = params.objectUrl ?? (canUseBlobUrl()
    ? createTrackedObjectUrl(new Blob([new Uint8Array(params.bytes)], { type: detected.mimeType }))
    : undefined);
  const previewDataUrl = blobUrl ?? bytesToDataUrl(params.bytes, detected.mimeType);
  const description = `Image (${dims.width}×${dims.height}, ${detected.mimeType})`;

  const source: LocalSource = {
    id: sourceId,
    ownerWorkspaceId: params.ownerWorkspaceId,
    version: 1,
    kind: "image",
    title: params.title,
    availability: "ready",
    retention: params.retention ?? "memory",
    fingerprint: computeFingerprint(params.bytes),
    sizeBytes: params.sizeBytes,
    mimeType: detected.mimeType,
    width: dims.width,
    height: dims.height,
    previewDataUrl,
    ...(blobUrl ? { objectUrl: blobUrl } : {}),
    addedAt: Date.now(),
    decodeMs: Number((performance.now() - t0).toFixed(2)),
    imageRegion: DEFAULT_REGION,
  };

  const excerpt: SourceExcerpt = {
    id: makeSourceId("exc"),
    sourceId,
    version: 1,
    label: `Image (${dims.width}×${dims.height})`,
    anchor: { kind: "image", rect: DEFAULT_REGION },
    text: description,
    selected: true,
  };

  return { source, excerpts: [excerpt] };
}

/** Honestly reports whether local on-device browser OCR exists — never invents text or calls remote APIs. */
export function checkLocalOcrCapability(): LocalOcrCapability {
  const hasNativeDetector = typeof globalThis !== "undefined" && "TextDetector" in globalThis &&
    typeof (globalThis as { TextDetector?: unknown }).TextDetector === "function";
  if (hasNativeDetector) return { available: true, reason: "OCR local du navigateur disponible sur cet appareil." };
  return {
    available: false,
    reason: "OCR local non installé sur cet appareil — saisissez ou confirmez le texte lié à la zone sélectionnée.",
  };
}

/** Anchors user-confirmed text directly to a normalized image region. */
export function updateImageExcerptText(
  source: LocalSource,
  excerpt: SourceExcerpt,
  rect: NormalizedRect,
  confirmedText: string,
): { source: LocalSource; excerpt: SourceExcerpt } {
  const safeRect = normalizeImageRect(rect);
  const cleanText = confirmedText.trim();
  const nextSource: LocalSource = { ...source, version: source.version + 1, imageRegion: safeRect };
  const nextExcerpt: SourceExcerpt = {
    ...excerpt,
    version: excerpt.version + 1,
    anchor: {
      kind: "image",
      rect: safeRect,
      ...(cleanText.length > 0 ? { extractedText: cleanText } : {}),
    },
    text: cleanText,
    selected: cleanText.length > 0,
  };
  return { source: nextSource, excerpt: nextExcerpt };
}

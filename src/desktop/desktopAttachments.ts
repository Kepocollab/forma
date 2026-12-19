/**
 * Builds validated multimodal `LiveAttachmentPart[]` payloads from attached local sources.
 * Images are always transmitted as compact base64 `data:image/...;base64,...` URLs (never bare
 * metadata lines), respecting excerpt selection and the proxy's strict size/count caps.
 */
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { prepareAiVisionDataUrl } from "@/context/sources/mediaUtils";
import type { LiveAttachmentPart } from "@/engine/types";

const MAX_ATTACHMENTS = 6;
const MAX_ATTACHMENT_IMAGE_CHARS = 2_500_000;
const MAX_BYTES_FOR_RAW_FALLBACK = 1_800_000;
const IMAGE_DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);

export function isValidLiveImageDataUrl(url: string | undefined): url is string {
  return typeof url === "string" && url.length > 0 && url.length <= MAX_ATTACHMENT_IMAGE_CHARS && IMAGE_DATA_URL_RE.test(url);
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, Math.min(i + 8192, bytes.byteLength))));
  }
  const binary = chunks.join("");
  if (typeof btoa === "function") return btoa(binary);
  return Buffer.from(bytes).toString("base64");
}

function mimeFromDataUrl(dataUrl: string, fallback?: string): string {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,/i.exec(dataUrl);
  const raw = (match?.[1] ?? fallback ?? "image/jpeg").toLowerCase();
  return raw === "image/jpg" ? "image/jpeg" : raw;
}

async function readBlobUrlAsDataUrl(url: string, mimeHint?: string): Promise<string | undefined> {
  if (typeof fetch !== "function") return undefined;
  try {
    const response = await fetch(url);
    if (!response.ok) return undefined;
    const blob = await response.blob();
    if (blob.size === 0 || blob.size > MAX_BYTES_FOR_RAW_FALLBACK) return undefined;
    const rawMime = (blob.type || mimeHint || "image/png").toLowerCase();
    const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
    if (!ALLOWED_IMAGE_MIMES.has(mime)) return undefined;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;
    return isValidLiveImageDataUrl(dataUrl) ? dataUrl : undefined;
  } catch {
    return undefined;
  }
}

async function resolveImageDataUrl(source: LocalSource): Promise<string | undefined> {
  if (isValidLiveImageDataUrl(source.aiImageDataUrl)) return source.aiImageDataUrl;
  const preview = source.previewDataUrl;
  const blobUrl = source.objectUrl?.startsWith("blob:")
    ? source.objectUrl
    : preview?.startsWith("blob:")
      ? preview
      : undefined;
  if (!blobUrl && isValidLiveImageDataUrl(preview)) return preview;
  if (!blobUrl) return undefined;
  const vision = await prepareAiVisionDataUrl(blobUrl, "image", source.mimeType);
  if (isValidLiveImageDataUrl(vision.dataUrl)) {
    source.aiImageDataUrl = vision.dataUrl;
    return vision.dataUrl;
  }
  const rawDataUrl = await readBlobUrlAsDataUrl(blobUrl, source.mimeType);
  if (rawDataUrl) {
    source.aiImageDataUrl = rawDataUrl;
    return rawDataUrl;
  }
  return undefined;
}

function isSourceSelected(sourceId: string, excerpts: readonly SourceExcerpt[] | undefined): boolean {
  if (!excerpts || excerpts.length === 0) return true;
  const owned = excerpts.filter((item) => item.sourceId === sourceId);
  return owned.length === 0 || owned.some((item) => item.selected);
}

/**
 * Resolves compact multimodal `LiveAttachmentPart[]` entries for all ready, selected image
 * sources (and prepared video keyframes) so `/api/live` receives real image pixels.
 */
export async function buildLiveAttachments(
  sources: readonly LocalSource[] | undefined,
  excerpts?: readonly SourceExcerpt[] | undefined,
): Promise<LiveAttachmentPart[]> {
  if (!sources || sources.length === 0) return [];
  const parts: LiveAttachmentPart[] = [];
  for (const source of sources) {
    if (parts.length >= MAX_ATTACHMENTS) break;
    if (source.availability !== "ready" || !isSourceSelected(source.id, excerpts)) continue;
    if (source.kind === "image") {
      const dataUrl = await resolveImageDataUrl(source);
      if (!dataUrl) continue;
      parts.push({
        kind: "image",
        label: source.title.trim() || "Image",
        mimeType: mimeFromDataUrl(dataUrl, source.mimeType),
        dataUrl,
      });
    } else if (source.kind === "video" && isValidLiveImageDataUrl(source.aiImageDataUrl)) {
      parts.push({
        kind: "image",
        label: `${source.title.trim() || "Video"} (frame)`,
        mimeType: mimeFromDataUrl(source.aiImageDataUrl, "image/jpeg"),
        dataUrl: source.aiImageDataUrl,
      });
    }
  }
  return parts;
}

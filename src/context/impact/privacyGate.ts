import type { LocalSource, RemoteConsentItem, RemoteConsentRequest, SanitizedExportCheck, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import type { LiveAttachmentPart } from "@/engine/types";
import { inflateRawBytes } from "./inflateRaw";
import { serializeCsvColumns } from "../sources/csvReader";

const LIVE_IMAGE_DATA_URL = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,/i;
const MAX_LIVE_IMAGE_CHARS = 2_500_000;
const MAX_LIVE_TEXT_CHARS = 24_000;
const MAX_LIVE_ATTACHMENTS = 6;
export function mediaConsentItemId(sourceId: string): string { return `media-${sourceId}`; }
function validImageDataUrl(value?: string): string | undefined {
  return value && LIVE_IMAGE_DATA_URL.test(value) && value.length <= MAX_LIVE_IMAGE_CHARS ? value : undefined;
}
function clipLiveText(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= MAX_LIVE_TEXT_CHARS ? trimmed : `${trimmed.slice(0, MAX_LIVE_TEXT_CHARS)}…`;
}
/** True when a ready media source carries a real image/keyframe, bytes, or inspectable metadata. */
export function hasMediaAttachment(source: LocalSource): boolean {
  if (source.availability !== "ready") return false;
  if (source.kind === "image") return Boolean(source.aiImageDataUrl || source.objectUrl || source.previewDataUrl?.startsWith("data:image/"));
  if (source.kind === "video") return Boolean(source.aiImageDataUrl || source.objectUrl || (source.rawText?.trim().length ?? 0) > 0);
  if (source.kind === "audio") return Boolean(source.objectUrl || source.aiImageDataUrl || (source.rawText?.trim().length ?? 0) > 0 || source.durationSec !== undefined);
  return false;
}
function mediaLabel(source: LocalSource, withTitle: boolean): string {
  const bits: string[] = [source.kind === "image" ? "Image" : source.kind === "video" ? "Vidéo" : "Audio"];
  if (withTitle && source.title.trim()) bits.push(source.title.trim());
  if (source.width && source.height) bits.push(`${source.width}×${source.height} px`);
  if (source.durationSec !== undefined) bits.push(`${source.durationSec} s`);
  return bits.join(" · ");
}

function sourceTextContent(source: LocalSource, selected: readonly SourceExcerpt[]): string {
  if (source.kind === "csv") {
    const withColumns = selected.find((item) => Array.isArray(item.includedColumns));
    if (withColumns) {
      const csv = serializeCsvColumns(source.csvHeaders ?? [], source.csvRows ?? [], withColumns.includedColumns ?? [], ",");
      if (csv.trim()) return csv;
    }
    const fromExcerpts = selected.map((item) => item.text).filter((text) => text.trim()).join("\n\n");
    if (fromExcerpts) return fromExcerpts;
    const headers = source.csvHeaders ?? [];
    if (headers.length > 0 && source.csvRows) return serializeCsvColumns(headers, source.csvRows, headers.map((_, idx) => idx), ",");
    return source.rawText ?? "";
  }
  const fromExcerpts = selected.map((item) => item.text).filter((text) => text.trim()).join("\n\n");
  if (fromExcerpts) return fromExcerpts;
  if (source.kind === "pdf" && source.pdfPages?.length) return source.pdfPages.map((page) => page.text).filter(Boolean).join("\n\n");
  return source.rawText ?? "";
}

/** Builds strictly validated multimodal parts (Vision images + extracted text) from ready sources and selected excerpts. */
export function collectLiveAttachments(sources: readonly LocalSource[], excerpts: readonly SourceExcerpt[]): LiveAttachmentPart[] {
  const selectedBySource = new Map<string, SourceExcerpt[]>();
  for (const excerpt of excerpts) {
    if (!excerpt.selected) continue;
    const list = selectedBySource.get(excerpt.sourceId) ?? [];
    list.push(excerpt);
    selectedBySource.set(excerpt.sourceId, list);
  }
  const images: LiveAttachmentPart[] = [];
  const captions: LiveAttachmentPart[] = [];
  const texts: LiveAttachmentPart[] = [];
  for (const source of sources) {
    if (source.availability !== "ready") continue;
    const selected = selectedBySource.get(source.id) ?? [];
    const isVisual = source.kind === "image" || (source.kind === "video" && Boolean(source.aiImageDataUrl));
    if (isVisual) {
      const dataUrl = source.kind === "image"
        ? validImageDataUrl(source.aiImageDataUrl) ?? validImageDataUrl(source.previewDataUrl)
        : validImageDataUrl(source.aiImageDataUrl);
      if (dataUrl) images.push({ kind: "image", label: source.title, mimeType: "image/jpeg", dataUrl });
    }
    const hasMeta = Boolean((source.width && source.height) || source.durationSec !== undefined);
    if ((isVisual || (source.kind === "video" && hasMeta)) && hasMeta) {
      captions.push({ kind: "text", label: source.title, text: mediaLabel(source, true) });
    }
    if (source.kind === "image") continue;
    if (source.kind === "video" || source.kind === "audio") {
      const transcript = sourceTextContent(source, selected);
      if (transcript.trim()) texts.push({ kind: "text", label: source.title, mimeType: source.mimeType, text: clipLiveText(transcript) });
      else if (source.kind === "audio") texts.push({ kind: "text", label: source.title, mimeType: source.mimeType, text: mediaLabel(source, true) });
      continue;
    }
    if (!["text", "markdown", "code", "doc", "pdf", "csv"].includes(source.kind)) continue;
    const content = sourceTextContent(source, selected);
    if (content.trim()) texts.push({ kind: "text", label: source.title, mimeType: source.mimeType, text: clipLiveText(content) });
  }
  return [...images, ...captions, ...texts].slice(0, MAX_LIVE_ATTACHMENTS);
}

/** Builds a remote consent manifest containing ONLY selected excerpts (never excluded pages/columns/lines or detached sources). */
export function buildRemoteConsentRequest(params: {
  workspaceId: string;
  destination: string;
  actionLabel: string;
  prompt: string;
  sources: LocalSource[];
  excerpts: SourceExcerpt[];
  stateSummary?: Record<string, unknown>;
}): RemoteConsentRequest {
  const byId = new Map(params.sources.map((s) => [s.id, s]));
  const items: RemoteConsentItem[] = [];
  const cleanPrompt = params.prompt.trim();
  if (cleanPrompt.length > 0) {
    items.push({ id: "prompt", label: "Demande", kind: "prompt", preview: cleanPrompt, included: true });
  }

  for (const excerpt of params.excerpts) {
    if (!excerpt.selected) continue;
    const source = byId.get(excerpt.sourceId);
    if (!source || source.availability !== "ready") continue;
    let preview = excerpt.text;
    if (source.kind === "csv") {
      // Regenerate from the current approved columns. Never fall back to stale
      // preview text or split a quoted label / decimal into several cells.
      preview = serializeCsvColumns(source.csvHeaders ?? [], source.csvRows ?? [], excerpt.includedColumns ?? [], ",");
    }
    if (!preview.trim()) continue;
    // Page numbers identify a passage. An old excerpt label may contain text since removed.
    const label = excerpt.anchor.kind === "pdf" ? source.title + " · p. " + excerpt.anchor.page : source.title;
    const columns = source.kind === "csv" ? excerpt.includedColumns?.length : undefined;
    items.push({ id: excerpt.id, label, kind: "excerpt", preview, included: true, columns });
  }

  const addedMedia = new Set<string>();
  for (const source of params.sources) {
    if (addedMedia.has(source.id) || !hasMediaAttachment(source)) continue;
    addedMedia.add(source.id);
    items.push({ id: mediaConsentItemId(source.id), label: source.title, kind: "excerpt", preview: mediaLabel(source, false), included: true });
  }

  if (params.stateSummary && Object.keys(params.stateSummary).length > 0) {
    items.push({ id: "state", label: "État actuel", kind: "state", preview: JSON.stringify(params.stateSummary), included: true });
  }

  return {
    id: `consent-${params.workspaceId}-${Date.now().toString(36)}`,
    workspaceId: params.workspaceId,
    destination: params.destination,
    actionLabel: params.actionLabel,
    items,
  };
}

/** Builds the exact outbound string payload strictly from items where `included === true`. */
export function buildApprovedRemotePayload(request: RemoteConsentRequest): string {
  // Labels can contain file names, private workspace titles or an unedited first line.
  // Never send them or fall back to text that is absent from the consent screen.
  return request.items.filter(item => item.included).map(item => item.preview).join("\n\n");
}

function base64UrlToBytes(token: string): Uint8Array | null {
  try {
    const normalized = token.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch { return null; }
}
/** Extracts and decodes any `#forma=u.<b64>` or `#forma=d.<b64>` payloads synchronously for leak scanning. */
function decodeEmbeddedSharePayloads(content: string): string[] {
  const decoded: string[] = [];
  const matches = content.matchAll(/(?:#?forma=|\b)((?:d|u)\.[A-Za-z0-9_-]{8,})/g);
  const decoder = new TextDecoder("utf-8", { fatal: false });
  for (const m of matches) {
    const token = m[1];
    if (!token) continue;
    const raw = base64UrlToBytes(token.slice(2));
    if (!raw) continue;
    if (token.startsWith("d.")) { const inflated = inflateRawBytes(raw); if (inflated) decoded.push(decoder.decode(inflated)); }
    else decoded.push(decoder.decode(raw));
  }
  return decoded;
}
function extractForbiddenTokensFromText(text: string, into: Set<string>): void {
  const trimmed = text.trim();
  if (trimmed.length >= 6) into.add(trimmed);
  for (const line of trimmed.split(/\r?\n/)) { const clean = line.trim(); if (clean.length >= 6) into.add(clean); }
  // Canary / identifier / email-like / high-entropy tokens
  for (const match of trimmed.matchAll(/[A-Z][A-Z0-9_-]{4,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    if (match[0] && match[0].length >= 5) into.add(match[0]);
  }
}
/** With no selected columns, ordinary labels and amounts are not evidence of a leak. */
function extractDistinctCsvTokens(cell: string, into: Set<string>): void {
  for (const match of cell.matchAll(/\b[A-Z][A-Z0-9_-]{5,}\b|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    if (/[@\d_-]/.test(match[0])) into.add(match[0]);
  }
}
function collectForbiddenTokens(record: WorkspaceContextRecord): string[] {
  const forbidden = new Set<string>();
  const allowedText = record.excerpts.filter((e) => e.selected).map((e) => e.text).join("\n");
  for (const excerpt of record.excerpts) { if (!excerpt.selected) extractForbiddenTokensFromText(excerpt.text, forbidden); }
  for (const source of record.sources) {
    const sourceExcerpts = record.excerpts.filter((e) => e.sourceId === source.id);
    if (source.availability === "detached") {
      if (source.rawText) extractForbiddenTokensFromText(source.rawText, forbidden);
      for (const row of source.csvRows ?? []) for (const cell of row) extractForbiddenTokensFromText(cell, forbidden);
      for (const page of source.pdfPages ?? []) extractForbiddenTokensFromText(page.text, forbidden);
      continue;
    }
    if (source.kind === "csv" && source.csvHeaders && source.csvRows) {
      const selectedCols = new Set(sourceExcerpts.filter((e) => e.selected).flatMap((e) => e.includedColumns ?? []));
      if (selectedCols.size > 0) {
        source.csvHeaders.forEach((h, col) => { if (!selectedCols.has(col)) extractForbiddenTokensFromText(h, forbidden); });
        for (const row of source.csvRows) row.forEach((cell, col) => { if (!selectedCols.has(col)) extractForbiddenTokensFromText(cell, forbidden); });
      } else for (const row of source.csvRows) for (const cell of row) extractDistinctCsvTokens(cell, forbidden);
    }
    if (source.kind === "pdf" && source.pdfPages) {
      const selectedPages = new Set(sourceExcerpts.filter((e) => e.selected).flatMap((e) => e.includedPages ?? []));
      if (selectedPages.size > 0) for (const page of source.pdfPages) { if (!selectedPages.has(page.page)) extractForbiddenTokensFromText(page.text, forbidden); }
    }
  }
  // Never flag a token that was ALSO explicitly inside a selected excerpt
  return [...forbidden].filter((tok) => tok.length >= 5 && !allowedText.includes(tok));
}
/** Verifies exported content (plain text AND decoded `#forma=` share hashes) contains zero excluded local data. */
export function checkExportSafety(params: { content: string; record?: WorkspaceContextRecord; includeDerivedNotice?: boolean }): SanitizedExportCheck {
  const { content, record, includeDerivedNotice = true } = params;
  const leakedTokens: string[] = [];
  if (record) {
    const forbidden = collectForbiddenTokens(record);
    const corpus = [content, ...decodeEmbeddedSharePayloads(content)].join("\n");
    for (const token of forbidden) { if (corpus.includes(token)) leakedTokens.push(token); }
  }
  let redactedContent = content;
  for (const token of leakedTokens) redactedContent = redactedContent.split(token).join("[REDACTED]");
  const derivedValuesNotice = record?.hasPrivateSources && includeDerivedNotice
    ? (() => {
        const labels = record.facts.slice(0, 6).map((f) => `${f.label}: ${f.rawValue}`);
        return labels.length > 0
          ? `Ce partage contient des valeurs dérivées de vos documents locaux (${labels.join(" · ")}). Les extraits exclus ne sont pas inclus.`
          : "Ce partage contient des valeurs dérivées de vos documents locaux. Les extraits exclus ne sont pas inclus.";
      })()
    : undefined;
  if (leakedTokens.length > 0) {
    return { allowed: false, blockedReason: `Export bloqué : ${leakedTokens.length} élément(s) provenant d’extraits exclus ou oubliés détecté(s).`, ...(derivedValuesNotice ? { derivedValuesNotice } : {}), redactedContent, leakedTokens };
  }
  return { allowed: true, ...(derivedValuesNotice ? { derivedValuesNotice } : {}), redactedContent: content, leakedTokens: [] };
}

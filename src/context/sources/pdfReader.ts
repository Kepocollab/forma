import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { LocalSource, PdfPageContent, RetentionMode, SourceExcerpt } from "../types";
import {
  DECODE_TIMEOUT_MS,
  MAX_FILE_BYTES,
  MAX_PDF_PAGES,
  computeFingerprint,
  detectMagicKind,
  makeSourceId,
  withTimeout,
} from "./limits";
import { createTrackedObjectUrl } from "./mediaUtils";

const EXCLUDED_PDF_PAGE_RE =
  /volontairement\s+exclue|note\s+interne[^\n]*exclure|annexe\s+interne|ne\s+pas\s+inclure|internal\s+appendix|do\s+not\s+(?:include|share|send)\s+(?:this\s+)?(?:page|appendix)|not\s+for\s+(?:sharing|distribution)/i;

const THUMBNAIL_WIDTH_PX = 360;
const READER_WIDTH_PX = 760;

// Page arrays survive edits in memory but not IndexedDB cloning, excerpt
// projection or export. Never persist a second copy of the underlying PDF.
const originals = new WeakMap<PdfPageContent[], Uint8Array>();
let pending: Promise<void> = Promise.resolve();

export function previewLocalPage(pages: PdfPageContent[], number: number, signal: AbortSignal) {
  const render = pending.then(async () => {
    const bytes = originals.get(pages);
    if (!bytes || signal.aborted) return undefined;
    return renderPdfPagePreview(bytes, number);
  });
  // Avoid concurrent decoders when moving quickly through a 50-page file.
  pending = render.then(() => undefined, () => undefined);
  return render;
}

async function loadPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  if (typeof window !== "undefined" && !pdfjs.GlobalWorkerOptions.workerSrc) {
    const workerMod = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;
  }
  return pdfjs;
}

function isPasswordError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const record = err as { name?: unknown; code?: unknown; message?: unknown };
  if (record.name === "PasswordException") return true;
  if (record.code === 1 || record.code === 2) return true;
  return typeof record.message === "string" && /password/i.test(record.message);
}

function extractPageText(items: readonly unknown[]): string {
  const parts: string[] = [];
  for (const item of items) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as { str?: unknown; hasEOL?: unknown };
    if (typeof obj.str !== "string") continue;
    parts.push(obj.str);
    if (obj.hasEOL === true) parts.push("\n");
    else if (obj.str.length > 0 && !obj.str.endsWith(" ")) parts.push(" ");
  }
  return parts
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function renderPageToDataUrl(
  page: PDFPageProxy,
  targetCssWidth: number,
): Promise<string | undefined> {
  if (typeof document === "undefined" || typeof window === "undefined") return undefined;
  const baseViewport = page.getViewport({ scale: 1 });
  if (!(baseViewport.width > 0 && baseViewport.height > 0) || !Number.isFinite(baseViewport.width + baseViewport.height)) return undefined;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = Math.min(targetCssWidth * dpr / baseViewport.width, 2048 / baseViewport.height, 1536 / baseViewport.width);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  try {
    await page.render({ canvas, viewport }).promise;
    const webp = canvas.toDataURL("image/webp", 0.82);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return undefined;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function buildErrorPdfResult(params: {
  ownerWorkspaceId: string;
  title: string;
  bytes: Uint8Array;
  sizeBytes: number;
  retention?: RetentionMode;
  errorMessage: string;
}): { source: LocalSource; excerpts: SourceExcerpt[] } {
  return {
    source: {
      id: makeSourceId("pdf"),
      ownerWorkspaceId: params.ownerWorkspaceId,
      version: 1,
      kind: "pdf",
      title: params.title,
      availability: "error",
      retention: params.retention ?? "memory",
      fingerprint: computeFingerprint(params.bytes),
      sizeBytes: params.sizeBytes,
      mimeType: "application/pdf",
      errorMessage: params.errorMessage,
      addedAt: Date.now(),
    },
    excerpts: [],
  };
}

export function isExcludedPdfPageText(text: string): boolean {
  return EXCLUDED_PDF_PAGE_RE.test(text);
}

/**
 * Loads `pdfjs-dist` strictly on demand (zero top-level bundle cost on Home),
 * extracts per-page text, renders a crisp HiDPI thumbnail of page 1, and builds
 * one selectable excerpt per page (auto-excluding explicit internal/excluded annexes).
 */
export async function readPdfSource(params: {
  ownerWorkspaceId: string;
  title: string;
  bytes: Uint8Array;
  sizeBytes: number;
  retention?: RetentionMode;
}): Promise<{ source: LocalSource; excerpts: SourceExcerpt[] }> {
  if (params.sizeBytes > MAX_FILE_BYTES || params.bytes.byteLength > MAX_FILE_BYTES) {
    return buildErrorPdfResult({
      ...params,
      errorMessage: "Le fichier PDF dépasse la limite locale de 10 Mo.",
    });
  }

  const magic = detectMagicKind(params.bytes, params.title, "application/pdf");
  if (!magic.ok || magic.kind !== "pdf") {
    return buildErrorPdfResult({
      ...params,
      errorMessage: magic.ok ? "Format PDF invalide." : magic.error,
    });
  }

  let loadingTask: PDFDocumentLoadingTask | null = null;
  let pdfDoc: PDFDocumentProxy | null = null;
  try {
    const pdfjs = await loadPdfJs();
    loadingTask = pdfjs.getDocument({
      data: params.bytes.slice(),
      useSystemFonts: true,
    });
    pdfDoc = await withTimeout(
      loadingTask.promise,
      DECODE_TIMEOUT_MS,
      "Délai dépassé lors de la lecture du PDF.",
    );

    if (pdfDoc.numPages > MAX_PDF_PAGES) {
      return buildErrorPdfResult({
        ...params,
        errorMessage: `Le PDF dépasse la limite locale de ${MAX_PDF_PAGES} pages.`,
      });
    }

    const sourceId = makeSourceId("pdf");
    const pages: PdfPageContent[] = [];
    const excerpts: SourceExcerpt[] = [];
    let coverPreview: string | undefined;

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const text = extractPageText(textContent.items);
      const previewDataUrl = pageNum === 1 ? await renderPageToDataUrl(page, THUMBNAIL_WIDTH_PX) : undefined;
      if (pageNum === 1 && previewDataUrl) coverPreview = previewDataUrl;

      pages.push({
        page: pageNum,
        text,
        ...(previewDataUrl ? { previewDataUrl } : {}),
        width: Math.round(viewport.width),
        height: Math.round(viewport.height),
      });

      const excluded = isExcludedPdfPageText(text);
      excerpts.push({
        id: makeSourceId("exc"),
        sourceId,
        version: 1,
        label: excluded ? `Page ${pageNum} (annexe exclue)` : `Page ${pageNum}`,
        anchor: {
          kind: "pdf",
          page: pageNum,
          rect: [0, 0, 1, 1],
          quote: text.slice(0, 140),
        },
        text,
        selected: !excluded && text.length > 0,
        includedPages: [pageNum],
      });
      page.cleanup();
    }

    const pdfObjectUrl = typeof Blob !== "undefined"
      ? createTrackedObjectUrl(new Blob([new Uint8Array(params.bytes)], { type: "application/pdf" }))
      : undefined;
    const source: LocalSource = {
      id: sourceId,
      ownerWorkspaceId: params.ownerWorkspaceId,
      version: 1,
      kind: "pdf",
      title: params.title,
      availability: "ready",
      retention: params.retention ?? "memory",
      fingerprint: computeFingerprint(params.bytes),
      sizeBytes: params.sizeBytes,
      mimeType: "application/pdf",
      pageCount: pdfDoc.numPages,
      ...(coverPreview ? { previewDataUrl: coverPreview } : {}),
      ...(pdfObjectUrl ? { objectUrl: pdfObjectUrl } : {}),
      addedAt: Date.now(),
      rawText: pages.map((p) => p.text).filter(Boolean).join("\n\n"),
      pdfPages: pages,
    };

    originals.set(pages, params.bytes);
    return { source, excerpts };
  } catch (err: unknown) {
    const errorMessage = isPasswordError(err)
      ? "PDF protégé par mot de passe"
      : err instanceof Error && err.message.includes("Délai dépassé")
        ? err.message
        : "PDF corrompu ou illisible";
    return buildErrorPdfResult({ ...params, errorMessage });
  } finally {
    if (pdfDoc) await pdfDoc.cleanup().catch(() => undefined);
    if (loadingTask) await loadingTask.destroy().catch(() => undefined);
  }
}

/** Renders a specific PDF page on demand for the local source reader (~760px CSS width). */
export async function renderPdfPagePreview(
  bytes: Uint8Array,
  pageNumber: number,
  targetWidth = READER_WIDTH_PX,
): Promise<string | undefined> {
  if (typeof document === "undefined" || pageNumber < 1) return undefined;
  let loadingTask: PDFDocumentLoadingTask | null = null;
  let pdfDoc: PDFDocumentProxy | null = null;
  try {
    const pdfjs = await loadPdfJs();
    loadingTask = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: true });
    pdfDoc = await withTimeout(loadingTask.promise, DECODE_TIMEOUT_MS);
    if (pageNumber > pdfDoc.numPages) return undefined;
    const page = await pdfDoc.getPage(pageNumber);
    const url = await renderPageToDataUrl(page, targetWidth);
    page.cleanup();
    return url;
  } catch {
    return undefined;
  } finally {
    if (pdfDoc) await pdfDoc.cleanup().catch(() => undefined);
    if (loadingTask) await loadingTask.destroy().catch(() => undefined);
  }
}

import { AlertCircle, FileSpreadsheet, FileText, Image as ImageIcon, Layers, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { formatSourceKindLabel, getSourceCopy } from "./contextLabels";
import { includedPageNumbers, selectedPreview } from "./PdfPageView";

export interface SourceThumbChipProps {
  source: LocalSource;
  excerpts: ReadonlyArray<SourceExcerpt>;
  lang: ContextLang;
  onRemove: (id: string) => void;
  onInspect: (id: string, triggerEl?: HTMLElement | null) => void;
  onHover?: (id: string, rect: DOMRect) => void;
  onLeave?: () => void;
  onRetry?: (id: string) => void;
}

const HOVER_DELAY_MS = 180;

/** Warm matting never shows a broken-image glyph: a failed preview falls back to the kind icon. */
function ThumbImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <ImageIcon size={14} strokeWidth={1.7} />;
  return <img src={src} alt="" className="fc-thumb-img forma-img-reveal" onError={() => setFailed(true)} />;
}

function renderPreviewThumb(source: LocalSource, excerpt: SourceExcerpt | undefined) {
  if (source.availability === "error") {
    return (
      <span className="fc-thumb-box fc-thumb-error" aria-hidden="true">
        <AlertCircle size={15} strokeWidth={1.8} />
      </span>
    );
  }
  const preview = selectedPreview(source, excerpt);
  if (preview) {
    return (
      <span className="fc-thumb-box" aria-hidden="true">
        <ThumbImage key={preview} src={preview} />
      </span>
    );
  }
  if (source.kind === "csv") {
    const cols = source.csvHeaders?.slice(0, 3) ?? [];
    return (
      <span className="fc-thumb-box fc-thumb-grid" aria-hidden="true">
        {cols.length > 0 ? (
          <span className="fc-mini-grid">
            <span className="fc-mini-row fc-mini-head" />
            <span className="fc-mini-row" />
            <span className="fc-mini-row" />
          </span>
        ) : (
          <FileSpreadsheet size={14} strokeWidth={1.7} />
        )}
      </span>
    );
  }
  if (source.kind === "workspace") {
    return (
      <span className="fc-thumb-box" aria-hidden="true">
        <Layers size={14} strokeWidth={1.7} />
      </span>
    );
  }
  if (source.kind === "image") {
    return (
      <span className="fc-thumb-box" aria-hidden="true">
        <ImageIcon size={14} strokeWidth={1.7} />
      </span>
    );
  }
  const snippet = (excerpt?.text ?? source.rawText ?? "").trim();
  return (
    <span className="fc-thumb-box fc-thumb-doc" aria-hidden="true">
      {snippet ? (
        <span className="fc-mini-lines">
          <span className="fc-mini-line" />
          <span className="fc-mini-line fc-mini-line-short" />
        </span>
      ) : (
        <FileText size={14} strokeWidth={1.7} />
      )}
    </span>
  );
}

function getSourceMeta(source: LocalSource, excerpts: ReadonlyArray<SourceExcerpt>, lang: ContextLang): string {
  if (source.availability === "error") {
    return source.errorMessage ?? (lang === "fr" ? "Lecture impossible" : "Could not read");
  }
  if (source.availability === "detached") {
    return lang === "fr" ? "Détachée" : "Detached";
  }
  const primary = excerpts.find((e) => e.sourceId === source.id);
  if (source.kind === "pdf" && source.pageCount) {
    const inc = includedPageNumbers(source, excerpts).size;
    return `${inc}/${source.pageCount} p.`;
  }
  if (source.kind === "csv" && source.rowCount !== undefined) {
    const colCount = primary?.selected ? primary.includedColumns?.length ?? 0 : 0;
    return `${source.rowCount}×${colCount}`;
  }
  if (source.kind === "workspace" && source.referencedRevision !== undefined) {
    return `v${source.referencedRevision}`;
  }
  if (source.author) return source.author;
  return formatSourceKindLabel(source.kind, lang);
}

export function SourceThumbChip({
  source,
  excerpts,
  lang,
  onRemove,
  onInspect,
  onHover,
  onLeave,
  onRetry,
}: SourceThumbChipProps) {
  const copy = getSourceCopy(lang);
  const chipRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const returningFromReader = useRef(false);
  const hoverTimerRef = useRef<number | null>(null);
  const primaryExcerpt = excerpts.find((e) => e.sourceId === source.id && e.selected);
  const meta = getSourceMeta(source, excerpts, lang);
  const isError = source.availability === "error";

  useEffect(() => () => {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
  }, []);

  function scheduleHover(): void {
    if (!onHover || isError) return;
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      const rect = chipRef.current?.getBoundingClientRect();
      if (rect) onHover(source.id, rect);
    }, HOVER_DELAY_MS);
  }

  function cancelHover(): void {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    onLeave?.();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (event.key === "Escape") {
      cancelHover();
    }
  }

  return (
    <div
      ref={chipRef}
      data-testid={`source-chip-${source.id}`}
      data-availability={source.availability}
      onPointerEnter={event => { if (event.pointerType === "mouse") scheduleHover(); }}
      onPointerLeave={cancelHover}
      className="fc-source-chip"
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          cancelHover();
          returningFromReader.current = true;
          onInspect(source.id, triggerRef.current);
        }}
        onFocus={() => {
          if (returningFromReader.current) returningFromReader.current = false;
          else if (window.matchMedia("(hover:hover)").matches) scheduleHover();
        }}
        onBlur={cancelHover}
        onKeyDown={handleKeyDown}
        aria-label={`${source.title} (${meta})`}
        className="fc-source-chip-main forma-press"
      >
        {renderPreviewThumb(source, primaryExcerpt)}
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-[12.5px] font-medium leading-tight text-[var(--fg)]">
            {source.title}
          </span>
          <span className="mt-0.5 block truncate text-[12px] leading-tight tabular-nums text-[var(--fg-muted)]">
            {meta}
          </span>
        </span>
      </button>

      {isError && onRetry ? (
        <button
          type="button"
          onClick={() => onRetry(source.id)}
          aria-label={`${copy.retrySource} ${source.title}`}
          className="fc-source-chip-act forma-press"
        >
          <RotateCcw size={12} strokeWidth={1.8} aria-hidden="true" />
        </button>
      ) : null}

      <button
        type="button"
        data-testid={`source-chip-remove-${source.id}`}
        onClick={() => {
          cancelHover();
          onRemove(source.id);
        }}
        aria-label={`${copy.removeSource} ${source.title}`}
        className="fc-source-chip-act forma-press"
      >
        <X size={12} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

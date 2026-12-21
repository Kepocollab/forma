import {
  AlertCircle,
  AudioLines,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import type { ContextLang, LocalSource, SourceExcerpt, SourceKind } from "@/context/types";
import { revokeTrackedObjectUrl, simplifyAttachmentName } from "@/context/sources/mediaUtils";
import { getSourceCopy } from "./contextLabels";
import { includedPageNumbers, selectedPreview } from "./PdfPageView";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import "@/styles/attachmentBubble.css";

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

/** Formats seconds as m:ss (or h:mm:ss) for compact media metadata. */
export function formatMediaDuration(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return "";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${secs}` : `${minutes}:${secs}`;
}

function sourceExtension(source: LocalSource): string {
  const dot = source.title.lastIndexOf(".");
  if (dot > 0 && source.title.length - dot <= 8) {
    const ext = source.title.slice(dot + 1).replace(/[^a-z0-9]/gi, "").toUpperCase();
    if (ext) return ext;
  }
  const mime = source.mimeType?.split("/")[1]?.split(/[;+]/)[0]?.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return mime ?? "";
}

export function attachmentKindLabel(kind: SourceKind, lang: ContextLang): string {
  const fr = lang === "fr";
  switch (kind) {
    case "pdf": return "PDF";
    case "csv": return "CSV";
    case "image": return "Image";
    case "video": return fr ? "Vidéo" : "Video";
    case "audio": return "Audio";
    case "code": return "Code";
    case "markdown": return "Markdown";
    case "doc": return "Doc";
    case "text": return "Doc";
    case "workspace": return fr ? "Espace" : "Workspace";
  }
}

/** Compact one-line metadata displayed inside both the chip and the floating bubble header. */
export function attachmentMeta(source: LocalSource, excerpts: ReadonlyArray<SourceExcerpt>, lang: ContextLang): string {
  if (source.availability === "error") {
    return source.errorMessage ?? (lang === "fr" ? "Lecture impossible" : "Could not read");
  }
  if (source.availability === "detached") return lang === "fr" ? "Détachée" : "Detached";
  const primary = excerpts.find((e) => e.sourceId === source.id);
  switch (source.kind) {
    case "pdf": {
      const total = source.pageCount ?? source.pdfPages?.length;
      return total ? `PDF · ${includedPageNumbers(source, excerpts).size}/${total} p.` : "PDF";
    }
    case "csv": {
      if (source.rowCount !== undefined) {
        const cols = primary?.selected ? primary.includedColumns?.length ?? 0 : 0;
        return `CSV · ${source.rowCount}×${cols}`;
      }
      const cols = source.columnCount ?? source.csvHeaders?.length;
      return cols ? `CSV · ${cols} col.` : "CSV";
    }
    case "image": {
      const ext = sourceExtension(source) || "Image";
      return source.width && source.height ? `${ext} · ${source.width}×${source.height}` : ext;
    }
    case "video":
    case "audio": {
      const ext = sourceExtension(source) || attachmentKindLabel(source.kind, lang);
      const duration = formatMediaDuration(source.durationSec);
      return duration ? `${ext} · ${duration}` : ext;
    }
    case "code": return "Code";
    case "workspace":
      return source.referencedRevision !== undefined ? `v${source.referencedRevision}` : attachmentKindLabel(source.kind, lang);
    default:
      return source.author || "Doc";
  }
}

/** Warm matting never shows a broken-image glyph: failed URLs fall back to a secondary image, then the kind icon. */
function ThumbImage({ primary, fallback, icon }: { primary?: string; fallback?: string; icon: ReactNode }) {
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  const first = primary || fallback;
  const second = primary && fallback && fallback !== primary ? fallback : undefined;
  const src = stage === 0 ? first : stage === 1 ? second : undefined;
  if (!src) return <>{icon}</>;
  return (
    <img
      src={src}
      alt=""
      className="fc-thumb-img fcb-thumb-img forma-img-reveal"
      draggable={false}
      onError={() => setStage(stage === 0 && second ? 1 : 2)}
    />
  );
}

function renderPreviewThumb(source: LocalSource, excerpt: SourceExcerpt | undefined): ReactNode {
  if (source.availability === "error") {
    return (
      <span className="fc-thumb-box fcb-thumb fc-thumb-error" aria-hidden="true">
        <AlertCircle size={15} strokeWidth={1.8} />
      </span>
    );
  }
  const iconProps = { size: 15, strokeWidth: 1.7 } as const;
  if (source.kind === "image") {
    const primary = source.objectUrl || source.previewDataUrl;
    return (
      <span className="fc-thumb-box fcb-thumb" aria-hidden="true">
        <ThumbImage key={primary || source.id} primary={primary} fallback={source.previewDataUrl} icon={<ImageIcon {...iconProps} />} />
      </span>
    );
  }
  if (source.kind === "video") {
    return (
      <span className="fc-thumb-box fcb-thumb fcb-thumb-video" aria-hidden="true">
        <ThumbImage key={source.previewDataUrl || source.id} primary={source.previewDataUrl} icon={<Film {...iconProps} />} />
        <span className="fcb-thumb-play"><Play size={8} strokeWidth={0} fill="currentColor" /></span>
      </span>
    );
  }
  if (source.kind === "audio") {
    return <span className="fc-thumb-box fcb-thumb" aria-hidden="true"><AudioLines {...iconProps} /></span>;
  }
  if (source.kind === "csv") {
    return <span className="fc-thumb-box fcb-thumb" aria-hidden="true"><FileSpreadsheet {...iconProps} /></span>;
  }
  if (source.kind === "code") {
    return <span className="fc-thumb-box fcb-thumb" aria-hidden="true"><FileCode2 {...iconProps} /></span>;
  }
  if (source.kind === "workspace") {
    return <span className="fc-thumb-box fcb-thumb" aria-hidden="true"><Layers {...iconProps} /></span>;
  }
  const pdfPreview = source.kind === "pdf" ? selectedPreview(source, excerpt) : undefined;
  return (
    <span className="fc-thumb-box fcb-thumb fc-thumb-doc" aria-hidden="true">
      {pdfPreview
        ? <ThumbImage key={pdfPreview} primary={pdfPreview} icon={<FileText {...iconProps} />} />
        : <FileText {...iconProps} />}
    </span>
  );
}

export function SourceThumbChip({
  source,
  excerpts,
  lang,
  onRemove,
  onInspect,
  onLeave,
  onRetry,
}: SourceThumbChipProps) {
  const copy = getSourceCopy(lang);
  const chipRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const removeTimerRef = useRef<number | null>(null);
  const [removing, setRemoving] = useState(false);
  useEffect(() => () => {
    if (removeTimerRef.current !== null) {
      window.clearTimeout(removeTimerRef.current);
      removeTimerRef.current = null;
    }
  }, []);
  const primaryExcerpt = excerpts.find((e) => e.sourceId === source.id && e.selected);
  const meta = attachmentMeta(source, excerpts, lang);
  const displayName = simplifyAttachmentName(source.title, 20);
  const isError = source.availability === "error";

  function cancelHover(): void {
    onLeave?.();
  }

  function handleRemove(): void {
    if (removing) return;
    cancelHover();
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      revokeTrackedObjectUrl(source.objectUrl);
      onRemove(source.id);
      return;
    }
    setRemoving(true);
    removeTimerRef.current = window.setTimeout(() => {
      removeTimerRef.current = null;
      revokeTrackedObjectUrl(source.objectUrl);
      onRemove(source.id);
    }, 200);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (event.key === "Escape") cancelHover();
  }

  return (
    <div
      ref={chipRef}
      data-testid={`source-chip-${source.id}`}
      data-availability={source.availability}
      data-kind={source.kind}
      data-removing={removing ? "true" : undefined}
      className="fc-source-chip fcb-chip"
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          cancelHover();
          onInspect(source.id, triggerRef.current);
        }}
        onKeyDown={handleKeyDown}
        aria-label={`${source.title} (${meta})`}
        className="fc-source-chip-main fcb-chip-main forma-press"
      >
        {renderPreviewThumb(source, primaryExcerpt)}
        <span className="fcb-chip-copy">
          <span className="fcb-chip-name">{displayName}</span>
          <span className="fcb-chip-meta"><LiquidValue text={meta} /></span>
        </span>
      </button>

      {isError && onRetry ? (
        <button
          type="button"
          onClick={() => onRetry(source.id)}
          aria-label={`${copy.retrySource} ${source.title}`}
          className="fc-source-chip-act fcb-chip-act forma-press"
        >
          <RotateCcw size={12} strokeWidth={1.8} aria-hidden="true" />
        </button>
      ) : null}

      <button
        type="button"
        data-testid={`source-chip-remove-${source.id}`}
        onClick={handleRemove}
        aria-label={`${copy.removeSource} ${source.title}`}
        className="fc-source-chip-act fcb-chip-act forma-close-x forma-press"
      >
        <X size={12} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

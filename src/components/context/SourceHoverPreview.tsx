import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { includedPageNumbers, selectedPreview } from "./PdfPageView";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { formatBytes, formatSourceKindLabel, getSourceCopy } from "./contextLabels";
import { usePanelPresence } from "../studio/Popup";

export interface SourceHoverPreviewProps {
  source: LocalSource | null;
  excerpts: ReadonlyArray<SourceExcerpt>;
  anchorRect: DOMRect | null;
  lang: ContextLang;
  onClose?: () => void;
}

const CARD_WIDTH = 288;
const VIEWPORT_MARGIN = 12;
const OFFSET = 10;
const EXIT_MS = 150;

type Placement = "above" | "below";
interface Frame { left: number; top: number; placement: Placement; width: number }

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Placement is measured ONCE per hovered chip: above the chip whenever it fits,
 * otherwise below. It never re-flips while the pointer rests, so the passive
 * bubble cannot oscillate. `pointer-events: none` keeps the bubble inert.
 */
function measureFrame(card: HTMLElement, anchor: DOMRect): Frame {
  const width = Math.min(CARD_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
  const height = card.offsetHeight;
  const left = clamp(anchor.left, VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const aboveTop = anchor.top - OFFSET - height;
  const placement: Placement = aboveTop < VIEWPORT_MARGIN ? "below" : "above";
  const top = clamp(
    placement === "above" ? aboveTop : anchor.bottom + OFFSET,
    VIEWPORT_MARGIN,
    window.innerHeight - height - VIEWPORT_MARGIN,
  );
  return { left, top, placement, width };
}

export function SourceHoverPreview({
  source,
  excerpts,
  anchorRect,
  lang,
  onClose,
}: SourceHoverPreviewProps) {
  const copy = getSourceCopy(lang);
  const open = Boolean(source && anchorRect);
  const present = usePanelPresence(open, EXIT_MS);
  const retained = useRef<{ source: LocalSource; anchorRect: DOMRect; excerpts: ReadonlyArray<SourceExcerpt> } | null>(null);
  if (source && anchorRect) retained.current = { source, anchorRect, excerpts };
  const view = source && anchorRect ? { source, anchorRect, excerpts } : retained.current;
  const list = view?.excerpts ?? excerpts;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);

  useEffect(() => {
    if (!open || !onClose) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const anchor = view?.anchorRect ?? null;
  const viewId = view?.source.id ?? null;
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!open || !card || !anchor) return;
    setFrame(measureFrame(card, anchor));
  }, [open, present, anchor, viewId]);

  if (!present || !view) return null;

  const closing = !open;
  const activeExcerpt = list.find((e) => e.sourceId === view.source.id && e.selected);
  const preview = selectedPreview(view.source, activeExcerpt);
  const kindLabel = formatSourceKindLabel(view.source.kind, lang);

  return (
    <div
      ref={cardRef}
      role="tooltip"
      data-testid="source-hover-preview"
      data-placement={frame?.placement ?? "above"}
      data-ready={frame ? "true" : "false"}
      data-closing={closing ? "true" : undefined}
      style={frame ? { left: `${frame.left}px`, top: `${frame.top}px`, width: `${frame.width}px` } : undefined}
      className="fc-hover-preview forma-glass-tooltip"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[12.5px] font-semibold text-[var(--fg)]">{view.source.title}</span>
        <span className="shrink-0 text-[12px] tabular-nums text-[var(--fg-muted)]">
          {view.source.sizeBytes > 0 ? `${kindLabel} · ${formatBytes(view.source.sizeBytes)}` : kindLabel}
        </span>
      </div>

      {view.source.availability === "detached" ? (
        <p className="mt-2 text-[12px] leading-snug text-[var(--fg-muted)]">{copy.detachedTitle}</p>
      ) : view.source.kind === "pdf" ? (
        <div className="mt-2 space-y-2">
          {preview ? (
            <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-alt)]">
              <img src={preview} alt="" className="h-[116px] w-full object-cover object-top forma-img-reveal" />
            </div>
          ) : null}
          <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">
            {copy.pagesSelected(includedPageNumbers(view.source, list).size, view.source.pageCount ?? 1)}
          </p>
        </div>
      ) : view.source.kind === "csv" ? (
        <CsvMiniPreview source={view.source} primaryExcerpt={activeExcerpt} lang={lang} />
      ) : view.source.kind === "image" ? (
        <div className="mt-2 space-y-1.5">
          {view.source.previewDataUrl ? (
            <div className="relative overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-alt)]">
              <img src={view.source.previewDataUrl} alt="" className="h-[124px] w-full object-contain forma-img-reveal" />
              {view.source.imageRegion ? (
                <span
                  aria-hidden="true"
                  className="fc-region-box"
                  style={{
                    left: `${view.source.imageRegion[0] * 100}%`,
                    top: `${view.source.imageRegion[1] * 100}%`,
                    width: `${view.source.imageRegion[2] * 100}%`,
                    height: `${view.source.imageRegion[3] * 100}%`,
                  }}
                />
              ) : null}
            </div>
          ) : null}
          {activeExcerpt?.text ? (
            <p className="line-clamp-2 text-[12px] leading-snug text-[var(--fg-muted)]">{activeExcerpt.text}</p>
          ) : null}
        </div>
      ) : view.source.kind === "workspace" ? (
        <div className="mt-2 space-y-1">
          {view.source.referencedRevision !== undefined ? (
            <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">
              {lang === "fr" ? `Révision v${view.source.referencedRevision}` : `Revision v${view.source.referencedRevision}`}
            </p>
          ) : null}
          <p className="line-clamp-3 text-[12px] leading-snug text-[var(--fg)]">{activeExcerpt?.text ?? ""}</p>
        </div>
      ) : (
        <div className="mt-2 space-y-1">
          {view.source.author || view.source.timestamp ? (
            <p className="truncate text-[12px] text-[var(--fg-muted)]">
              {[view.source.author, view.source.timestamp].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          <p className="line-clamp-3 text-[12px] leading-snug text-[var(--fg)]">{activeExcerpt?.text ?? ""}</p>
        </div>
      )}
    </div>
  );
}

function CsvMiniPreview({ source, primaryExcerpt, lang }: {
  source: LocalSource;
  primaryExcerpt: SourceExcerpt | undefined;
  lang: ContextLang;
}) {
  const headers = source.csvHeaders ?? [];
  const rows = source.csvRows ?? [];
  const included = primaryExcerpt?.includedColumns ?? [];
  const visibleCols = included.filter((i) => i >= 0 && i < headers.length).slice(0, 4);
  const copy = getSourceCopy(lang);
  if (visibleCols.length === 0) {
    return <p className="mt-2 text-[12px] text-[var(--fg-muted)]">{copy.colsSelected(0, headers.length)}</p>;
  }
  return (
    <div className="mt-2 space-y-1.5">
      <div className="overflow-hidden rounded-[10px] border border-[var(--line)]">
        <table className="w-full border-collapse text-left text-[12px] tabular-nums">
          <thead>
            <tr className="bg-[var(--surface-alt)] text-[var(--fg-muted)]">
              {visibleCols.map((colIdx) => (
                <th key={colIdx} className="max-w-[82px] truncate px-2 py-1 font-medium">{headers[colIdx] ?? ""}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {rows.slice(0, 3).map((row, rowIdx) => (
              <tr key={rowIdx}>
                {visibleCols.map((colIdx) => (
                  <td key={colIdx} className="max-w-[82px] truncate px-2 py-1 text-[var(--fg)]">{row[colIdx] ?? ""}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">{copy.colsSelected(included.length, headers.length)}</p>
    </div>
  );
}

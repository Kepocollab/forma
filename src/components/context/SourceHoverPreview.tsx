import { useEffect } from "react";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { formatBytes, formatSourceKindLabel, getSourceCopy } from "./contextLabels";

export interface SourceHoverPreviewProps {
  source: LocalSource | null;
  excerpts: ReadonlyArray<SourceExcerpt>;
  anchorRect: DOMRect | null;
  lang: ContextLang;
  onClose?: () => void;
}

const CARD_WIDTH = 288;
const VIEWPORT_MARGIN = 12;

function computePosition(anchorRect: DOMRect): { left: number; top: number; placement: "above" | "below" } {
  if (typeof window === "undefined") {
    return { left: anchorRect.left, top: anchorRect.top - 12, placement: "above" };
  }
  const vw = window.innerWidth;
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - CARD_WIDTH - VIEWPORT_MARGIN);
  const left = Math.min(maxLeft, Math.max(VIEWPORT_MARGIN, anchorRect.left));
  const preferAbove = anchorRect.top > 240;
  if (preferAbove) {
    return { left, top: Math.max(VIEWPORT_MARGIN, anchorRect.top - 10), placement: "above" };
  }
  return { left, top: anchorRect.bottom + 10, placement: "below" };
}

export function SourceHoverPreview({
  source,
  excerpts,
  anchorRect,
  lang,
  onClose,
}: SourceHoverPreviewProps) {
  const copy = getSourceCopy(lang);

  useEffect(() => {
    if (!source || !onClose) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [source, onClose]);

  if (!source || !anchorRect) return null;

  const pos = computePosition(anchorRect);
  const primaryExcerpt = excerpts.find((e) => e.sourceId === source.id);
  const kindLabel = formatSourceKindLabel(source.kind, lang);

  return (
    <div
      role="tooltip"
      data-testid="source-hover-preview"
      data-placement={pos.placement}
      style={{ left: `${pos.left}px`, top: `${pos.top}px`, width: `${CARD_WIDTH}px` }}
      className="fc-hover-preview forma-glass-tooltip"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[12.5px] font-semibold text-[var(--fg)]">{source.title}</span>
        <span className="shrink-0 text-[12px] tabular-nums text-[var(--fg-muted)]">
          {source.sizeBytes > 0 ? `${kindLabel} · ${formatBytes(source.sizeBytes)}` : kindLabel}
        </span>
      </div>

      {source.availability === "detached" ? (
        <p className="mt-2 text-[12px] leading-snug text-[var(--fg-muted)]">{copy.detachedTitle}</p>
      ) : source.kind === "pdf" ? (
        <div className="mt-2 space-y-2">
          {source.previewDataUrl || source.pdfPages?.[0]?.previewDataUrl ? (
            <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-alt)]">
              <img
                src={source.previewDataUrl ?? source.pdfPages?.[0]?.previewDataUrl}
                alt=""
                className="h-[116px] w-full object-cover object-top"
              />
            </div>
          ) : null}
          <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">
            {copy.pagesSelected(
              primaryExcerpt?.includedPages?.length ?? source.pageCount ?? 1,
              source.pageCount ?? 1,
            )}
          </p>
        </div>
      ) : source.kind === "csv" ? (
        <CsvMiniPreview source={source} primaryExcerpt={primaryExcerpt} lang={lang} />
      ) : source.kind === "image" ? (
        <div className="mt-2 space-y-1.5">
          {source.previewDataUrl ? (
            <div className="relative overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--surface-alt)]">
              <img src={source.previewDataUrl} alt="" className="h-[124px] w-full object-contain" />
              {source.imageRegion ? (
                <span
                  aria-hidden="true"
                  className="fc-region-box"
                  style={{
                    left: `${source.imageRegion[0] * 100}%`,
                    top: `${source.imageRegion[1] * 100}%`,
                    width: `${source.imageRegion[2] * 100}%`,
                    height: `${source.imageRegion[3] * 100}%`,
                  }}
                />
              ) : null}
            </div>
          ) : null}
          {primaryExcerpt?.text ? (
            <p className="line-clamp-2 text-[12px] leading-snug text-[var(--fg-muted)]">{primaryExcerpt.text}</p>
          ) : null}
        </div>
      ) : source.kind === "workspace" ? (
        <div className="mt-2 space-y-1">
          {source.referencedRevision !== undefined ? (
            <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">
              {lang === "fr" ? `Révision v${source.referencedRevision}` : `Revision v${source.referencedRevision}`}
            </p>
          ) : null}
          <p className="line-clamp-3 text-[12px] leading-snug text-[var(--fg)]">
            {primaryExcerpt?.text ?? source.rawText ?? ""}
          </p>
        </div>
      ) : (
        <div className="mt-2 space-y-1">
          {source.author || source.timestamp ? (
            <p className="truncate text-[12px] text-[var(--fg-muted)]">
              {[source.author, source.timestamp].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          <p className="line-clamp-3 text-[12px] leading-snug text-[var(--fg)]">
            {primaryExcerpt?.text ?? source.rawText ?? ""}
          </p>
        </div>
      )}
    </div>
  );
}

function CsvMiniPreview({
  source,
  primaryExcerpt,
  lang,
}: {
  source: LocalSource;
  primaryExcerpt: SourceExcerpt | undefined;
  lang: ContextLang;
}) {
  const headers = source.csvHeaders ?? [];
  const rows = source.csvRows ?? [];
  const included = primaryExcerpt?.includedColumns ?? headers.map((_, i) => i);
  const visibleCols = included.filter((i) => i >= 0 && i < headers.length).slice(0, 4);
  const copy = getSourceCopy(lang);

  if (visibleCols.length === 0) {
    return (
      <p className="mt-2 text-[12px] text-[var(--fg-muted)]">
        {copy.colsSelected(0, headers.length)}
      </p>
    );
  }

  return (
    <div className="mt-2 space-y-1.5">
      <div className="overflow-hidden rounded-[10px] border border-[var(--line)]">
        <table className="w-full border-collapse text-left text-[12px] tabular-nums">
          <thead>
            <tr className="bg-[var(--surface-alt)] text-[var(--fg-muted)]">
              {visibleCols.map((colIdx) => (
                <th key={colIdx} className="max-w-[82px] truncate px-2 py-1 font-medium">
                  {headers[colIdx] ?? ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {rows.slice(0, 3).map((row, rowIdx) => (
              <tr key={rowIdx}>
                {visibleCols.map((colIdx) => (
                  <td key={colIdx} className="max-w-[82px] truncate px-2 py-1 text-[var(--fg)]">
                    {row[colIdx] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12px] tabular-nums text-[var(--fg-muted)]">
        {copy.colsSelected(included.length, headers.length)}
      </p>
    </div>
  );
}

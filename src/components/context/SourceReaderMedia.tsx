import { DraftFactList } from "./DraftFactList";
import { ImageOff, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { DraftReview } from "@/hooks/workspaceChoices";
import type { ContextLang, LocalSource, NormalizedRect, SourceExcerpt } from "@/context/types";
import { getSourceCopy } from "./contextLabels";

const REGION_PRESETS: ReadonlyArray<{ id: string; fr: string; en: string; rect: NormalizedRect }> = [
  { id: "full", fr: "Tout", en: "Full", rect: [0, 0, 1, 1] },
  { id: "top", fr: "Haut", en: "Top", rect: [0.05, 0.05, 0.9, 0.44] },
  { id: "center", fr: "Centre", en: "Center", rect: [0.1, 0.25, 0.8, 0.5] },
];

export interface ImageInspectorProps {
  source: LocalSource;
  excerpts: ReadonlyArray<SourceExcerpt>;
  lang: ContextLang;
  onUpdateImageRegion?: (sourceId: string, region: NormalizedRect, text: string) => void;
}

export function ImageInspector({ source, excerpts, lang, onUpdateImageRegion }: ImageInspectorProps) {
  const copy = getSourceCopy(lang);
  const primary = excerpts.find((e) => e.sourceId === source.id);
  const [region, setRegion] = useState<NormalizedRect>(source.imageRegion ?? [0.06, 0.08, 0.88, 0.44]);
  const [text, setText] = useState<string>(primary?.text ?? "");
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setRegion(source.imageRegion ?? [0.06, 0.08, 0.88, 0.44]);
    setText(primary?.text ?? "");
  }, [source.id, source.imageRegion, primary?.text]);

  function toNormalized(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    return { x, y };
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    const pt = toNormalized(event.clientX, event.clientY);
    if (!pt) return;
    dragStartRef.current = pt;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* progressive */ }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const start = dragStartRef.current;
    if (!start) return;
    const cur = toNormalized(event.clientX, event.clientY);
    if (!cur) return;
    const x = Math.min(start.x, cur.x);
    const y = Math.min(start.y, cur.y);
    const w = Math.max(0.08, Math.abs(cur.x - start.x));
    const h = Math.max(0.08, Math.abs(cur.y - start.y));
    setRegion([x, y, Math.min(1 - x, w), Math.min(1 - y, h)]);
  }

  function handlePointerUp(): void {
    dragStartRef.current = null;
  }

  return (
    <div className="space-y-3">
      <div className="fc-reader-stage">
        <div
          ref={frameRef}
          data-testid="reader-image-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="fc-reader-frame"
        >
          {source.previewDataUrl && failedSrc !== source.previewDataUrl ? (
            <img
              src={source.previewDataUrl}
              alt={source.title}
              draggable={false}
              onError={() => setFailedSrc(source.previewDataUrl ?? null)}
              className="forma-img-reveal block h-auto max-h-[240px] w-auto max-w-full"
            />
          ) : (
            <div className="fc-reader-blank">
              <ImageOff size={18} strokeWidth={1.6} aria-hidden="true" />
              <span>{source.title}</span>
            </div>
          )}
          <span
            aria-hidden="true"
            data-testid="reader-image-region"
            className="fc-region-box"
            style={{
              left: `${region[0] * 100}%`,
              top: `${region[1] * 100}%`,
              width: `${region[2] * 100}%`,
              height: `${region[3] * 100}%`,
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {REGION_PRESETS.map((preset) => (
          <button key={preset.id} type="button" onClick={() => setRegion(preset.rect)} className="fc-btn-secondary forma-press">
            {lang === "fr" ? preset.fr : preset.en}
          </button>
        ))}
      </div>

      <p className="text-[12px] leading-snug text-[var(--fg-muted)]">{copy.ocrNotice}</p>

      <textarea
        data-testid="reader-image-text"
        aria-label={lang === "fr" ? "Texte de la zone sélectionnée" : "Text for the selected area"}
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="fc-textarea"
      />
      <div className="flex justify-end">
        <button
          type="button"
          data-testid="reader-image-confirm"
          onClick={() => onUpdateImageRegion?.(source.id, region, text.trim())}
          className="fc-btn-primary forma-press"
        >
          {copy.confirmRegionText}
        </button>
      </div>
    </div>
  );
}

export interface WorkspaceInspectorProps {
  source: LocalSource;
  excerpts: ReadonlyArray<SourceExcerpt>;
  lang: ContextLang;
  workspaceHasUpdates?: boolean;
  draftReview?: DraftReview;
  onViewWorkspaceChanges?: (workspaceId: string) => void;
}

export function WorkspaceInspector({
  source,
  excerpts,
  lang,
  workspaceHasUpdates, draftReview,
  onViewWorkspaceChanges,
}: WorkspaceInspectorProps) {
  const copy = getSourceCopy(lang);
  const sourceExcerpts = excerpts.filter((e) => e.sourceId === source.id);
  if (draftReview) return <DraftFactList key={source.id} review={draftReview} lang={lang} />;

  return (
    <div className="space-y-3">
      {workspaceHasUpdates && source.referencedWorkspaceId ? (
        <div
          data-testid="reader-workspace-stale"
          className="flex items-center justify-between gap-2 rounded-[14px] bg-[var(--warning-soft)] px-3 py-2 text-[12px] text-[var(--warning)]"
        >
          <span>{copy.workspaceUpdated}</span>
          {onViewWorkspaceChanges ? (
            <button
              type="button"
              onClick={() => onViewWorkspaceChanges(source.referencedWorkspaceId ?? "")}
              className="forma-press inline-flex shrink-0 items-center gap-1 font-medium underline underline-offset-2"
            >
              <RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
              {copy.viewChanges}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        {sourceExcerpts.length > 0 ? (
          sourceExcerpts.map((ex) => (
            <div key={ex.id} className="rounded-[14px] bg-[var(--surface-alt)] px-3 py-2.5">
              <p className="mt-1 text-[13px] tabular-nums text-[var(--fg)]">{ex.text}</p>
            </div>
          ))
        ) : (
          <div className="rounded-[14px] bg-[var(--surface-alt)] p-3 text-[13px] text-[var(--fg)]">
            {source.rawText ?? ""}
          </div>
        )}
      </div>
    </div>
  );
}

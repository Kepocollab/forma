import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Film, ImagePlus, Maximize2, Trash2 } from "lucide-react";
import { formatMediaDuration, type ResolvedMediaEntry } from "./mediaModel";
import { useMediaAssetUrl } from "./useMediaObjectUrls";

interface MediaStageCardProps {
  workspaceId: string;
  entry: ResolvedMediaEntry;
  index: number;
  total: number;
  posterUrl?: string;
  fr: boolean;
  locked: boolean;
  onInspect: (trigger: HTMLElement | null) => void;
  onAttachFile: (id: string, file: File) => void;
  onMove: (id: string, delta: number) => void;
  onRemove: (id: string, isExtra: boolean) => void;
}

export function MediaStageCard({
  workspaceId,
  entry,
  index,
  total,
  posterUrl,
  fr,
  locked,
  onInspect,
  onAttachFile,
  onMove,
  onRemove,
}: MediaStageCardProps) {
  const [hovered, setHovered] = useState(false);
  const [previewVideo, setPreviewVideo] = useState(false);
  const hoverTimerRef = useRef<number | null>(null);
  const inspectRef = useRef<HTMLButtonElement | null>(null);

  const canHoverVideo =
    entry.kind === "video" &&
    Boolean(entry.ref?.assetId) &&
    typeof window !== "undefined" &&
    window.matchMedia?.("(hover: hover)")?.matches === true &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches !== true;

  const videoUrl = useMediaAssetUrl(workspaceId, entry.ref?.assetId, Boolean(canHoverVideo && previewVideo));

  useEffect(() => {
    if (!canHoverVideo || !hovered) {
      setPreviewVideo(false);
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      return;
    }
    hoverTimerRef.current = window.setTimeout(() => setPreviewVideo(true), 140);
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
    };
  }, [canHoverVideo, hovered]);

  const dur = entry.kind === "video" ? formatMediaDuration(entry.ref?.durationSec) : "";
  const badgeText = entry.kind === "video" ? (dur || (fr ? "Vidéo" : "Video")) : (fr ? "Photo" : "Image");
  const attachLabel = fr ? `Joindre un fichier pour ${entry.title}` : `Attach media for ${entry.title}`;

  return (
    <article
      className="fm-media-card"
      data-testid={`media-card-${entry.id}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="fm-media-stage">
        <button
          ref={inspectRef}
          type="button"
          className="fm-media-inspect forma-focus-glow"
          aria-label={fr ? `Ouvrir ${entry.title}` : `Inspect ${entry.title}`}
          onClick={() => onInspect(inspectRef.current)}
        >
          {videoUrl ? (
            <video src={videoUrl} poster={posterUrl || undefined} muted loop autoPlay playsInline />
          ) : posterUrl ? (
            <img src={posterUrl} alt={entry.title} loading="lazy" />
          ) : (
            <span className="fm-media-empty-slot">
              {entry.kind === "video" ? <Film size={22} aria-hidden="true" /> : <ImagePlus size={22} aria-hidden="true" />}
              <span>{fr ? "Aucun fichier local" : "Local preview empty"}</span>
            </span>
          )}
        </button>
        <span className="fm-media-kind">
          {entry.kind === "video" ? <Film size={12} aria-hidden="true" /> : null}
          <span>{badgeText}</span>
        </span>
      </div>

      <div className="fm-media-body">
        <h3 className="fm-media-card-title">{entry.title}</h3>
        {entry.caption ? <p className="fm-media-caption">{entry.caption}</p> : null}
        {entry.tags.length > 0 ? (
          <div className="fm-media-tags">
            {entry.tags.slice(0, 2).map((tag) => (
              <span key={tag} className="fm-media-tag">{tag}</span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="fm-media-actions">
        <button
          type="button"
          className="fm-media-icon-btn forma-press forma-focus-glow"
          aria-label={fr ? `Agrandir ${entry.title}` : `Open ${entry.title}`}
          onClick={() => onInspect(inspectRef.current)}
        >
          <Maximize2 size={15} aria-hidden="true" />
        </button>

        {!locked ? (
          <>
            <label className="fm-media-icon-btn forma-press" aria-label={attachLabel} title={attachLabel}>
              <ImagePlus size={15} aria-hidden="true" />
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onAttachFile(entry.id, file);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className="fm-media-icon-btn forma-press forma-focus-glow"
              disabled={index === 0}
              aria-label={fr ? `Déplacer ${entry.title} avant` : `Move ${entry.title} earlier`}
              onClick={() => onMove(entry.id, -1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fm-media-icon-btn forma-press forma-focus-glow"
              disabled={index >= total - 1}
              aria-label={fr ? `Déplacer ${entry.title} après` : `Move ${entry.title} later`}
              onClick={() => onMove(entry.id, 1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fm-media-icon-btn forma-press forma-focus-glow"
              aria-label={fr ? `Supprimer ${entry.title}` : `Remove ${entry.title}`}
              onClick={() => onRemove(entry.id, entry.isExtra)}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </>
        ) : null}
      </div>
    </article>
  );
}

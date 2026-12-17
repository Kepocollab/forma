import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Film, ImagePlus, Trash2 } from "lucide-react";
import { formatMediaDuration, type ResolvedMediaEntry } from "./mediaModel";
import { isAllowedWebImageUrl } from "@/engine/webImageSearch";
import { useMediaAssetUrl } from "./useMediaObjectUrls";

interface MediaStageCardProps {
  workspaceId: string;
  entry: ResolvedMediaEntry;
  index: number;
  total: number;
  posterUrl?: string;
  fresh?: boolean;
  webFailed?: boolean;
  fr: boolean;
  locked: boolean;
  onInspect: (trigger: HTMLElement | null) => void;
  onAttachFile: (id: string, file: File) => void;
  onMove: (id: string, delta: number) => void;
  onRemove: (id: string, isExtra: boolean) => void;
  /** Optional inline rename: without it the title stays a plain heading. */
  onQuickEdit?: (id: string, patch: { title?: string; caption?: string }) => void;
}

const TITLE_INPUT = "box-border h-[18px] w-full rounded-[6px] border border-[var(--line-strong)] bg-[var(--surface)] px-1.5 py-0 text-[14px] font-semibold leading-[16px] text-[var(--fg)] [font-family:inherit] [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:text-[16px]";

/** Local architectural study plate shown until a real photo/video is attached. */
function MediaSpecimenPlate({ variant, video }: { variant: number; video: boolean }) {
  return (
    <svg viewBox="0 0 160 88" className="fm-media-specimen" aria-hidden="true" fill="none">
      <rect x="10" y="8" width="140" height="72" rx="8" stroke="var(--line-strong)" strokeWidth="1" strokeDasharray="3 3" />
      {video ? (
        <>
          <rect x="26" y="20" width="108" height="48" rx="6" fill="var(--surface)" stroke="var(--line-strong)" strokeWidth="1" />
          <path d="M74 36l16 8-16 8V36z" fill="var(--ink-data, var(--fg-muted))" opacity="0.72" />
          <path d="M36 62h88" stroke="var(--line-strong)" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M36 62h34" stroke="var(--ink-data, var(--fg))" strokeWidth="2" strokeLinecap="round" />
        </>
      ) : variant % 3 === 0 ? (
        <>
          <rect x="26" y="18" width="60" height="52" rx="5" fill="var(--surface)" stroke="var(--line-strong)" strokeWidth="1" />
          <path d="M34 56l14-16 11 11 9-9 10 14" stroke="var(--ink-data, var(--fg))" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="44" cy="30" r="4" fill="var(--warning)" opacity="0.6" />
          <path d="M98 28h36M98 38h28M98 48h32M98 58h20" stroke="var(--line-strong)" strokeWidth="1.4" strokeLinecap="round" />
        </>
      ) : variant % 3 === 1 ? (
        <>
          <path d="M22 64c24-22 44-32 64-18s32 4 52-20" stroke="var(--ink-data, var(--fg))" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M22 68h116" stroke="var(--line-strong)" strokeWidth="1" />
          <circle cx="114" cy="28" r="8" fill="var(--surface)" stroke="var(--warning)" strokeWidth="1.2" />
        </>
      ) : (
        <>
          <rect x="24" y="20" width="44" height="48" rx="5" fill="var(--surface)" stroke="var(--line-strong)" strokeWidth="1" />
          <rect x="74" y="20" width="62" height="22" rx="5" fill="var(--surface)" stroke="var(--line-strong)" strokeWidth="1" />
          <rect x="74" y="46" width="62" height="22" rx="5" fill="color-mix(in srgb, var(--ink-data, var(--signal)) 12%, var(--surface))" stroke="var(--ink-data, var(--line-strong))" strokeWidth="1" />
        </>
      )}
    </svg>
  );
}

export function MediaStageCard({
  workspaceId, entry, index, total, posterUrl, fresh = false, webFailed = false, fr, locked,
  onInspect, onAttachFile, onMove, onRemove, onQuickEdit,
}: MediaStageCardProps) {
  const [hovered, setHovered] = useState(false);
  const [previewVideo, setPreviewVideo] = useState(false);
  const [image, setImage] = useState<{ src: string; state: "loading" | "ready" | "error" }>({ src: "", state: "loading" });
  const [title, setTitle] = useState<string | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const inspectRef = useRef<HTMLButtonElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const cancelTitle = useRef(false);
  const editable = !locked && Boolean(onQuickEdit);
  const webUrl = entry.remoteUrl && isAllowedWebImageUrl(entry.remoteUrl) ? entry.remoteUrl : undefined;
  const imageSrc = posterUrl || webUrl;
  const isWeb = Boolean(webUrl && !posterUrl);
  const imageState = image.src === (imageSrc ?? "") ? image.state : "loading";

  const canHoverVideo =
    entry.kind === "video" &&
    Boolean(entry.ref?.assetId) &&
    typeof window !== "undefined" &&
    window.matchMedia?.("(hover: hover)")?.matches === true &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches !== true;

  const videoUrl = useMediaAssetUrl(workspaceId, entry.ref?.assetId, Boolean(canHoverVideo && previewVideo));

  useEffect(() => {
    if (title === null) return;
    titleRef.current?.focus({ preventScroll: true });
    titleRef.current?.select();
  }, [title]);

  /** Enter or blur commits; Escape reverts, so a rename never needs the inspector form. */
  function commitTitle() {
    if (title === null) return;
    const next = title.trim().slice(0, 80);
    if (cancelTitle.current) cancelTitle.current = false;
    else if (next && next !== entry.title) onQuickEdit?.(entry.id, { title: next });
    setTitle(null);
  }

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
  const metaLine = entry.caption || (entry.tags.length > 0 ? entry.tags.slice(0, 2).join(" · ") : "");
  const awaitingWeb = Boolean(entry.imageQuery && !entry.ref && !webUrl && !webFailed && !locked);
  const emptyLabel = awaitingWeb
    ? (fr ? "Photo en cours…" : "Loading photo…")
    : webFailed
      ? (fr ? "Photo web indisponible" : "Web photo unavailable")
      : entry.remoteUrl
        ? (fr ? "Photo indisponible" : "Photo unavailable")
        : (fr ? "Glisser ou joindre un média" : "Drop or attach media");

  return (
    <article
      className="fm-media-card"
      data-testid={`media-card-${entry.id}`}
      data-fresh={fresh ? "true" : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="fm-media-stage" data-aspect={entry.aspect}>
        <button
          ref={inspectRef}
          type="button"
          className="fm-media-inspect forma-focus-glow"
          aria-label={fr ? `Ouvrir ${entry.title}` : `Inspect ${entry.title}`}
          onClick={() => onInspect(inspectRef.current)}
        >
          {videoUrl ? (
            <video src={videoUrl} poster={posterUrl || undefined} muted loop autoPlay playsInline />
          ) : imageSrc && imageState !== "error" ? (
            <img
              src={imageSrc}
              alt={entry.title}
              loading="lazy"
              decoding="async"
              data-state={isWeb ? imageState : undefined}
              data-remote={isWeb ? "true" : undefined}
              onLoad={() => setImage({ src: imageSrc, state: "ready" })}
              onError={() => setImage({ src: imageSrc, state: "error" })}
            />
          ) : (
            <span className="fm-media-empty-slot" data-testid={`media-fallback-${entry.id}`}>
              <MediaSpecimenPlate variant={index} video={entry.kind === "video"} />
              <span>{emptyLabel}</span>
            </span>
          )}
        </button>
        {(isWeb || awaitingWeb) && imageState === "loading" ? <span className="fm-media-shimmer" aria-hidden="true" /> : null}
        <span className="fm-media-kind">
          {entry.kind === "video" ? <Film size={12} aria-hidden="true" /> : null}
          <span>{badgeText}</span>
        </span>
        {!locked ? (
          <div className="fm-media-actions">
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
            <button type="button" className="fm-media-icon-btn forma-press forma-focus-glow" disabled={index === 0} aria-label={fr ? `Déplacer ${entry.title} avant` : `Move ${entry.title} earlier`} onClick={() => onMove(entry.id, -1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button type="button" className="fm-media-icon-btn forma-press forma-focus-glow" disabled={index >= total - 1} aria-label={fr ? `Déplacer ${entry.title} après` : `Move ${entry.title} later`} onClick={() => onMove(entry.id, 1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button type="button" className="fm-media-icon-btn forma-press forma-focus-glow" aria-label={fr ? `Supprimer ${entry.title}` : `Remove ${entry.title}`} onClick={() => onRemove(entry.id, entry.isExtra)}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      <div className="fm-media-body">
        {title !== null ? (
          <input ref={titleRef} value={title} maxLength={80} className={TITLE_INPUT}
            aria-label={fr ? "Titre du média" : "Media title"}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={commitTitle}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
              else if (event.key === "Escape") { event.preventDefault(); cancelTitle.current = true; setTitle(null); }
            }} />
        ) : editable ? (
          <button type="button" className="fm-media-card-title w-full cursor-text truncate border-0 bg-transparent p-0 text-left text-[var(--fg)] [font-family:inherit] [@media(pointer:coarse)]:min-h-11"
            aria-label={fr ? `Renommer ${entry.title}` : `Rename ${entry.title}`}
            onClick={() => setTitle(entry.title)}>
            {entry.title}
          </button>
        ) : (
          <h3 className="fm-media-card-title">{entry.title}</h3>
        )}
        {metaLine ? <p className="fm-media-caption">{metaLine}</p> : null}
        {entry.caption && entry.tags.length > 0 ? <span className="fm-media-tags">{entry.tags.slice(0, 2).join(" · ")}</span> : null}
      </div>
    </article>
  );
}

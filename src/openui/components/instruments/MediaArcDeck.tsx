import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Film, ImagePlus } from "lucide-react";
import { formatMediaDuration, type ResolvedMediaEntry } from "./mediaModel";
import "./mediaOverlay.css";

interface MediaArcDeckProps {
  entries: readonly ResolvedMediaEntry[];
  posterUrls: Record<string, string>;
  activeIndex: number;
  fr: boolean;
  onSelectIndex: (index: number) => void;
  onInspect: (id: string, trigger: HTMLElement | null) => void;
}

export default function MediaArcDeck({
  entries,
  posterUrls,
  activeIndex,
  fr,
  onSelectIndex,
  onInspect,
}: MediaArcDeckProps) {
  const dragRef = useRef<{ id: number; startX: number; baseIndex: number; offset: number; moved: boolean } | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [mediaState, setMediaState] = useState<Record<string, "ready" | "error">>({});

  if (entries.length === 0) return null;
  const clampedActive = Math.max(0, Math.min(entries.length - 1, activeIndex));
  const virtualIndex = Math.max(0, Math.min(entries.length - 1, clampedActive - dragOffset));

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest("button")) return;
    dragRef.current = { id: e.pointerId, startX: e.clientX, baseIndex: clampedActive, offset: 0, moved: false };
    setDragging(true);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    if (Math.abs(dx) > 4) d.moved = true;
    d.offset = Math.max(-2.2, Math.min(2.2, dx / 180));
    setDragOffset(d.offset);
  }

  function handlePointerEnd(e: PointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    setDragOffset(0);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch { /* ignore */ }
    const snapped = Math.max(0, Math.min(entries.length - 1, Math.round(d.baseIndex - d.offset)));
    if (snapped !== clampedActive) onSelectIndex(snapped);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onSelectIndex(Math.max(0, clampedActive - 1));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onSelectIndex(Math.min(entries.length - 1, clampedActive + 1));
    }
  }

  return (
    <div className="fm-media-arc-wrap">
      <div
        className="fm-media-arc"
        data-testid="media-arc-deck"
        data-dragging={dragging}
        tabIndex={0}
        role="region"
        aria-label={fr ? "Carrousel média" : "Media arc carousel"}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        {entries.map((entry, idx) => {
          const delta = idx - virtualIndex;
          if (Math.abs(delta) > 2.8) return null;
          const arcX = Math.sin(delta * 0.62) * 245;
          const arcY = (1 - Math.cos(delta * 0.5)) * 28;
          const rot = delta * 4.8;
          const scale = Math.max(0.78, 1 - Math.abs(delta) * 0.1);
          const opacity = Math.max(0.32, 1 - Math.abs(delta) * 0.28);
          const zIndex = 20 - Math.round(Math.abs(delta) * 5);
          const poster = posterUrls[entry.id];
          const src = poster || entry.remoteUrl;
          const imageState = src ? mediaState[src] : undefined;
          const dur = entry.kind === "video" ? formatMediaDuration(entry.ref?.durationSec) : "";
          const centered = Math.abs(delta) < 0.35;

          return (
            <button
              key={entry.id}
              type="button"
              className="fm-media-arc-card forma-focus-glow"
              data-aspect={entry.aspect}
              style={{
                zIndex,
                opacity,
                transform: `translate(-50%, -50%) translate3d(${arcX.toFixed(1)}px, ${arcY.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`,
              }}
              aria-label={centered
                ? (fr ? `Inspecter ${entry.title}` : `Inspect ${entry.title}`)
                : (fr ? `Centrer ${entry.title}` : `Focus ${entry.title}`)}
              onClick={(event) => {
                if (centered) onInspect(entry.id, event.currentTarget);
                else onSelectIndex(idx);
              }}
            >
              <div className="fm-media-stage" data-aspect={entry.aspect}>
                {src && imageState !== "error" ? (
                  <img
                    src={src}
                    alt={entry.title}
                    draggable={false}
                    loading="lazy"
                    decoding="async"
                    data-state={imageState ?? "loading"}
                    data-remote={entry.remoteUrl && !poster ? "true" : undefined}
                    onLoad={() => setMediaState((prev) => (prev[src] === "ready" ? prev : { ...prev, [src]: "ready" }))}
                    onError={() => setMediaState((prev) => ({ ...prev, [src]: "error" }))}
                  />
                ) : (
                  <span className="fm-media-empty-slot">
                    {entry.kind === "video" ? <Film size={22} aria-hidden="true" /> : <ImagePlus size={22} aria-hidden="true" />}
                    <span>{entry.remoteUrl ? (fr ? "Photo indisponible" : "Photo unavailable") : entry.title}</span>
                  </span>
                )}
                {src && imageState === undefined ? <span className="fm-media-shimmer" aria-hidden="true" /> : null}
                <span className="fm-media-kind">
                  {entry.kind === "video" ? (dur || (fr ? "Vidéo" : "Video")) : (fr ? "Photo" : "Image")}
                </span>
              </div>
              <div className="fm-media-body">
                <strong className="fm-media-card-title">{entry.title}</strong>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          className="fm-media-icon-btn forma-press forma-focus-glow"
          disabled={clampedActive === 0}
          aria-label={fr ? "Élément précédent" : "Previous item"}
          onClick={() => onSelectIndex(Math.max(0, clampedActive - 1))}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <span className="text-[12px] font-medium text-[var(--fg-muted)] tabular-nums">
          {`${clampedActive + 1} / ${entries.length}`}
        </span>
        <button
          type="button"
          className="fm-media-icon-btn forma-press forma-focus-glow"
          disabled={clampedActive >= entries.length - 1}
          aria-label={fr ? "Élément suivant" : "Next item"}
          onClick={() => onSelectIndex(Math.min(entries.length - 1, clampedActive + 1))}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

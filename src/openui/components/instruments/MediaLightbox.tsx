import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Film, ImagePlus, Trash2, X } from "lucide-react";
import { cleanTags, formatMediaDuration, type MediaItemMeta, type ResolvedMediaEntry } from "./mediaModel";
import { useMediaAssetUrl } from "./useMediaObjectUrls";
import "./mediaOverlay.css";

interface MediaLightboxProps {
  workspaceId: string;
  entries: readonly ResolvedMediaEntry[];
  activeId: string;
  posterUrls: Record<string, string>;
  fr: boolean;
  locked: boolean;
  onSelectId: (id: string) => void;
  onSaveMeta: (id: string, meta: MediaItemMeta) => void;
  onRemove: (id: string, isExtra: boolean) => void;
  onClose: () => void;
}

export default function MediaLightbox({
  workspaceId,
  entries,
  activeId,
  posterUrls,
  fr,
  locked,
  onSelectId,
  onSaveMeta,
  onRemove,
  onClose,
}: MediaLightboxProps) {
  const index = Math.max(0, entries.findIndex((e) => e.id === activeId));
  const entry = entries[index];
  const [closing, setClosing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(entry?.title ?? "");
  const [captionDraft, setCaptionDraft] = useState(entry?.caption ?? "");
  const [tagsDraft, setTagsDraft] = useState((entry?.tags ?? []).join(", "));
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const assetUrl = useMediaAssetUrl(workspaceId, entry?.ref?.assetId, Boolean(entry?.ref?.assetId));
  const poster = entry ? posterUrls[entry.id] : undefined;
  const webOnly = Boolean(entry?.remoteUrl && !assetUrl && !poster);
  const mediaSrc = assetUrl || poster || entry?.remoteUrl || "";
  const [media, setMedia] = useState<{ src: string; state: "loading" | "ready" | "error" }>({ src: "", state: "loading" });
  const mediaState = media.src === mediaSrc ? media.state : "loading";

  useEffect(() => {
    if (!entry) return;
    setTitleDraft(entry.title);
    setCaptionDraft(entry.caption);
    setTagsDraft(entry.tags.join(", "));
  }, [entry?.id, entry?.title, entry?.caption, entry?.tags.join(",")]);

  function beginClose() {
    if (closing) return;
    setClosing(true);
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    closeTimerRef.current = window.setTimeout(onClose, reduced ? 0 : 190);
  }

  useEffect(() => () => { if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current); }, []);

  useEffect(() => {
    closeBtnRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA");
      if (typing && e.key !== "Escape" && e.key !== "Tab") return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        beginClose();
      } else if (e.key === "ArrowLeft" && index > 0) {
        onSelectId(entries[index - 1]!.id);
      } else if (e.key === "ArrowRight" && index < entries.length - 1) {
        onSelectId(entries[index + 1]!.id);
      } else if (e.key === "Tab" && panelRef.current) {
        const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
        ));
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, entries, closing]);

  if (!entry || typeof document === "undefined") return null;
  const safeSource = entry.sourceUrl?.startsWith("https://commons.wikimedia.org/wiki/") ? entry.sourceUrl : "";
  const creditText = `${entry.credit || "Wikimedia Commons"}${entry.license ? ` · ${entry.license}` : ""}`;
  const dur = entry.kind === "video" ? formatMediaDuration(entry.ref?.durationSec) : "";

  function commitMeta() {
    if (!entry || locked) return;
    const nextTags = cleanTags(tagsDraft.split(",").map((s) => s.trim()).filter(Boolean));
    onSaveMeta(entry.id, {
      ...(titleDraft.trim() ? { title: titleDraft.trim().slice(0, 80) } : {}),
      caption: captionDraft.trim().slice(0, 140),
      tags: nextTags,
    });
  }

  return createPortal(
    <div
      className="fm-media-scrim"
      data-testid="media-lightbox"
      data-closing={closing ? "true" : undefined}
      inert={closing}
      onMouseDown={(e) => { if (e.target === e.currentTarget) beginClose(); }}
    >
      <div
        ref={panelRef}
        className="fm-media-modal"
        role="dialog"
        aria-modal="true"
        aria-label={entry.title}
      >
        <div className="fm-media-modal-stage" data-aspect={entry.aspect}>
          {entry.kind === "video" && assetUrl ? (
            <video src={assetUrl} poster={poster || undefined} controls autoPlay playsInline />
          ) : mediaSrc && mediaState !== "error" ? (
            <img
              src={mediaSrc}
              alt={entry.title}
              data-state={mediaState}
              data-remote={webOnly ? "true" : undefined}
              onLoad={() => setMedia({ src: mediaSrc, state: "ready" })}
              onError={() => setMedia({ src: mediaSrc, state: "error" })}
            />
          ) : (
            <div className="fm-media-empty-slot" data-testid="media-lightbox-fallback">
              {entry.kind === "video" ? <Film size={28} aria-hidden="true" /> : <ImagePlus size={28} aria-hidden="true" />}
              <span>{entry.remoteUrl ? (fr ? "Photo indisponible" : "Photo unavailable") : (fr ? "Aucun fichier local enregistré" : "No local file attached")}</span>
            </div>
          )}
          {mediaSrc && mediaState === "loading" && entry.kind !== "video" ? <span className="fm-media-shimmer" aria-hidden="true" /> : null}
        </div>

        <div className="fm-media-modal-side">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--fg-muted)] tabular-nums">
              {`${index + 1} / ${entries.length}${dur ? ` · ${dur}` : ""}`}
            </span>
            <button
              ref={closeBtnRef}
              type="button"
              className="fm-media-icon-btn forma-press forma-focus-glow"
              aria-label={fr ? "Fermer l’aperçu" : "Close preview"}
              onClick={beginClose}
            >
              <X size={17} aria-hidden="true" />
            </button>
          </div>

          <label className="grid gap-1 text-[12px] font-medium text-[var(--fg-muted)]">
            <span>{fr ? "Titre" : "Title"}</span>
            <input
              type="text"
              value={titleDraft}
              disabled={locked}
              maxLength={80}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitMeta}
            />
          </label>

          <label className="grid gap-1 text-[12px] font-medium text-[var(--fg-muted)]">
            <span>{fr ? "Légende" : "Caption"}</span>
            <textarea
              rows={3}
              value={captionDraft}
              disabled={locked}
              maxLength={140}
              onChange={(e) => setCaptionDraft(e.target.value)}
              onBlur={commitMeta}
            />
          </label>

          <label className="grid gap-1 text-[12px] font-medium text-[var(--fg-muted)]">
            <span>{fr ? "Mots-clés (virgules)" : "Tags (comma-separated)"}</span>
            <input
              type="text"
              value={tagsDraft}
              disabled={locked}
              maxLength={80}
              onChange={(e) => setTagsDraft(e.target.value)}
              onBlur={commitMeta}
            />
          </label>

          {webOnly ? (
            <p className="fm-media-credit">
              <span>{fr ? "Photo" : "Photo"}</span>
              {" · "}
              {safeSource ? (
                <a href={safeSource} target="_blank" rel="noreferrer noopener">{creditText}</a>
              ) : creditText}
            </p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="fm-media-icon-btn forma-press forma-focus-glow"
                disabled={index === 0}
                aria-label={fr ? "Précédent" : "Previous"}
                onClick={() => onSelectId(entries[index - 1]!.id)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="fm-media-icon-btn forma-press forma-focus-glow"
                disabled={index >= entries.length - 1}
                aria-label={fr ? "Suivant" : "Next"}
                onClick={() => onSelectId(entries[index + 1]!.id)}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
            {!locked ? (
              <button
                type="button"
                className="fm-media-btn forma-press forma-focus-glow"
                onClick={() => { onRemove(entry.id, entry.isExtra); beginClose(); }}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{fr ? "Retirer" : "Remove"}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

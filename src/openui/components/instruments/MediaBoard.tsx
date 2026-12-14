import {
  createContext, lazy, Suspense, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState,
  type ClipboardEvent, type DragEvent,
} from "react";
import { defineComponent, reactive, useFormName, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { Plus } from "lucide-react";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import {
  parseMediaBoardState, removeMediaItem, reorderMediaItem, resolveMediaEntries,
  serializeMediaBoardState, upsertMediaMeta, type DeclaredMediaItem, type MediaBoardState, type MediaItemMeta,
} from "./mediaModel";
import { useMediaIngest, useMediaPosterUrls } from "./useMediaObjectUrls";
import { MediaStageCard } from "./MediaStageCard";

const LazyMediaArcDeck = lazy(() => import("./MediaArcDeck"));
const LazyMediaLightbox = lazy(() => import("./MediaLightbox"));

interface MediaBoardCtx {
  registerItem: (item: DeclaredMediaItem) => void;
  removeItem: (id: string) => void;
}

const MediaBoardContext = createContext<MediaBoardCtx | null>(null);

export const MediaItem = defineComponent({
  name: "MediaItem",
  description: 'One image or video entry inside MediaBoard: unique id, short title, kind ("image" | "video"), optional caption, tags (up to 4 short labels), aspect ("auto" | "square" | "landscape" | "portrait"), optional note. Do not use external image/video URLs.',
  props: z.object({
    id: z.string(),
    title: z.string(),
    kind: z.enum(["image", "video"]).default("image"),
    caption: z.string().optional().default(""),
    tags: z.array(z.string()).max(4).optional().default([]),
    aspect: z.enum(["auto", "square", "landscape", "portrait"]).optional().default("auto"),
    note: z.string().optional(),
  }),
  component: ({ props }) => {
    const ctx = useContext(MediaBoardContext);
    const register = ctx?.registerItem;
    const remove = ctx?.removeItem;
    const latest = useRef<DeclaredMediaItem>({
      id: props.id,
      title: props.title,
      kind: props.kind,
      caption: props.caption,
      tags: props.tags,
      aspect: props.aspect,
      note: props.note,
    });
    latest.current = {
      id: props.id,
      title: props.title,
      kind: props.kind,
      caption: props.caption,
      tags: props.tags,
      aspect: props.aspect,
      note: props.note,
    };
    const tagSig = Array.isArray(props.tags) ? props.tags.join(",") : "";
    useLayoutEffect(() => () => remove?.(props.id), [props.id, remove]);
    useLayoutEffect(() => {
      register?.(latest.current);
    }, [register, props.id, props.title, props.kind, props.caption, tagSig, props.aspect, props.note]);
    return null;
  },
});

export const MediaBoard = defineComponent({
  name: "MediaBoard",
  description: 'An interactive local image & video board. Users can upload, drop, or paste private photos/videos (stored locally in IndexedDB, never sent as raw files), switch Grid / Arc views, inspect in a lightbox, edit captions/tags, and ask AI to group or reorder items in place via boardState. Bind boardState to a fresh empty string $state.',
  props: z.object({
    title: z.string(),
    items: z.array(MediaItem.ref),
    boardState: reactive(z.string()),
    lang: z.enum(["fr", "en"]).default("en"),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const uid = useId();
    const field = useStateField("boardState", props.boardState);
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    useLayoutEffect(() => { void import("./mediaBoard.css"); }, []);
    const host = useFormaHost();
    const workspaceId = host?.workspaceId ?? "";
    const locked = Boolean(host?.readOnly) || !workspaceId;
    const fr = props.lang === "fr" || host?.lang === "fr";
    const [declared, setDeclared] = useState<DeclaredMediaItem[]>([]);
    const [dragOver, setDragOver] = useState(false);
    const [lightboxId, setLightboxId] = useState<string | null>(null);
    const [arcIndex, setArcIndex] = useState(0);
    const lastTriggerRef = useRef<HTMLElement | null>(null);

    const registerItem = useCallback((next: DeclaredMediaItem) => {
      setDeclared((prev) => {
        const idx = prev.findIndex((x) => x.id === next.id);
        if (idx < 0) return [...prev, next];
        const copy = prev.slice();
        copy[idx] = next;
        return copy;
      });
    }, []);
    const removeDeclared = useCallback((id: string) => {
      setDeclared((prev) => prev.filter((x) => x.id !== id));
    }, []);
    const ctxValue = useMemo(() => ({ registerItem, removeItem: removeDeclared }), [registerItem, removeDeclared]);

    const boardState = useMemo(() => parseMediaBoardState(field.value), [field.value]);
    const entries = useMemo(() => resolveMediaEntries(declared, boardState), [declared, boardState]);
    const posterUrls = useMediaPosterUrls(workspaceId, entries);

    function commitState(next: MediaBoardState) {
      if (locked) return;
      const serialized = serializeMediaBoardState(next);
      if (serialized !== field.value) field.setValue(serialized);
    }

    const { busy, error, ingestFiles } = useMediaIngest({
      workspaceId, locked, fr, rawValue: field.value, declared, onCommit: commitState,
    });

    function handlePaste(e: ClipboardEvent<HTMLElement>) {
      if (locked) return;
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        e.preventDefault();
        void ingestFiles(files);
      }
    }

    function handleDrop(e: DragEvent<HTMLDivElement>) {
      e.preventDefault();
      setDragOver(false);
      if (!locked && e.dataTransfer.files.length > 0) void ingestFiles(e.dataTransfer.files);
    }

    const openLightbox = (id: string, trigger: HTMLElement | null) => {
      lastTriggerRef.current = trigger;
      setLightboxId(id);
    };
    const closeLightbox = () => {
      setLightboxId(null);
      window.requestAnimationFrame(() => lastTriggerRef.current?.focus({ preventScroll: true }));
    };

    const countLabel = `${entries.length} ${fr ? (entries.length <= 1 ? "média" : "médias") : (entries.length === 1 ? "item" : "items")}`;

    return (
      <MediaBoardContext.Provider value={ctxValue}>
        <div hidden aria-hidden="true">{renderNode(props.items)}</div>
        <section
          className="fm-media"
          data-testid="media-board"
          aria-labelledby={uid}
          onPaste={handlePaste}
          {...bindSource?.()}
        >
          <header className="fm-media-head">
            <div className="fm-media-title">
              <h2 id={uid}>{props.title}</h2>
              <span className="fm-media-count">{countLabel}</span>
            </div>
            <div className="fm-media-toolbar">
              <div className="fm-media-seg" role="group" aria-label={fr ? "Affichage" : "View mode"}>
                <button
                  type="button"
                  data-testid="media-view-grid"
                  aria-pressed={boardState.view === "grid"}
                  onClick={() => commitState({ ...boardState, view: "grid" })}
                >
                  {fr ? "Grille" : "Grid"}
                </button>
                <button
                  type="button"
                  data-testid="media-view-arc"
                  aria-pressed={boardState.view === "arc"}
                  onClick={() => commitState({ ...boardState, view: "arc" })}
                >
                  {fr ? "Arc" : "Arc"}
                </button>
              </div>
              {!locked ? (
                <>
                  <label className="fm-media-btn forma-press">
                    <Plus size={15} aria-hidden="true" />
                    <span>{busy ? (fr ? "Import…" : "Adding…") : (fr ? "Ajouter média" : "Add media")}</span>
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
                      onChange={(e) => {
                        if (e.target.files?.length) void ingestFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {entries.length >= 2 ? (
                    <button
                      type="button"
                      className="fm-media-btn forma-press forma-focus-glow"
                      onClick={() => {
                        const label = fr ? "Organiser les médias" : "Organize media";
                        void triggerAction(label, formName, { type: "PatchSurface", params: { patchId: "media-arrange", label } });
                      }}
                    >
                      {fr ? "Organiser" : "Organize"}
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          </header>

          <div
            className="fm-media-drop"
            data-drag-over={dragOver}
            onDragOver={(e) => { if (!locked) { e.preventDefault(); setDragOver(true); } }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
          >
            {entries.length === 0 ? (
              <div className="fm-media-empty-slot min-h-[160px]">
                <p>{fr ? "Glisse ou colle des images et vidéos locales ici." : "Drop or paste local images and videos here."}</p>
              </div>
            ) : boardState.view === "arc" ? (
              <Suspense fallback={<div className="fm-media-empty-slot min-h-[260px]">…</div>}>
                <LazyMediaArcDeck
                  entries={entries}
                  posterUrls={posterUrls}
                  activeIndex={arcIndex}
                  fr={fr}
                  onSelectIndex={setArcIndex}
                  onInspect={openLightbox}
                />
              </Suspense>
            ) : (
              <div className="fm-media-grid" data-count={entries.length}>
                {entries.map((entry, idx) => (
                  <MediaStageCard
                    key={entry.id}
                    workspaceId={workspaceId}
                    entry={entry}
                    index={idx}
                    total={entries.length}
                    posterUrl={posterUrls[entry.id]}
                    fr={fr}
                    locked={locked}
                    onInspect={(btn) => openLightbox(entry.id, btn)}
                    onAttachFile={(id, file) => void ingestFiles([file], id)}
                    onMove={(id, delta) => commitState(reorderMediaItem(entries, boardState, id, delta))}
                    onRemove={(id, isExtra) => commitState(removeMediaItem(boardState, id, isExtra))}
                  />
                ))}
              </div>
            )}
          </div>

          {error ? <p role="status" className="text-[12px] text-[var(--warning)]">{error}</p> : null}

          {lightboxId ? (
            <Suspense fallback={null}>
              <LazyMediaLightbox
                workspaceId={workspaceId}
                entries={entries}
                activeId={lightboxId}
                posterUrls={posterUrls}
                fr={fr}
                locked={locked}
                onSelectId={setLightboxId}
                onSaveMeta={(id: string, meta: MediaItemMeta) => commitState(upsertMediaMeta(boardState, id, meta))}
                onRemove={(id, isExtra) => commitState(removeMediaItem(boardState, id, isExtra))}
                onClose={closeLightbox}
              />
            </Suspense>
          ) : null}
        </section>
      </MediaBoardContext.Provider>
    );
  },
});

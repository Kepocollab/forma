import {
  createContext, lazy, Suspense, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type ClipboardEvent, type DragEvent, type FormEvent,
} from "react";
import { defineComponent, reactive, useFormName, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { ArrowUpDown, Globe2, Plus, Search } from "lucide-react";
import { z } from "zod";
import { searchWebImages, type WebImageResult } from "@/engine/webImageSearch";
import { EmptyStatePlate } from "@/components/studio/EmptyStatePlate";
import { useFormaHost } from "../../hostContext";
import {
  attachRemoteMedia, parseMediaBoardState, pendingRemoteQueries, mergeRemotePhotos, remoteMediaFrom, removeMediaItem, reorderMediaItem,
  resolveMediaEntries, serializeMediaBoardState, upsertMediaMeta,
  type DeclaredMediaItem, type MediaBoardState, type MediaItemMeta, type MediaRemoteRef,
} from "./mediaModel";
import { useMediaIngest, useMediaPosterUrls } from "./useMediaObjectUrls";
import { MediaStageCard } from "./MediaStageCard";
const LazyMediaArcDeck = lazy(() => import("./MediaArcDeck"));
const LazyMediaLightbox = lazy(() => import("./MediaLightbox"));
interface MediaBoardCtx { registerItem: (item: DeclaredMediaItem) => void; removeItem: (id: string) => void }
const MediaBoardContext = createContext<MediaBoardCtx | null>(null);
export const MediaItem = defineComponent({
  name: "MediaItem",
  description: 'One image or video entry inside MediaBoard: unique id, short title, kind ("image" | "video"), optional caption, tags (up to 4 short labels), aspect ("auto" | "square" | "landscape" | "portrait"), optional note, and optional imageQuery: a short 2-4 word subject such as "Kyoto cedar room" that resolves one verified public Wikimedia Commons photo when no local file is attached. Never pass URLs. Full example: MediaItem("kyoto", "Cedar room", "image", "Quiet joinery", ["calm"], "landscape", "", "Kyoto cedar room").',
  props: z.object({
    id: z.string(),
    title: z.string(),
    kind: z.enum(["image", "video"]).default("image"),
    caption: z.string().optional().default(""),
    tags: z.array(z.string()).max(4).optional().default([]),
    aspect: z.enum(["auto", "square", "landscape", "portrait"]).optional().default("auto"),
    note: z.string().optional(),
    imageQuery: z.string().optional(),
  }),
  component: ({ props }) => {
    const ctx = useContext(MediaBoardContext);
    const snapshot: DeclaredMediaItem = {
      id: props.id, title: props.title, kind: props.kind, caption: props.caption,
      tags: props.tags, aspect: props.aspect, note: props.note, imageQuery: props.imageQuery,
    };
    const latest = useRef(snapshot);
    latest.current = snapshot;
    const tagSig = Array.isArray(props.tags) ? props.tags.join(",") : "";
    useLayoutEffect(() => () => ctx?.removeItem(props.id), [props.id, ctx?.removeItem]);
    useLayoutEffect(() => { ctx?.registerItem(latest.current); }, [ctx?.registerItem, props.id, props.title, props.kind, props.caption, tagSig, props.aspect, props.note, props.imageQuery]);
    return null;
  },
});
export const MediaBoard = defineComponent({
  name: "MediaBoard",
  description: 'An interactive local image & video board. Users can upload, drop, or paste private photos/videos (stored locally in IndexedDB, never sent as raw files), search verified public web photos (Wikimedia Commons, short query only), switch Grid / Arc views, inspect in a lightbox, edit captions/tags, and ask AI to group or reorder items in place via boardState. Bind boardState to a fresh empty string $state.',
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
    const [finderOpen, setFinderOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<WebImageResult[]>([]);
    const [searching, setSearching] = useState(false);
    const [searchNote, setSearchNote] = useState("");
    const [freshId, setFreshId] = useState("");
    const [webFailed, setWebFailed] = useState<Record<string, boolean>>({});
    const searchCtrl = useRef<AbortController | null>(null);
    const uploadRef = useRef<HTMLInputElement | null>(null);
    const finderInputRef = useRef<HTMLInputElement | null>(null);
    const finderToggleRef = useRef<HTMLButtonElement | null>(null);
    const lastTriggerRef = useRef<HTMLElement | null>(null);
    const rawRef = useRef(field.value);
    rawRef.current = field.value;
    const registerItem = useCallback((next: DeclaredMediaItem) => {
      setDeclared((prev) => {
        const idx = prev.findIndex((x) => x.id === next.id);
        if (idx < 0) return [...prev, next];
        const copy = prev.slice();
        copy[idx] = next;
        return copy;
      });
    }, []);
    const removeDeclared = useCallback((id: string) => { setDeclared((prev) => prev.filter((x) => x.id !== id)); }, []);
    const ctxValue = useMemo(() => ({ registerItem, removeItem: removeDeclared }), [registerItem, removeDeclared]);
    const boardState = useMemo(() => parseMediaBoardState(field.value), [field.value]);
    const entries = useMemo(() => resolveMediaEntries(declared, boardState), [declared, boardState]);
    const posterUrls = useMediaPosterUrls(workspaceId, entries);
    function commitState(next: MediaBoardState) {
      if (locked) return;
      const serialized = serializeMediaBoardState(next);
      if (serialized === rawRef.current) return;
      rawRef.current = serialized;
      field.setValue(serialized);
    }
    const { busy, error, ingestFiles } = useMediaIngest({ workspaceId, locked, fr, rawValue: field.value, declared, onCommit: commitState });
    const pending = useMemo(() => pendingRemoteQueries(entries), [entries]);
    const pendingKey = pending.map((item) => `${item.id}:${item.query}`).join("\u0001");
    useEffect(() => {
      if (locked || !pendingKey) return;
      const ctrl = new AbortController();
      void (async () => {
        const queries = [...new Set(pending.map((item) => item.query.toLowerCase()))];
        const results = new Map(await Promise.all(queries.map(async (query) => [query, await searchWebImages(query, 1, ctrl.signal).catch(() => [])] as const)));
        const found: Record<string, MediaRemoteRef> = {};
        const missed: string[] = [];
        for (const target of pending) {
          const photo = results.get(target.query.toLowerCase())?.[0];
          const remote = photo ? remoteMediaFrom(photo) : null;
          if (remote) found[target.id] = remote;
          else missed.push(target.id);
        }
        if (ctrl.signal.aborted) return;
        if (missed.length > 0) setWebFailed((prev) => ({ ...prev, ...Object.fromEntries(missed.map((id) => [id, true])) }));
        if (Object.keys(found).length === 0) return;
        const current = parseMediaBoardState(rawRef.current);
        const merged = mergeRemotePhotos(current, found);
        if (merged !== current) commitState(merged);
      })();
      return () => ctrl.abort();
    }, [locked, pendingKey]);

    useEffect(() => { if (finderOpen) finderInputRef.current?.focus({ preventScroll: true }); }, [finderOpen]);
    useEffect(() => () => searchCtrl.current?.abort(), []);
    function toggleFinder() {
      if (finderOpen) { searchCtrl.current?.abort(); setSearching(false); finderToggleRef.current?.focus({ preventScroll: true }); }
      setFinderOpen(!finderOpen);
    }
    async function runSearch(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      const text = query.trim();
      if (text.length < 2 || searching) return;
      searchCtrl.current?.abort();
      const ctrl = new AbortController();
      searchCtrl.current = ctrl;
      setSearching(true);
      setSearchNote("");
      setResults([]);
      try {
        const found = await searchWebImages(text, 4, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setResults(found);
        if (found.length === 0) setSearchNote(fr ? "Aucune photo vérifiée." : "No verified photo found.");
      } catch {
        if (!ctrl.signal.aborted) setSearchNote(fr ? "Recherche indisponible." : "Photo search unavailable.");
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    }
    function addWebPhoto(photo: WebImageResult) {
      const attached = attachRemoteMedia(boardState, photo, new Set(entries.map((entry) => entry.id)));
      if (!attached) return;
      commitState(attached.state);
      setFreshId(attached.id);
      setResults([]);
      setQuery("");
      setFinderOpen(false);
      finderToggleRef.current?.focus({ preventScroll: true });
      setSearching(false);
      setSearchNote("");
      searchCtrl.current?.abort();
    }
    function handlePaste(event: ClipboardEvent<HTMLElement>) {
      const files = event.clipboardData?.files;
      if (!locked && files?.length) { event.preventDefault(); void ingestFiles(files); }
    }
    function handleDrop(event: DragEvent<HTMLDivElement>) {
      event.preventDefault();
      setDragOver(false);
      if (!locked && event.dataTransfer.files.length > 0) void ingestFiles(event.dataTransfer.files);
    }

    const openLightbox = (id: string, trigger: HTMLElement | null) => { lastTriggerRef.current = trigger; setLightboxId(id); };
    const closeLightbox = () => { setLightboxId(null); window.requestAnimationFrame(() => lastTriggerRef.current?.focus({ preventScroll: true })); };
    const countLabel = `${entries.length} ${fr ? (entries.length <= 1 ? "média" : "médias") : (entries.length === 1 ? "item" : "items")}`;
    const organizeLabel = fr ? "Organiser les médias" : "Organize media";
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return (
      <MediaBoardContext.Provider value={ctxValue}>
        <div hidden aria-hidden="true">{renderNode(props.items)}</div>
        <section className="fm-media" data-testid="media-board" aria-labelledby={uid} onPaste={handlePaste} {...bindSource?.()}>
          <header className="fm-media-head">
            <div className="fm-media-title">
              <h2 id={uid}>{props.title}</h2>
              <span className="fm-media-count">{countLabel}</span>
            </div>
            <div className="fm-media-toolbar">
              <div className="fm-media-seg" role="group" aria-label={fr ? "Affichage" : "View mode"}>
                <button type="button" data-testid="media-view-grid" aria-pressed={boardState.view === "grid"} onClick={() => commitState({ ...boardState, view: "grid" })}>{fr ? "Grille" : "Grid"}</button>
                <button type="button" data-testid="media-view-arc" aria-pressed={boardState.view === "arc"} onClick={() => commitState({ ...boardState, view: "arc" })}>Arc</button>
              </div>
              {!locked ? (
                <>
                  <label className="fm-media-btn forma-press">
                    <Plus size={15} aria-hidden="true" />
                    <span>{busy ? (fr ? "Import…" : "Adding…") : (fr ? "Ajouter média" : "Add media")}</span>
                    <input ref={uploadRef} type="file" multiple accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
                      onChange={(event) => { if (event.target.files?.length) void ingestFiles(event.target.files); event.target.value = ""; }} />
                  </label>
                  <button type="button" className="fm-media-btn forma-press forma-focus-glow" data-testid="media-web-toggle" ref={finderToggleRef}
                    aria-expanded={finderOpen} aria-controls={`${uid}-finder`} onClick={toggleFinder}>
                    <Globe2 size={15} aria-hidden="true" />
                    <span>{fr ? "Photo web" : "Web photo"}</span>
                  </button>
                  {entries.length >= 2 ? (
                    <button type="button" className="fm-media-btn forma-press forma-focus-glow" title={organizeLabel} aria-label={organizeLabel}
                      onClick={() => void triggerAction(organizeLabel, formName, { type: "PatchSurface", params: { patchId: "media-arrange", label: organizeLabel } })}>
                      <ArrowUpDown size={15} aria-hidden="true" /><span>{fr ? "Organiser" : "Organize"}</span>
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          </header>

          <div className="min-h-0" id={`${uid}-finder`} data-testid="media-web-finder" data-open={finderOpen} inert={!finderOpen}
            aria-hidden={!finderOpen || undefined}
            onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); toggleFinder(); } }}
            style={{ display: "grid", gridTemplateRows: finderOpen ? "1fr" : "0fr", opacity: finderOpen ? 1 : 0, transition: reduced ? undefined : "grid-template-rows 220ms var(--ease-morph), opacity 180ms var(--ease-morph)" }}>
            <div className="min-h-0 overflow-hidden">
              <div className="fm-media-finder" data-open="true">
                <form className="fm-media-finder-form" onSubmit={runSearch}>
                  <Search size={15} aria-hidden="true" className="fm-media-finder-icon" />
                  <input ref={finderInputRef} type="text" value={query} maxLength={120} enterKeyHint="search" autoComplete="off"
                    onChange={(event) => { setQuery(event.target.value); setResults([]); setSearchNote(""); searchCtrl.current?.abort(); setSearching(false); }}
                    placeholder={fr ? "Kyoto, intérieur en cèdre" : "Kyoto cedar room"}
                    aria-label={fr ? "Rechercher des photos publiques vérifiées" : "Search verified public photos"} />
                  <button type="submit" className="fm-media-btn forma-press" disabled={searching || query.trim().length < 2}>{searching ? (fr ? "Recherche…" : "Searching…") : (fr ? "Chercher" : "Search")}</button>
                </form>
                {searchNote ? <p role="status" className="fm-media-note">{searchNote}</p> : null}
                {results.length > 0 ? (
                  <div className="fm-media-results" data-testid="media-web-results" aria-live="polite">
                    {results.map((photo) => (
                      <button key={photo.thumbUrl} type="button" className="fm-media-result forma-press forma-focus-glow" onClick={() => addWebPhoto(photo)} aria-label={`${fr ? "Ajouter" : "Add"} ${photo.title}`}>
                        <img src={photo.thumbUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.hidden = true; }} />
                        <span>{photo.credit || "Wikimedia Commons"}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          <div className="fm-media-drop" data-drag-over={dragOver} onDragOver={(event) => { if (!locked) { event.preventDefault(); setDragOver(true); } }} onDragLeave={() => setDragOver(false)} onDrop={handleDrop}>
            {entries.length === 0 ? (
              <div className="fm-media-empty-slot min-h-[160px]" data-testid="media-empty">
                <EmptyStatePlate variant="media" testId="media-empty-plate"
                  title={fr ? "Le mur attend sa première image" : "The wall is waiting for its first image"}
                  hint={fr ? "Dépose un fichier, colle une capture, ou choisis une photo vérifiée du web." : "Drop a file, paste a screenshot, or pick a verified web photo."}
                  actionLabel={locked ? undefined : fr ? "Ajouter un fichier" : "Add a file"} onAction={locked ? undefined : () => uploadRef.current?.click()}
                  secondaryLabel={locked ? undefined : fr ? "Chercher une photo web" : "Find a web photo"} onSecondary={locked ? undefined : () => setFinderOpen(true)} />
              </div>
            ) : boardState.view === "arc" ? (
              <Suspense fallback={<div className="fm-media-empty-slot min-h-[260px]">…</div>}>
                <LazyMediaArcDeck entries={entries} posterUrls={posterUrls} activeIndex={arcIndex} fr={fr} onSelectIndex={setArcIndex} onInspect={openLightbox} />
              </Suspense>
            ) : (
              <div className="fm-media-grid" data-count={entries.length}>
                {entries.map((entry, idx) => (
                  <MediaStageCard
                    key={entry.id} workspaceId={workspaceId} entry={entry} index={idx} total={entries.length}
                    posterUrl={posterUrls[entry.id]} fresh={entry.id === freshId} webFailed={Boolean(webFailed[entry.id])} fr={fr} locked={locked}
                    onInspect={(btn) => openLightbox(entry.id, btn)}
                    onAttachFile={(id, file) => void ingestFiles([file], id)}
                    onMove={(id, delta) => commitState(reorderMediaItem(entries, boardState, id, delta))}
                    onQuickEdit={(id, meta) => commitState(upsertMediaMeta(boardState, id, meta))}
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
                workspaceId={workspaceId} entries={entries} activeId={lightboxId} posterUrls={posterUrls} fr={fr} locked={locked}
                onSelectId={setLightboxId} onClose={closeLightbox}
                onSaveMeta={(id: string, meta: MediaItemMeta) => commitState(upsertMediaMeta(boardState, id, meta))}
                onRemove={(id, isExtra) => commitState(removeMediaItem(boardState, id, isExtra))}
              />
            </Suspense>
          ) : null}
        </section>
      </MediaBoardContext.Provider>
    );
  },
});

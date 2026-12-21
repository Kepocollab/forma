import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type RefObject } from "react";
import { createPortal } from "react-dom";
import { FolderOpen, X } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import { prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";
import {
  deleteCreation, dispatchOpenCreation, OPEN_CREATIONS_EVENT, OPEN_CREATION_EVENT, renameCreation, restoreCreation,
  useSavedCreations, type SavedCreation,
} from "@/storage/savedCreations";
import { CreationPreviewCard } from "./CreationPreviewCard";
import { bucketOf, SavedFolderTabs, useCardFlip, useDrawerFocusTrap, type Bucket } from "./SavedFolderParts";
import "@/styles/savedCreations.css";

export interface SavedFolderDrawerViewProps {
  open: boolean;
  lang: "fr" | "en";
  items: readonly SavedCreation[];
  deletingIds?: ReadonlySet<string>;
  filter?: Bucket;
  onFilterChange?: (bucket: Bucket) => void;
  onClose: () => void;
  onOpen: (item: SavedCreation, rect: DOMRect) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  panelRef?: RefObject<HTMLElement | null>;
  listRef?: RefObject<HTMLDivElement | null>;
}

const EMPTY_DELETING: ReadonlySet<string> = new Set();

export function SavedFolderDrawerView({
  open, lang, items, deletingIds = EMPTY_DELETING, filter = "all", onFilterChange,
  onClose, onOpen, onRename, onDelete, panelRef, listRef,
}: SavedFolderDrawerViewProps): JSX.Element {
  const fr = lang === "fr";
  const internalGridRef = useRef<HTMLDivElement | null>(null);
  const setGridRef = useCallback((el: HTMLDivElement | null) => {
    internalGridRef.current = el;
    if (listRef) listRef.current = el;
  }, [listRef]);

  const availableBuckets = useMemo(() => {
    const seen = new Set<Bucket>();
    for (const item of items) seen.add(bucketOf(item.kind));
    return Array.from(seen);
  }, [items]);
  const showTabs = items.length >= 4 && availableBuckets.length >= 2;
  const activeFilter: Bucket = showTabs && (filter === "all" || availableBuckets.includes(filter)) ? filter : "all";
  const visible = useMemo(
    () => (activeFilter === "all" ? items : items.filter((item) => bucketOf(item.kind) === activeFilter)),
    [activeFilter, items],
  );
  const visibleKey = useMemo(() => visible.map((it) => it.id).join("|"), [visible]);
  useCardFlip(internalGridRef, visibleKey, open);

  const tabs: Bucket[] = useMemo(() => ["all", ...availableBuckets], [availableBuckets]);
  const activeCount = items.filter((it) => !deletingIds.has(it.id)).length;

  return (
    <div
      className="sf-modal-backdrop" data-testid="saved-folder-modal" data-closing={!open ? "true" : undefined} inert={!open || undefined}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section
        ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="sf-modal-heading" tabIndex={-1}
        className="sf-modal-panel" data-layout="drawer" data-testid="saved-folder-drawer"
        data-empty={items.length === 0 ? "true" : undefined} data-closing={!open ? "true" : undefined}
      >
        <div className="sf-modal-head">
          <div className="sf-modal-title-row">
            <h2 id="sf-modal-heading" className="sf-modal-title">{fr ? "Créations" : "Saved"}</h2>
            {activeCount > 0 && (
              <span className="sf-modal-count"><LiquidTime text={String(activeCount)} running={false} done={false} /></span>
            )}
          </div>
          <button
            type="button" className="sf-close-btn forma-close-x" data-testid="saved-folder-close"
            data-closing={!open ? "true" : undefined} onClick={onClose} aria-label={fr ? "Fermer" : "Close"}
          >
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <SavedFolderTabs open={open} showTabs={showTabs} fr={fr} tabs={tabs} activeFilter={activeFilter} onFilterChange={onFilterChange} />

        {items.length === 0 ? (
          <div key="empty" className="sf-empty forma-tab-enter" data-testid="saved-folder-empty">
            <FolderOpen size={28} strokeWidth={1.4} aria-hidden="true" />
            <p className="sf-empty-title">{fr ? "Aucune création enregistrée" : "No saved micro-apps yet"}</p>
          </div>
        ) : (
          <div key="grid" ref={setGridRef} className="sf-grid forma-tab-enter" data-testid="saved-folder-grid">
            {visible.map((item, i) => (
              <CreationPreviewCard key={item.id} item={item} lang={lang} index={i} deleting={deletingIds.has(item.id)}
                onOpen={onOpen} onRename={onRename} onDelete={onDelete} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function SavedFolderModal({
  open, lang, onClose, onOpenCreation,
}: {
  open: boolean; lang: "fr" | "en";
  onClose: () => void; onOpenCreation: (item: SavedCreation, rect: DOMRect) => void;
}): JSX.Element | null {
  const fr = lang === "fr";
  const present = usePanelPresence(open, 240);
  const items = useSavedCreations();
  const panelRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const pendingDeleteRef = useRef<Map<string, number>>(new Map());
  const [filter, setFilter] = useState<Bucket>("all");
  const [deletingIds, setDeletingIds] = useState<ReadonlySet<string>>(() => new Set());
  const availableBuckets = useMemo(() => Array.from(new Set(items.map((item) => bucketOf(item.kind)))), [items]);
  const showTabs = items.length >= 4 && availableBuckets.length >= 2;

  useEffect(() => {
    if (filter !== "all" && (!showTabs || !availableBuckets.includes(filter))) setFilter("all");
  }, [availableBuckets, filter, showTabs]);

  useDrawerFocusTrap(open, panelRef, onClose);

  const commitDelete = useCallback((id: string) => {
    const timer = pendingDeleteRef.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    pendingDeleteRef.current.delete(id);
    deleteCreation(id);
    setDeletingIds((prev) => { if (!prev.has(id)) return prev; const next = new Set(prev); next.delete(id); return next; });
  }, []);

  const flushPendingDeletes = useCallback((resetState = true) => {
    if (pendingDeleteRef.current.size === 0) return;
    for (const id of Array.from(pendingDeleteRef.current.keys())) {
      const t = pendingDeleteRef.current.get(id);
      if (t !== undefined) window.clearTimeout(t);
      deleteCreation(id);
    }
    pendingDeleteRef.current.clear();
    if (resetState) setDeletingIds(new Set());
  }, []);

  useEffect(() => { if (!open) flushPendingDeletes(true); }, [flushPendingDeletes, open]);
  useEffect(() => () => flushPendingDeletes(false), [flushPendingDeletes]);

  const notifyUndo = useCallback((title: string, onUndo: () => void) => {
    window.dispatchEvent(new CustomEvent("forma:notify", {
      detail: { message: fr ? `« ${title} » supprimé` : `“${title}” deleted`, undoable: true, durationMs: 5000, onUndo },
    }));
  }, [fr]);

  const handleDelete = useCallback((id: string) => {
    if (pendingDeleteRef.current.has(id)) return;
    const target = items.find((it) => it.id === id);
    if (!target) return;
    if (prefersReduced()) {
      const removed = deleteCreation(id);
      if (removed) notifyUndo(removed.title, () => restoreCreation(removed));
      return;
    }
    setDeletingIds((prev) => { const next = new Set(prev); next.add(id); return next; });
    pendingDeleteRef.current.set(id, window.setTimeout(() => commitDelete(id), 220));
    notifyUndo(target.title, () => {
      const t = pendingDeleteRef.current.get(id);
      if (t !== undefined) {
        window.clearTimeout(t);
        pendingDeleteRef.current.delete(id);
        setDeletingIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
        return;
      }
      restoreCreation(target);
    });
  }, [commitDelete, items, notifyUndo]);

  const handleOpen = useCallback((item: SavedCreation, rect: DOMRect) => {
    onClose();
    onOpenCreation(item, rect);
  }, [onClose, onOpenCreation]);

  if (!present || typeof document === "undefined") return null;
  return createPortal(
    <SavedFolderDrawerView
      open={open} lang={lang} items={items} deletingIds={deletingIds} filter={filter}
      onFilterChange={setFilter} onClose={onClose} onOpen={handleOpen}
      onRename={renameCreation} onDelete={handleDelete} panelRef={panelRef} listRef={listRef}
    />,
    document.body,
  );
}

export function SavedCreationsHost({
  lang, onLaunchCreation,
}: {
  lang: "fr" | "en";
  onLaunchCreation?: (creation: SavedCreation, origin: { x: number; y: number }) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onOpenFolder = () => setOpen(true);
    window.addEventListener(OPEN_CREATIONS_EVENT, onOpenFolder);
    return () => window.removeEventListener(OPEN_CREATIONS_EVENT, onOpenFolder);
  }, []);

  useEffect(() => {
    const onOpenCreation = (e: Event) => {
      if (e.defaultPrevented) return;
      const detail = (e as CustomEvent<{ creation: SavedCreation; anchorRect?: DOMRect | null }>).detail;
      if (!detail?.creation) return;
      const rect = detail.anchorRect ?? null;
      onLaunchCreation?.(detail.creation, {
        x: rect ? rect.left + rect.width / 2 : 60,
        y: rect ? rect.top + rect.height / 2 : window.innerHeight - 60,
      });
    };
    window.addEventListener(OPEN_CREATION_EVENT, onOpenCreation);
    return () => window.removeEventListener(OPEN_CREATION_EVENT, onOpenCreation);
  }, [onLaunchCreation]);

  return (
    <SavedFolderModal
      open={open} lang={lang} onClose={() => setOpen(false)}
      onOpenCreation={(item, rect) => dispatchOpenCreation(item, rect)}
    />
  );
}

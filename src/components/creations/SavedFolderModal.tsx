import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { createPortal, flushSync } from "react-dom";
import { FolderOpen, X } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { flip, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import {
  deleteCreation, dispatchOpenCreation, OPEN_CREATIONS_EVENT, OPEN_CREATION_EVENT, renameCreation, restoreCreation,
  useSavedCreations, type CreationKind, type SavedCreation,
} from "@/storage/savedCreations";
import { CreationPreviewCard } from "./CreationPreviewCard";
import "@/styles/savedCreations.css";

type Bucket = "all" | "notebook" | "outil" | "dev" | "other";

const LABELS: Record<Bucket, [string, string]> = {
  all: ["Tout", "All"], notebook: ["Notes", "Notes"], outil: ["Outils", "Tools"], dev: ["Dev", "Dev"], other: ["Autres", "Other"],
};

function bucketOf(kind: CreationKind): Bucket {
  return kind === "notebook" || kind === "outil" || kind === "dev" ? kind : "other";
}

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

const DIALOG_FOCUSABLE = 'button:not(:disabled),[href],input:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';
const EMPTY_DELETING: ReadonlySet<string> = new Set();

export function SavedFolderDrawerView({
  open, lang, items, deletingIds = EMPTY_DELETING, filter = "all", onFilterChange,
  onClose, onOpen, onRename, onDelete, panelRef, listRef,
}: SavedFolderDrawerViewProps): JSX.Element {
  const fr = lang === "fr";
  const roving = useRovingHighlight("[role='tab']");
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
  const label = (bucket: Bucket) => (fr ? LABELS[bucket][0] : LABELS[bucket][1]);
  const tabs: Bucket[] = ["all", ...availableBuckets];
  const activeCount = items.filter((it) => !deletingIds.has(it.id)).length;
  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const nextIdx = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : dir ? (idx + dir + tabs.length) % tabs.length : -1;
    if (nextIdx < 0) return;
    const next = tabs[nextIdx];
    if (!next) return;
    e.preventDefault();
    onFilterChange?.(next);
    e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-testid="saved-filter-${next}"]`)?.focus();
  };

  return (
    <div
      className="sf-modal-backdrop"
      data-testid="saved-folder-modal"
      data-closing={!open || undefined}
      inert={!open || undefined}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sf-modal-heading"
        tabIndex={-1}
        className="sf-modal-panel"
        data-layout="drawer"
        data-testid="saved-folder-drawer"
        data-empty={items.length === 0 ? "true" : undefined}
        data-closing={!open || undefined}
      >
        <div className="sf-modal-head">
          <div className="sf-modal-title-row">
            <h2 id="sf-modal-heading" className="sf-modal-title">{fr ? "Créations" : "Saved"}</h2>
            {activeCount > 0 && <span className="sf-modal-count">{activeCount}</span>}
          </div>
          <button type="button" className="sf-close-btn" data-testid="saved-folder-close" onClick={onClose} aria-label={fr ? "Fermer" : "Close"}>
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        {showTabs && (
          <div
            className="sf-tabs" role="tablist" aria-label={fr ? "Filtrer les créations" : "Filter saved micro-apps"}
            ref={roving.containerRef} onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}
          >
            <RovingPill style={roving.pillStyle} />
            {tabs.map((bucket, idx) => (
              <button
                key={bucket} type="button" role="tab" className="sf-tab" data-testid={`saved-filter-${bucket}`}
                aria-selected={activeFilter === bucket} tabIndex={activeFilter === bucket ? 0 : -1}
                onClick={() => onFilterChange?.(bucket)} onKeyDown={(e) => onTabKeyDown(e, idx)}
              >
                {label(bucket)}
              </button>
            ))}
          </div>
        )}

        {items.length === 0 ? (
          <div className="sf-empty" data-testid="saved-folder-empty">
            <FolderOpen size={28} strokeWidth={1.4} aria-hidden="true" />
            <p className="sf-empty-title">{fr ? "Aucune création enregistrée" : "No saved micro-apps yet"}</p>
          </div>
        ) : (
          <div ref={listRef} className="sf-grid" data-testid="saved-folder-grid">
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
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const pendingDeleteRef = useRef<Map<string, number>>(new Map());
  const [filter, setFilter] = useState<Bucket>("all");
  const [deletingIds, setDeletingIds] = useState<ReadonlySet<string>>(() => new Set());
  const availableBuckets = useMemo(() => Array.from(new Set(items.map((item) => bucketOf(item.kind)))), [items]);
  const showTabs = items.length >= 4 && availableBuckets.length >= 2;
  useEffect(() => {
    if (filter !== "all" && (!showTabs || !availableBuckets.includes(filter))) setFilter("all");
  }, [availableBuckets, filter, showTabs]);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      const previous = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const targets = Array.from(panel.querySelectorAll<HTMLElement>(DIALOG_FOCUSABLE)).filter((n) => n.getClientRects().length > 0 && !n.closest("[inert]"));
      if (!targets.length) { e.preventDefault(); panel.focus({ preventScroll: true }); return; }
      const idx = targets.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey ? idx <= 0 : idx < 0 || idx >= targets.length - 1) {
        e.preventDefault();
        (e.shiftKey ? targets[targets.length - 1] : targets[0])?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  const commitDelete = useCallback((id: string) => {
    const timer = pendingDeleteRef.current.get(id); if (timer !== undefined) window.clearTimeout(timer);
    pendingDeleteRef.current.delete(id);
    const getSiblings = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>('.sf-card:not([data-deleting="true"])') ?? []);
    flip(getSiblings, () => flushSync(() => {
      deleteCreation(id);
      setDeletingIds((prev) => { if (!prev.has(id)) return prev; const next = new Set(prev); next.delete(id); return next; });
    }), 240);
  }, []);

  const flushPendingDeletes = useCallback((resetState = true) => {
    if (pendingDeleteRef.current.size === 0) return;
    for (const id of Array.from(pendingDeleteRef.current.keys())) {
      const t = pendingDeleteRef.current.get(id); if (t !== undefined) window.clearTimeout(t);
      deleteCreation(id);
    }
    pendingDeleteRef.current.clear();
    if (resetState) setDeletingIds(new Set());
  }, []);
  useEffect(() => { if (!open) flushPendingDeletes(true); }, [flushPendingDeletes, open]);
  useEffect(() => () => flushPendingDeletes(false), [flushPendingDeletes]);

  const notifyUndo = useCallback((title: string, onUndo: () => void) => {
    window.dispatchEvent(new CustomEvent("forma:notify", { detail: {
      message: fr ? `« ${title} » supprimé` : `“${title}” deleted`, undoable: true, durationMs: 5000, onUndo,
    } }));
  }, [fr]);

  const handleDelete = useCallback((id: string) => {
    if (pendingDeleteRef.current.has(id)) return;
    const target = items.find((it) => it.id === id);
    if (!target) return;
    if (prefersReduced()) {
      const removed = deleteCreation(id); if (removed) notifyUndo(removed.title, () => restoreCreation(removed));
      return;
    }
    setDeletingIds((prev) => { const next = new Set(prev); next.add(id); return next; });
    pendingDeleteRef.current.set(id, window.setTimeout(() => commitDelete(id), 220));
    notifyUndo(target.title, () => {
      const t = pendingDeleteRef.current.get(id);
      if (t !== undefined) { window.clearTimeout(t); pendingDeleteRef.current.delete(id); setDeletingIds((prev) => { const next = new Set(prev); next.delete(id); return next; }); return; }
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

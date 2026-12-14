import { ArrowLeft, Check, Paperclip, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { DraftReview } from "@/hooks/workspaceChoices";
import type { ContextLang, LocalSource, NormalizedRect, RetentionMode, SourceExcerpt } from "@/context/types";
import { formatBytes, formatSourceKindLabel, getSourceCopy } from "./contextLabels";
import { useReaderPresence } from "./useReaderPresence";
import { usePanelPresence } from "@/components/studio/Popup";
import { SourceReaderContent } from "./SourceReaderContent";

export interface SourceReaderDrawerProps {
  open: boolean;
  source: LocalSource | null;
  excerpts: ReadonlyArray<SourceExcerpt>;
  highlightedExcerptId?: string | null;
  mode: "draft" | "workspace";
  lang: ContextLang;
  triggerEl?: HTMLElement | null;
  workspaceHasUpdates?: boolean;
  draftReview?: DraftReview;
  onClose: () => void;
  onChangeRetention: (sourceId: string, retention: RetentionMode) => void;
  onRemoveSource: (sourceId: string) => void;
  onForgetSource: (sourceId: string) => void;
  onReattachSource?: (sourceId: string, file?: File) => void;
  onChangeIncludedPages?: (sourceId: string, pages: number[]) => void;
  onChangeIncludedColumns?: (sourceId: string, columns: number[]) => void;
  onToggleExcerpt?: (excerptId: string, selected: boolean) => void;
  onUpdateExcerptText?: (excerptId: string, text: string) => void;
  onUpdateImageRegion?: (sourceId: string, region: NormalizedRect, text: string) => void;
  onViewWorkspaceChanges?: (workspaceId: string) => void;
}

const DEFAULT_WIDTH = 400;
const MIN_WIDTH = 320;
const MAX_WIDTH = 640;

export function SourceReaderDrawer(props: SourceReaderDrawerProps) {
  const live = useReaderPresence(props);
  const { open } = live;
  const presence = usePanelPresence(open, 240);
  const retained = useRef(live);
  const removed = useRef(false);
  if (live.source) retained.current = live;
  if (open) removed.current = false;
  const view = live.source ? live : retained.current;
  const compact = Boolean(view.draftReview);
  const {
    source, excerpts, highlightedExcerptId, mode, lang, triggerEl, workspaceHasUpdates, draftReview,
    onChangeRetention, onRemoveSource, onForgetSource, onReattachSource, onChangeIncludedPages,
    onChangeIncludedColumns, onToggleExcerpt, onUpdateExcerptText, onUpdateImageRegion, onViewWorkspaceChanges,
  } = view;
  const onClose = live.onClose;
  const copy = getSourceCopy(lang);
  const removeAndClose = (action: () => void) => { removed.current = true; action(); onClose(); };
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [resizing, setResizing] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const desktopCloseRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  const reattachInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocused = triggerEl ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const raf = window.requestAnimationFrame(() => {
      const button = closeBtnRef.current?.getClientRects().length ? closeBtnRef.current : desktopCloseRef.current;
      button?.focus({ preventScroll: true });
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const items = [...drawerRef.current.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [tabindex]")]
        .filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && Boolean(el.getClientRects().length));
      const first = items[0], last = items.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !drawerRef.current.contains(active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      prevFocused?.focus({ preventScroll: true });
    };
  }, [open, triggerEl]);

  const mounted = !removed.current && (open || live.closing || (!compact && presence));
  const exiting = !open && !compact;
  const exitShift = typeof window !== "undefined" && window.matchMedia("(max-width: 859px)").matches
    ? "translate3d(0, 100%, 0)" : "translate3d(100%, 0, 0)";
  if (!source || !mounted) return null;

  const isDeviceRetained = source.retention === "device";
  const isDetached = source.availability === "detached";
  const kindLabel = formatSourceKindLabel(source.kind, lang);
  const fr=lang==="fr";
  const metaLine = draftReview ? (fr ? "Dans ta demande" : "In your request") : source.sizeBytes > 0 ? `${kindLabel} · ${formatBytes(source.sizeBytes)}` : kindLabel;

  function startResize(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    dragRef.current = { startX: event.clientX, startWidth: width };
    setResizing(true);
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* progressive */ }
  }

  function moveResize(event: ReactPointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = drag.startX - event.clientX;
    setWidth(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(drag.startWidth + delta))));
  }

  function endResize(): void {
    dragRef.current = null;
    setResizing(false);
  }

  function handleResizeKey(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setWidth((w) => Math.min(MAX_WIDTH, w + 24));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setWidth((w) => Math.max(MIN_WIDTH, w - 24));
    }
  }

  function handleReattachFile(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    if (file && source) onReattachSource?.(source.id, file);
    event.target.value = "";
  }

  return (
    <div className="fc-drawer-layer" data-open={open} inert={!open} aria-hidden={!open || undefined}>
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        data-closing={!open ? "true" : "false"} className="fc-drawer-scrim forma-scrim forma-backdrop-scrim"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fc-reader-title"
        data-testid={open ? "source-reader-drawer" : undefined} data-compact={Boolean(draftReview)}
        data-resizing={resizing} data-closing={!open ? "true" : "false"}
        style={{ "--fc-drawer-w": `${width}px`, transform: exiting ? exitShift : undefined, opacity: exiting ? 0 : undefined, transition: compact ? undefined : "transform 220ms var(--ease-morph), opacity 200ms var(--ease-morph)" } as React.CSSProperties}
        className="fc-reader-drawer"
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={lang === "fr" ? "Redimensionner le panneau" : "Resize reader drawer"}
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onKeyDown={handleResizeKey}
          className="fc-drawer-handle"
        />

        <header className="fc-drawer-head">
          <button
            ref={closeBtnRef}
            type="button"
            data-testid="reader-back-btn"
            onClick={onClose}
            className="fc-drawer-back forma-press"
          >
            <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
            <span>{copy.back}</span>
          </button>

          <div className="min-w-0 flex-1">
            <h2 id="fc-reader-title" className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[var(--fg)]">
              {source.title}
            </h2>
            <p className="truncate text-[12px] tabular-nums text-[var(--fg-muted)]">{metaLine}</p>
          </div>

          <button
            type="button"
            ref={desktopCloseRef}
            data-testid="reader-close-btn"
            onClick={onClose}
            aria-label={copy.close}
            className="fc-drawer-close forma-press forma-ghost"
          >
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {isDetached ? (
            <div data-testid="reader-detached-state" className="space-y-3 rounded-[16px] bg-[var(--surface-alt)] p-4">
              <p className="text-[13px] font-medium text-[var(--fg)]">{copy.detachedTitle}</p>
              <p className="text-[12px] leading-snug text-[var(--fg-muted)]">{copy.keepOnDeviceNote}</p>
              <input
                ref={reattachInputRef}
                type="file"
                accept=".txt,.md,.csv,.pdf,.png,.jpg,.jpeg"
                onChange={handleReattachFile}
                className="sr-only"
                tabIndex={-1}
              />
              {onReattachSource ? (
                <button
                  type="button"
                  data-testid="reader-reattach-btn"
                  onClick={() => reattachInputRef.current?.click()}
                  className="fc-btn-primary forma-press"
                >
                  <Paperclip size={13} strokeWidth={2} aria-hidden="true" />
                  <span>{copy.reattachSource}</span>
                </button>
              ) : null}
            </div>
          ) : (
            <SourceReaderContent
              source={source}
              excerpts={excerpts}
              highlightedExcerptId={highlightedExcerptId}
              lang={lang}
              workspaceHasUpdates={workspaceHasUpdates} draftReview={draftReview}
              onChangeIncludedPages={onChangeIncludedPages}
              onChangeIncludedColumns={onChangeIncludedColumns}
              onToggleExcerpt={onToggleExcerpt}
              onUpdateExcerptText={onUpdateExcerptText}
              onUpdateImageRegion={onUpdateImageRegion}
              onViewWorkspaceChanges={onViewWorkspaceChanges}
            />
          )}
        </div>

        <footer className="fc-drawer-foot">
          <label className="relative flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              data-testid="reader-retention-toggle"
              checked={isDeviceRetained}
              onChange={(e) => onChangeRetention(source.id, e.target.checked ? "device" : "memory")}
              className="fc-checkbox-input"
            />
            <span className="fc-checkbox-box mt-0.5" data-checked={isDeviceRetained} aria-hidden="true">
              {isDeviceRetained ? <Check size={11} strokeWidth={2.5} /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] font-medium text-[var(--fg)]">{draftReview ? fr ? "Garder l’extrait après l’envoi" : "Keep the excerpt after sending" : copy.keepOnDevice}</span>
              <span className="mt-0.5 block text-[12px] leading-snug text-[var(--fg-muted)]">{draftReview ? fr ? "Sur cet appareil, dans le nouvel espace." : "On this device, in the new workspace." : copy.keepOnDeviceNote}</span>
            </span>
          </label>

          <div className="mt-3 flex items-center justify-start gap-2 border-t border-[var(--line)] pt-3">
            {mode === "draft" ? (
              <button
                type="button"
                data-testid="reader-remove-draft-btn"
                onClick={() => removeAndClose(() => onRemoveSource(source.id))}
                className="fc-btn-secondary forma-press"
              >
                <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>{copy.removeDraft}</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="reader-forget-btn"
                onClick={() => removeAndClose(() => onForgetSource(source.id))}
                className="fc-btn-secondary forma-press"
              >
                <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>{copy.forgetSource}</span>
              </button>
            )}
          </div>
        </footer>
      </aside>
    </div>
  );
}

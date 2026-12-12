import { ArrowLeft, CopyPlus, Lock, LockOpen, MoreHorizontal, Pencil, Plus, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { WorkspaceStatus } from "@/engine/workspaceStore";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { useTravelLens } from "@/hooks/useTravelLens";
import { TabRunIndicator, TabRunRetryButton, type TabRun } from "./TabRunIndicator";

export interface WorkspaceBarItem {
  id: string; scenarioId: string; title: string; patchCount: number;
  hasCustomState: boolean; updatedAt: number; verdict?: string; status?: WorkspaceStatus; run?: TabRun;
}

export interface WorkspaceBarProps {
  items: WorkspaceBarItem[]; activeId: string;
  onSelect: (id: string) => void; onRemove: (id: string) => void;
  parentEntry?: { scenarioId: string; title: string } | null; onGoBack?: () => void;
  patchCount: number;
  /** Rename the active branch inline (Enter / blur saves, Escape cancels). */
  onRename?: (id: string, title: string) => void;
  /** Clone the active branch, state and patches included, into a new tab. */
  onDuplicate?: (id: string) => void;
  /** Flip the active branch between exploring and locked-decision states. */
  onToggleStatus?: (id: string) => void;
  /** Quiet `New` pill back to the home canvas. */
  onNew?: () => void;
  /** On the home canvas, keep the saved tray visible so reopening is one click. */
  forceTray?: boolean;
  /** Relaunch a workspace whose generation failed or was interrupted. */
  onRetry?: (id: string) => void;
}

const TAB_ORDER_KEY = "forma-tab-order";
function readTabOrder(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(TAB_ORDER_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(0, 32) : [];
  } catch { return []; }
}

const FOCUS_OUT = "focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-2";
const FOCUS_IN = "focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-[-2px]";
const MINI_BTN = "forma-press relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]";
const MINI_CALM = "opacity-45 transition-opacity duration-[180ms] ease-[var(--ease-out)] hover:opacity-100 focus-visible:opacity-100";
const MORE_BTN = "forma-press inline-flex h-7 w-6 shrink-0 items-center justify-center rounded-full hover:bg-[var(--surface-hover)]";
const MENU_ITEM = "forma-press relative z-10 flex h-8 w-full items-center gap-2 rounded-[10px] px-2.5 text-left text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-[-2px]";

function isModified(item: WorkspaceBarItem): boolean { return item.hasCustomState || item.patchCount > 0; }

export function resolveTabTargetIndex(currentIndex: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  const base = currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
  if (key === "ArrowRight") return (base + 1) % count;
  if (key === "ArrowLeft") return (base - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function mergeStableTabOrder(previousOrder: string[], items: WorkspaceBarItem[]): WorkspaceBarItem[] {
  const byId = new Map(items.map((item) => [item.id, item])); const seen = new Set<string>(); const kept: WorkspaceBarItem[] = [];
  for (const id of previousOrder) { const item = byId.get(id); if (item) { kept.push(item); seen.add(id); } }
  return [...items.filter((item) => !seen.has(item.id)), ...kept];
}

function shouldShowTray(items: WorkspaceBarItem[]): boolean {
  if (items.length >= 2) return true;
  const first = items[0]; return Boolean(first && isModified(first));
}

interface TabActionsMenuProps {
  item: WorkspaceBarItem; locked: boolean; open: boolean;
  onToggle: () => void; onClose: () => void;
  onDuplicate?: (id: string) => void; onToggleStatus?: (id: string) => void;
  onRename?: (item: WorkspaceBarItem) => void; lockWave: ReturnType<typeof useOpticalWave>;
}

/** Active-tab actions behind one calm `⋯` menu; items stay in SSR markup (hidden while closed). */
function TabActionsMenu({ item, locked, open, onToggle, onClose, onDuplicate, onToggleStatus, onRename, lockWave }: TabActionsMenuProps) {
  const btnRef = useRef<HTMLButtonElement | null>(null); const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [highlighted, setHighlighted] = useState(0); const [highlight, setHighlight] = useState({ y: 0, h: 0 });
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const onPointer = (event: PointerEvent): void => { const t = event.target as Node; if (!btnRef.current?.contains(t) && !menuRef.current?.contains(t)) onClose(); };
    const onKey = (event: globalThis.KeyboardEvent): void => { if (event.key === "Escape") { event.preventDefault(); onClose(); btnRef.current?.focus({ preventScroll: true }); } };
    const onDismiss = (): void => onClose();
    document.addEventListener("pointerdown", onPointer); document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onDismiss); window.addEventListener("wheel", onDismiss, { passive: true });
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); window.removeEventListener("resize", onDismiss); window.removeEventListener("wheel", onDismiss); };
  }, [open, onClose]);
  useLayoutEffect(() => {
    if (!open) return;
    const el = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[highlighted];
    if (el) setHighlight({ y: el.offsetTop, h: el.offsetHeight });
  }, [open, highlighted]);
  function syncHighlight(target: HTMLButtonElement): void {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(target); if (index >= 0) setHighlighted(index);
  }
  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]; if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLButtonElement); event.preventDefault();
    items[(idx + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus({ preventScroll: true });
  }
  function handleToggle(): void {
    if (!open && btnRef.current) { const r = btnRef.current.getBoundingClientRect(); setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 184)) }); }
    onToggle();
  }
  const lockLabel = locked ? "Unlock decision" : "Lock decision";
  const menu = (
    <div ref={menuRef} role="menu" hidden={!open} onKeyDown={onMenuKeyDown}
      className="forma-select-menu forma-glass-popover fixed z-50 w-44 rounded-[16px] border border-[var(--line)] p-1.5 shadow-[var(--shadow-z2)]"
      style={open && pos ? { top: pos.top, left: pos.left } : undefined}>
      <div className="relative">
        <span aria-hidden="true" className="forma-menu-highlight absolute inset-x-0 top-0" style={{ transform: `translate3d(0, ${highlight.y}px, 0)`, height: `${highlight.h}px` }} />
      {onDuplicate ? (
        <button type="button" role="menuitem" aria-label="Duplicate workspace" title="Duplicate workspace" className={`${MENU_ITEM} text-[var(--fg)]`}
          onPointerEnter={(event) => syncHighlight(event.currentTarget)} onFocus={(event) => syncHighlight(event.currentTarget)}
          onClick={() => { onClose(); onDuplicate(item.id); }}>
          <CopyPlus size={13} strokeWidth={1.9} aria-hidden="true" />{item.title.includes("(Plan ") ? "Duplicate plan" : "Create Plan B"}
        </button>
      ) : null}
      {onToggleStatus ? (
        <button type="button" role="menuitem" aria-label={lockLabel} aria-pressed={locked}
          title={locked ? "Locked — click to mark exploring" : "Exploring — click to lock decision"}
          onPointerDown={lockWave.onPointerDown} onPointerEnter={(event) => syncHighlight(event.currentTarget)} onFocus={(event) => syncHighlight(event.currentTarget)}
          onClick={(event) => { lockWave.trigger(event, locked ? "signal" : "positive"); onClose(); onToggleStatus(item.id); }}
          className={`${MENU_ITEM} forma-wave-host ${locked ? "bg-[var(--positive-soft)] text-[var(--positive)]" : "text-[var(--fg)]"}`}>
          <span key={locked ? "locked" : "open"} className={locked ? "forma-lock-confirm inline-flex items-center justify-center" : "inline-flex items-center justify-center"}>
            {locked ? <Lock size={13} strokeWidth={1.9} aria-hidden="true" /> : <LockOpen size={13} strokeWidth={1.9} aria-hidden="true" />}
          </span>{lockLabel}
        </button>
      ) : null}
      {onRename ? (
        <button type="button" role="menuitem" aria-label="Rename workspace" title="Rename workspace" className={`${MENU_ITEM} text-[var(--fg)]`}
          onPointerEnter={(event) => syncHighlight(event.currentTarget)} onFocus={(event) => syncHighlight(event.currentTarget)}
          onClick={() => { onClose(); onRename(item); }}>
          <Pencil size={13} strokeWidth={1.9} aria-hidden="true" />Rename
        </button>
      ) : null}
      </div>
    </div>
  );
  return (
    <div className="relative z-10 shrink-0">
      <button ref={btnRef} type="button" aria-label="Workspace actions" aria-haspopup="menu" aria-expanded={open} title="Workspace actions" onClick={handleToggle}
        className={locked ? `${MORE_BTN} ${FOCUS_IN} text-[var(--fg)] opacity-100` : `${MORE_BTN} ${MINI_CALM} ${FOCUS_IN} text-[var(--fg-muted)] hover:text-[var(--fg)]`}>
        <MoreHorizontal size={13} strokeWidth={2} aria-hidden="true" />
      </button>
      {typeof window !== "undefined" && typeof document !== "undefined" && document.body ? createPortal(menu, document.body) : menu}
    </div>
  );
}

export function WorkspaceBar({ items, activeId, onSelect, onRemove, parentEntry, onGoBack, onRename, onDuplicate, onToggleStatus, onNew, forceTray = false, onRetry }: WorkspaceBarProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lockWave = useOpticalWave("positive");
  const [tabOrder, setTabOrder] = useState<string[]>(() => (typeof localStorage === "undefined" ? [] : readTabOrder()));
  const cancelledRef = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [closingIds, setClosingIds] = useState<ReadonlySet<string>>(new Set());
  const [openMenuForId, setOpenMenuForId] = useState<string | null>(null);
  const closeMenu = useCallback((): void => setOpenMenuForId(null), []);
  const closeTimersRef = useRef<Map<string, number>>(new Map());
  useEffect(() => () => { closeTimersRef.current.forEach((timer) => window.clearTimeout(timer)); closeTimersRef.current.clear(); }, []);
  const orderedItems = mergeStableTabOrder(tabOrder, items);
  useEffect(() => {
    const nextOrder = orderedItems.map((item) => item.id);
    if (nextOrder.length !== tabOrder.length || nextOrder.some((id, index) => id !== tabOrder[index])) {
      setTabOrder(nextOrder);
      try { localStorage.setItem(TAB_ORDER_KEY, JSON.stringify(nextOrder)); } catch { /* private mode: order stays in memory */ }
    }
  }, [orderedItems, tabOrder]);
  const showTray = orderedItems.length > 0 && (forceTray || shouldShowTray(orderedItems));
  const canRemove = orderedItems.length > 1;
  const lens = useTravelLens(activeId, `${showTray}:${canRemove}:${orderedItems.map((item) => `${item.id}:${item.title}:${item.verdict ?? ""}:${item.status ?? ""}`).join("|")}`);
  const showBack = Boolean(parentEntry && onGoBack);
  const railRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = railRef.current; if (!el) return;
    const sync = (): void => { el.style.setProperty("--fade-l", el.scrollLeft > 2 ? "24px" : "0px"); el.style.setProperty("--fade-r", el.scrollLeft + el.clientWidth < el.scrollWidth - 2 ? "24px" : "0px"); };
    sync(); el.addEventListener("scroll", sync, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null; observer?.observe(el);
    return () => { el.removeEventListener("scroll", sync); observer?.disconnect(); };
  }, [showTray, orderedItems.length]);
  if (!showTray && !showBack && !onNew) return null;

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const targetIndex = resolveTabTargetIndex(index, event.key, orderedItems.length);
    if (targetIndex === null) return;
    const target = orderedItems[targetIndex]; if (!target) return;
    event.preventDefault(); onSelect(target.id); tabRefs.current[targetIndex]?.focus();
  }
  function beginRename(item: WorkspaceBarItem): void {
    if (!onRename) return;
    cancelledRef.current = false; setDraft(item.title); setEditingId(item.id);
  }
  function commitRename(): void {
    if (editingId === null) return;
    const title = draft.trim(); const current = orderedItems.find((item) => item.id === editingId);
    if (title && title !== current?.title) onRename?.(editingId, title);
    setEditingId(null);
  }
  function handleRemove(id: string): void {
    if (closingIds.has(id)) return;
    if (typeof window === "undefined" || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { onRemove(id); return; }
    setClosingIds((prev) => new Set(prev).add(id));
    const timer = window.setTimeout(() => { closeTimersRef.current.delete(id); setClosingIds((prev) => { const next = new Set(prev); next.delete(id); return next; }); onRemove(id); }, 180);
    closeTimersRef.current.set(id, timer);
  }
  function handleRenameKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter") { event.preventDefault(); commitRename(); }
    else if (event.key === "Escape") { event.preventDefault(); cancelledRef.current = true; setEditingId(null); }
  }

  return (
    <div className="forma-reveal mb-2.5 flex items-center gap-2 px-0.5">
      {onNew ? (
        <button type="button" aria-label="+ New" onClick={onNew} className={`forma-press ${FOCUS_OUT} inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--surface-alt)] px-2.5 text-[12px] font-medium text-[var(--fg)] transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]`}>
          <Plus size={12} strokeWidth={2} aria-hidden="true" />New
        </button>
      ) : null}
      {showBack && parentEntry && onGoBack ? (
        <button type="button" onClick={onGoBack} className={`forma-press forma-ghost ${FOCUS_OUT} inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full pe-3 ps-2 text-[12px] font-medium text-[var(--fg-muted)]`}>
          <ArrowLeft size={13} strokeWidth={1.9} aria-hidden="true" />
          <span className="max-w-[168px] truncate sm:max-w-[220px]">{parentEntry.title}</span>
        </button>
      ) : null}
      {showTray ? (
        <>
          <div ref={railRef} className="forma-scroll-x forma-fade-rail min-w-0 overflow-x-auto overscroll-contain rounded-full bg-[var(--surface-alt)] p-1">
            <div ref={lens.containerRef} role="tablist" aria-label="Saved workspaces" className="forma-lens-group relative flex w-max items-center gap-1">
              {lens.lensStyle && editingId !== activeId ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} /> : null}
              {orderedItems.map((item, index) => {
                const active = item.id === activeId; const modified = isModified(item);
                const editing = active && editingId === item.id; const locked = item.status === "locked";
                const lensOn = active && Boolean(lens.lensStyle) && !editing;
                return (
                  <div key={item.id} ref={lens.setItemRef(item.id)} data-closing={closingIds.has(item.id) ? "true" : "false"}
                    className={`forma-tab-enter ${closingIds.has(item.id) ? "forma-tab-exit " : ""}flex shrink-0 items-center rounded-full transition-colors duration-[180ms] ease-[var(--ease-out)] ${active ? (lensOn ? "gap-1.5 pe-1 text-[var(--fg)]" : "gap-1.5 bg-[var(--surface)] pe-1 text-[var(--fg)] shadow-[var(--shadow-thumb)]") : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>
                    {editing ? (
                      <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.currentTarget.select()}
                        onBlur={() => { if (cancelledRef.current) { cancelledRef.current = false; return; } commitRename(); }}
                        onKeyDown={handleRenameKeyDown} aria-label="Workspace title" maxLength={64}
                        className={`relative z-10 h-7 w-[132px] rounded-full bg-transparent px-2 text-[12px] font-medium text-[var(--fg)] outline-none ${FOCUS_IN}`} />
                    ) : (
                      <button type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1}
                        ref={(node) => { tabRefs.current[index] = node; }}
                        onClick={() => onSelect(item.id)} onDoubleClick={() => beginRename(item)}
                        onKeyDown={(event) => handleTabKeyDown(event, index)} title={item.title}
                        className={`forma-press ${FOCUS_IN} relative z-10 inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full ps-2.5 text-[12px] font-medium ${canRemove ? "pe-1" : "pe-2.5"}`}>
                        {modified ? (<span className="sr-only">Modified</span>) : null}
                        <span className={orderedItems.length <= 2 ? "max-w-[200px] truncate sm:max-w-[260px]" : "max-w-[120px] truncate sm:max-w-[144px]"}>{item.title}</span>
                        {item.run ? <TabRunIndicator run={item.run} /> : null}
                        {locked ? (<><Lock size={11} strokeWidth={2} aria-hidden="true" className="shrink-0 text-[var(--positive)]" /><span className="sr-only">Locked</span></>) : null}
                        {item.verdict ? (
                          <span className={`forma-verdict-chip hidden shrink-0 rounded-full px-1.5 py-0.5 text-[12px] font-medium leading-[1.25] tabular-nums sm:inline ${locked ? "bg-[var(--positive-soft)] text-[var(--positive)]" : lensOn ? "bg-transparent text-[var(--fg-muted)]" : "bg-[var(--surface-alt)] text-[var(--fg-muted)]"}`} data-testid="workspace-verdict">
                            <span className="forma-mask-clip"><span key={item.verdict} className="forma-mask-roll">{item.verdict}</span></span>
                          </span>
                        ) : null}
                      </button>
                    )}
                    {!editing && item.run && onRetry ? <TabRunRetryButton run={item.run} onRetry={() => onRetry(item.id)} /> : null}
                    {active && !editing && (onDuplicate || onToggleStatus || onRename) ? (
                      <TabActionsMenu item={item} locked={locked} open={openMenuForId === item.id}
                        onToggle={() => setOpenMenuForId((prev) => (prev === item.id ? null : item.id))} onClose={closeMenu}
                        onDuplicate={onDuplicate} onToggleStatus={onToggleStatus} onRename={beginRename} lockWave={lockWave} />
                    ) : null}
                    {canRemove ? (
                      <button type="button" onClick={() => handleRemove(item.id)} aria-label={`Remove ${item.title}`} className={`${MINI_BTN} ${MINI_CALM} me-1`}>
                        <X size={11} strokeWidth={2} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

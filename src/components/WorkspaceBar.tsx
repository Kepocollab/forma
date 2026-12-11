import { ArrowLeft, CopyPlus, Layers, Lock, LockOpen, Pencil, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { WorkspaceStatus } from "@/engine/workspaceStore";
import { useOpticalWave } from "@/hooks/useOpticalWave";

export interface WorkspaceBarItem {
  id: string;
  scenarioId: string;
  title: string;
  patchCount: number;
  hasCustomState: boolean;
  updatedAt: number;
  verdict?: string;
  status?: WorkspaceStatus;
}

export interface WorkspaceBarProps {
  items: WorkspaceBarItem[];
  activeId: string;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  parentEntry?: { scenarioId: string; title: string } | null;
  onGoBack?: () => void;
  patchCount: number;
  /** Rename the active branch inline (Enter / blur saves, Escape cancels). */
  onRename?: (id: string, title: string) => void;
  /** Clone the active branch, state and patches included, into a new tab. */
  onDuplicate?: (id: string) => void;
  /** Flip the active branch between exploring and locked-decision states. */
  onToggleStatus?: (id: string) => void;
  /** LOT 21: quiet `+ New` pill back to the "What are you deciding?" home canvas. */
  onNew?: () => void;
  /** On the home canvas, keep the saved tray visible so reopening is one click. */
  forceTray?: boolean;
}

const FOCUS_OUT = "focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-2";
const FOCUS_IN = "focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-[-2px]";
const MINI_BTN =
  "forma-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]";
const MINI_CALM =
  "opacity-45 transition-opacity duration-[180ms] ease-[var(--ease-out)] hover:opacity-100 focus-visible:opacity-100";

function isModified(item: WorkspaceBarItem): boolean {
  return item.hasCustomState || item.patchCount > 0;
}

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
  const byId = new Map(items.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const kept: WorkspaceBarItem[] = [];
  for (const id of previousOrder) {
    const item = byId.get(id);
    if (item) {
      kept.push(item);
      seen.add(id);
    }
  }
  const added = items.filter((item) => !seen.has(item.id));
  return [...added, ...kept];
}

function shouldShowTray(items: WorkspaceBarItem[]): boolean {
  if (items.length >= 2) return true;
  const first = items[0];
  return Boolean(first && isModified(first));
}

export function WorkspaceBar({
  items,
  activeId,
  onSelect,
  onRemove,
  parentEntry,
  onGoBack,
  onRename,
  onDuplicate,
  onToggleStatus,
  onNew,
  forceTray = false,
}: WorkspaceBarProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lockWave = useOpticalWave("positive");
  const [tabOrder, setTabOrder] = useState<string[]>([]);
  const cancelledRef = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [closingIds, setClosingIds] = useState<ReadonlySet<string>>(new Set());
  const closeTimersRef = useRef<Map<string, number>>(new Map()); useEffect(() => () => { closeTimersRef.current.forEach((timer) => window.clearTimeout(timer)); closeTimersRef.current.clear(); }, []);

  const orderedItems = mergeStableTabOrder(tabOrder, items);
  useEffect(() => {
    const nextOrder = orderedItems.map((item) => item.id);
    if (nextOrder.length !== tabOrder.length || nextOrder.some((id, index) => id !== tabOrder[index])) setTabOrder(nextOrder);
  }, [orderedItems, tabOrder]);
  const showTray = orderedItems.length > 0 && (forceTray || shouldShowTray(orderedItems));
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

  const canRemove = orderedItems.length > 1;

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const targetIndex = resolveTabTargetIndex(index, event.key, orderedItems.length);
    if (targetIndex === null) return;
    const target = orderedItems[targetIndex];
    if (!target) return;
    event.preventDefault();
    onSelect(target.id);
    tabRefs.current[targetIndex]?.focus();
  }

  function beginRename(item: WorkspaceBarItem): void {
    if (!onRename) return;
    cancelledRef.current = false; setDraft(item.title); setEditingId(item.id);
  }

  function commitRename(): void {
    if (editingId === null) return;
    const title = draft.trim();
    const current = orderedItems.find((item) => item.id === editingId);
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
    <div className="forma-reveal mb-2.5 flex items-center justify-between gap-2 px-0.5">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {onNew ? (
          <button type="button" onClick={onNew} className={`forma-press ${FOCUS_OUT} inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--surface-alt)] px-2.5 text-[12px] font-medium text-[var(--fg)] transition-colors duration-[180ms] hover:bg-[var(--surface-hover)]`}>
            <Plus size={12} strokeWidth={2} aria-hidden="true" />
            + New
          </button>
        ) : null}
        {showBack && parentEntry && onGoBack ? (
          <button
            type="button"
            onClick={onGoBack}
            className={`forma-press forma-ghost ${FOCUS_OUT} inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full pe-3 ps-2 text-[12px] font-medium text-[var(--fg-muted)]`}
          >
            <ArrowLeft size={13} strokeWidth={1.9} aria-hidden="true" />
            <span className="max-w-[168px] truncate sm:max-w-[220px]">
              {parentEntry.title}
            </span>
          </button>
        ) : null}

        {showTray ? (
          <div ref={railRef} className="forma-scroll-x forma-fade-rail min-w-0 max-w-full shrink overflow-x-auto overscroll-contain rounded-[14px] bg-[var(--surface-alt)] p-1">
            <div className="flex w-max items-center">
              <span className="hidden h-7 shrink-0 items-center gap-1.5 px-2 text-[12px] font-medium tabular-nums text-[var(--fg-muted)] sm:inline-flex">
                <Layers size={12} strokeWidth={1.75} aria-hidden="true" />
                Saved · {orderedItems.length}
              </span>

              <span
                aria-hidden="true"
                className="mx-1 hidden h-3.5 w-px shrink-0 bg-[var(--line)] sm:block"
              />

              <div role="tablist" aria-label="Saved workspaces" className="flex items-center gap-1">
                {orderedItems.map((item, index) => {
                  const active = item.id === activeId;
                  const modified = isModified(item);
                  const editing = active && editingId === item.id;
                  const locked = item.status === "locked";

                  return (
                    <div
                      key={item.id} data-closing={closingIds.has(item.id) ? "true" : "false"}
                      className={`forma-tab-enter ${closingIds.has(item.id) ? "forma-tab-exit " : ""}flex shrink-0 items-center rounded-[10px] transition-colors duration-[180ms] ease-[var(--ease-out)] ${
                        active
                          ? "gap-2 bg-[var(--surface)] pe-1 text-[var(--fg)] shadow-[var(--shadow-thumb)]"
                          : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      {editing ? (
                        <input
                          autoFocus
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          onFocus={(event) => event.currentTarget.select()}
                          onBlur={() => {
                            if (cancelledRef.current) {
                              cancelledRef.current = false;
                              return;
                            }
                            commitRename();
                          }}
                          onKeyDown={handleRenameKeyDown}
                          aria-label="Workspace title"
                          maxLength={64}
                          className={`h-7 w-[132px] rounded-[10px] bg-transparent px-2 text-[12px] font-medium text-[var(--fg)] outline-none ${FOCUS_IN}`}
                        />
                      ) : (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={active}
                          tabIndex={active ? 0 : -1}
                          ref={(node) => {
                            tabRefs.current[index] = node;
                          }}
                          onClick={() => onSelect(item.id)}
                          onDoubleClick={() => beginRename(item)}
                          onKeyDown={(event) => handleTabKeyDown(event, index)}
                          title={item.title}
                          className={`forma-press ${FOCUS_IN} inline-flex h-7 min-w-0 items-center gap-1.5 rounded-[10px] ps-2.5 text-[12px] font-medium ${
                            canRemove ? "pe-1" : "pe-2.5"
                          }`}
                        >
                          {modified ? (
                            <>
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--signal)]"
                              />
                              <span className="sr-only">Modified</span>
                            </>
                          ) : null}
                          <span className={orderedItems.length <= 2 ? "max-w-[200px] truncate sm:max-w-[260px]" : "max-w-[120px] truncate sm:max-w-[144px]"}>
                            {item.title}
                          </span>
                          {item.verdict ? (
                            <span
                              className={`forma-verdict-chip hidden shrink-0 rounded-full px-1.5 py-0.5 text-[12px] font-medium leading-none tabular-nums sm:inline ${locked ? "bg-[var(--positive-soft)] text-[var(--positive)]" : "bg-[var(--surface-alt)] text-[var(--fg-muted)]"}`}
                              data-testid="workspace-verdict"
                            >
                              <span className="forma-mask-clip"><span key={item.verdict} className="forma-mask-roll">{item.verdict}</span></span>
                            </span>
                          ) : null}
                        </button>
                      )}

                      {active && onDuplicate ? (
                        <button type="button" onClick={() => onDuplicate(item.id)} aria-label="Duplicate workspace" title="Duplicate workspace" className={`${MINI_BTN} ${MINI_CALM}`}>
                          <CopyPlus size={11} strokeWidth={2} aria-hidden="true" />
                        </button>
                      ) : null}

                      {active && onToggleStatus ? (
                        <button type="button" onPointerDown={lockWave.onPointerDown} onClick={(event) => { lockWave.trigger(event, locked ? "signal" : "positive"); onToggleStatus(item.id); }} aria-label={locked ? "Unlock decision" : "Lock decision"} aria-pressed={locked} title={locked ? "Locked — click to mark exploring" : "Exploring — click to lock decision"} className={locked ? `${MINI_BTN} forma-wave-host bg-[var(--positive-soft)] text-[var(--positive)]` : `${MINI_BTN} ${MINI_CALM} forma-wave-host`}>
                          <span key={locked ? "locked" : "open"} className={locked ? "forma-lock-confirm inline-flex items-center justify-center" : "inline-flex items-center justify-center"}>{locked ? <Lock size={11} strokeWidth={2} aria-hidden="true" /> : <LockOpen size={11} strokeWidth={2} aria-hidden="true" />}</span>
                        </button>
                      ) : null}

                      {active && onRename && !editing ? (
                        <button type="button" onClick={() => beginRename(item)} aria-label="Rename workspace" title="Rename workspace" className={`${MINI_BTN} ${MINI_CALM}`}>
                          <Pencil size={11} strokeWidth={2} aria-hidden="true" />
                        </button>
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
          </div>
        ) : null}
      </div>

    </div>
  );
}

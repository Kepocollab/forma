import { ArrowLeft, Layers, X } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";

export interface WorkspaceBarItem {
  id: string;
  scenarioId: string;
  title: string;
  patchCount: number;
  hasCustomState: boolean;
  updatedAt: number;
}

export interface WorkspaceBarProps {
  items: WorkspaceBarItem[];
  activeId: string;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  parentEntry?: { scenarioId: string; title: string } | null;
  onGoBack?: () => void;
  patchCount: number;
}

const FOCUS_OUT =
  "focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-2";
const FOCUS_IN =
  "focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-[-2px]";

function isModified(item: WorkspaceBarItem): boolean {
  return item.hasCustomState || item.patchCount > 0;
}

export function resolveTabTargetIndex(
  currentIndex: number,
  key: string,
  count: number,
): number | null {
  if (count <= 0) return null;
  const base = currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
  if (key === "ArrowRight") return (base + 1) % count;
  if (key === "ArrowLeft") return (base - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function mergeStableTabOrder(
  previousOrder: string[],
  items: WorkspaceBarItem[],
): WorkspaceBarItem[] {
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
  patchCount,
}: WorkspaceBarProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabOrderRef = useRef<string[]>([]);
  const orderedItems = mergeStableTabOrder(tabOrderRef.current, items);
  tabOrderRef.current = orderedItems.map((item) => item.id);
  const showTray = shouldShowTray(orderedItems);
  const showBack = Boolean(parentEntry && onGoBack);
  const showPatched = patchCount > 0;

  if (!showTray && !showBack && !showPatched) return null;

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

  return (
    <div className="forma-reveal mb-3 flex flex-wrap items-center justify-between gap-2 px-0.5">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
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
          <div className="forma-scroll-x min-w-0 max-w-full shrink overflow-x-auto overscroll-contain rounded-[14px] bg-[var(--surface-alt)] p-1">
            <div className="flex w-max items-center">
              <span className="hidden h-7 shrink-0 items-center gap-1.5 px-2 text-[11px] font-medium tabular-nums text-[var(--fg-muted)] sm:inline-flex">
                <Layers size={12} strokeWidth={1.75} aria-hidden="true" />
                Saved · {orderedItems.length}
              </span>

              <span
                aria-hidden="true"
                className="mx-1 hidden h-3.5 w-px shrink-0 bg-[var(--line)] sm:block"
              />

              <div
                role="tablist"
                aria-label="Saved workspaces"
                className="flex items-center gap-1"
              >
                {orderedItems.map((item, index) => {
                  const active = item.id === activeId;
                  const modified = isModified(item);

                  return (
                    <div
                      key={item.id}
                      className={`flex shrink-0 items-center rounded-[10px] transition-colors duration-[180ms] ease-[var(--ease-out)] ${
                        active
                          ? "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]"
                          : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        ref={(node) => {
                          tabRefs.current[index] = node;
                        }}
                        onClick={() => onSelect(item.id)}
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
                        <span className="max-w-[116px] truncate sm:max-w-[138px]">
                          {item.title}
                        </span>
                        {item.patchCount > 0 ? (
                          <span className="forma-mono shrink-0 text-[10px] leading-none tabular-nums text-[var(--fg-muted)]">
                            +{item.patchCount}
                          </span>
                        ) : null}
                      </button>

                      {canRemove ? (
                        <button
                          type="button"
                          onClick={() => onRemove(item.id)}
                          aria-label={`Remove ${item.title}`}
                          className={`forma-press ${FOCUS_IN} me-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]`}
                        >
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

      {showPatched ? (
        <span className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--positive-soft)] px-2.5 text-[11px] font-medium tabular-nums text-[var(--positive)]">
          Patched live · {patchCount}
        </span>
      ) : null}
    </div>
  );
}

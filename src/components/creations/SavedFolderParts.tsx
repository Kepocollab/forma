import {
  useCallback, useEffect, useLayoutEffect, useRef,
  type JSX, type KeyboardEvent as ReactKeyboardEvent, type RefObject,
} from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useTravelLens } from "@/hooks/useTravelLens";
import { EASE, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import type { CreationKind } from "@/storage/savedCreations";

export type Bucket = "all" | "notebook" | "outil" | "dev" | "other";

const LABELS: Record<Bucket, [string, string]> = {
  all: ["Tout", "All"],
  notebook: ["Notes", "Notes"],
  outil: ["Outils", "Tools"],
  dev: ["Dev", "Dev"],
  other: ["Autres", "Other"],
};

const DIALOG_FOCUSABLE = 'button:not(:disabled),[href],input:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';

export function bucketOf(kind: CreationKind): Bucket {
  return kind === "notebook" || kind === "outil" || kind === "dev" ? kind : "other";
}

/** Manages focus restore, Escape close, and Tab focus trap for the drawer dialog. */
export function useDrawerFocusTrap(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      const previous = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open, panelRef]);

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
  }, [onClose, open, panelRef]);
}

/** Batched-reads-before-writes GPU FLIP (translate3d) on card filter/delete reflow. */
export function useCardFlip(
  gridRef: RefObject<HTMLDivElement | null>,
  visibleKey: string,
  open: boolean,
): void {
  const prevRectsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const prevKeyRef = useRef("");
  const wasOpenRef = useRef(false);
  const animsRef = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    if (!open) {
      for (const a of animsRef.current) a.cancel();
      animsRef.current = [];
      prevRectsRef.current.clear();
      prevKeyRef.current = "";
      wasOpenRef.current = false;
      return;
    }
    const container = gridRef.current;
    if (!container) {
      prevRectsRef.current.clear();
      prevKeyRef.current = visibleKey;
      wasOpenRef.current = true;
      return;
    }

    const cards = Array.from(container.querySelectorAll<HTMLElement>("[data-card-id]"));
    const scrollTop = container.scrollTop;
    const nextRects = new Map<string, { x: number; y: number }>();
    const moves: Array<{ el: HTMLElement; dx: number; dy: number }> = [];
    const prev = prevRectsRef.current;
    const shouldFlip = wasOpenRef.current && prev.size > 0 && prevKeyRef.current !== visibleKey && !prefersReduced();

    for (const el of cards) {
      const id = el.dataset.cardId;
      if (!id) continue;
      const x = el.offsetLeft;
      const y = el.offsetTop - scrollTop;
      nextRects.set(id, { x, y });
      if (shouldFlip && el.dataset.deleting !== "true") {
        const old = prev.get(id);
        if (old) {
          const dx = old.x - x;
          const dy = old.y - y;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) moves.push({ el, dx, dy });
        }
      }
    }

    prevRectsRef.current = nextRects;
    prevKeyRef.current = visibleKey;
    wasOpenRef.current = true;

    for (const a of animsRef.current) a.cancel();
    animsRef.current = [];
    if (!shouldFlip || moves.length === 0) return;

    const started: Animation[] = [];
    for (const { el, dx, dy } of moves) {
      if (typeof el.animate !== "function") continue;
      started.push(
        el.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" },
          ],
          { duration: 240, easing: EASE.morph },
        ),
      );
    }
    animsRef.current = started;
  }, [gridRef, open, visibleKey]);

  useEffect(() => () => {
    for (const a of animsRef.current) a.cancel();
    animsRef.current = [];
  }, []);
}

export interface SavedFolderTabsProps {
  open: boolean;
  showTabs: boolean;
  fr: boolean;
  tabs: readonly Bucket[];
  activeFilter: Bucket;
  onFilterChange?: (bucket: Bucket) => void;
}

export function SavedFolderTabs({
  open, showTabs, fr, tabs, activeFilter, onFilterChange,
}: SavedFolderTabsProps): JSX.Element {
  const roving = useRovingHighlight("[role='tab']");
  const lens = useTravelLens(activeFilter, `${open}:${showTabs}:${tabs.join(",")}`);
  const { clear: clearRoving } = roving;

  useEffect(() => {
    if (!showTabs) clearRoving();
  }, [showTabs, clearRoving]);

  const setTabsRef = useCallback((el: HTMLDivElement | null) => {
    roving.containerRef.current = el;
    lens.containerRef.current = el;
  }, [roving.containerRef, lens.containerRef]);

  const label = (bucket: Bucket) => (fr ? LABELS[bucket][0] : LABELS[bucket][1]);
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
      className="sf-tabs-wrap"
      data-open={showTabs ? "true" : "false"}
      aria-hidden={!showTabs || undefined}
      inert={!showTabs || undefined}
    >
      <div className="sf-tabs-inner">
        <div
          className="sf-tabs forma-lens-group"
          role="tablist"
          aria-label={fr ? "Filtrer les créations" : "Filter saved micro-apps"}
          data-has-lens={lens.lensStyle ? "true" : undefined}
          ref={setTabsRef}
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
        >
          <RovingPill style={roving.pillStyle} className="rounded-full" />
          {lens.lensStyle ? (
            <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} />
          ) : null}
          {tabs.map((bucket, idx) => (
            <button
              key={bucket}
              ref={lens.setItemRef(bucket)}
              type="button"
              role="tab"
              className="sf-tab"
              data-testid={`saved-filter-${bucket}`}
              aria-selected={activeFilter === bucket}
              tabIndex={activeFilter === bucket ? 0 : -1}
              onClick={() => onFilterChange?.(bucket)}
              onKeyDown={(e) => onTabKeyDown(e, idx)}
            >
              {label(bucket)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Compact session capture history rail rendered below LassoResultSurface when >= 2 captures exist. */
import { X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import type { LassoCaptureEntry } from "./lassoTypes";

export interface LassoHistoryRailProps {
  readonly entries: readonly LassoCaptureEntry[];
  readonly activeId: string | null;
  readonly lang: "fr" | "en";
  readonly onSelect: (id: string) => void;
  readonly onRemove: (id: string) => void;
}

const RAIL_EXIT_MS = 190;
const CHIP_EXIT_MS = 180;

function formatChipLabel(raw: string): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return "Capture";
  return clean.length > 24 ? `${clean.slice(0, 23)}…` : clean;
}

/** Discreet pill rail allowing quick switching or GPU-animated removal between session captures. */
export function LassoHistoryRail({
  entries,
  activeId,
  lang,
  onSelect,
  onRemove,
}: LassoHistoryRailProps) {
  const open = entries.length >= 2;
  const present = usePanelPresence(open, RAIL_EXIT_MS);
  const [shownEntries, setShownEntries] = useState<readonly LassoCaptureEntry[]>(entries);
  const [closingIds, setClosingIds] = useState<ReadonlySet<string>>(() => new Set());
  const timersRef = useRef<Map<string, number>>(new Map());
  const chipRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const flipAnimsRef = useRef<Set<Animation>>(new Set());
  const onRemoveRef = useRef(onRemove);
  onRemoveRef.current = onRemove;
  const roving = useRovingHighlight(".lasso-rail-chip:not([data-closing='true'])");
  const clearRovingRef = useRef(roving.clear);
  clearRovingRef.current = roving.clear;

  const snapshotRects = useCallback(() => {
    const next = new Map<string, DOMRect>();
    for (const [id, el] of chipRefs.current.entries()) {
      if (el.isConnected) next.set(id, el.getBoundingClientRect());
    }
    prevRectsRef.current = next;
  }, []);

  if (entries.length > 0 && entries !== shownEntries) setShownEntries(entries);
  useEffect(() => {
    if (!present && !open && shownEntries.length > 0) setShownEntries([]);
  }, [present, open, shownEntries.length]);

  useEffect(() => () => {
    for (const timer of timersRef.current.values()) window.clearTimeout(timer);
    timersRef.current.clear();
    for (const anim of flipAnimsRef.current) anim.cancel();
    flipAnimsRef.current.clear();
  }, []);

  const handleRemove = useCallback((id: string) => {
    if (timersRef.current.has(id)) return;
    clearRovingRef.current();
    if (prefersReduced()) {
      snapshotRects();
      onRemoveRef.current(id);
      return;
    }
    setClosingIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    const timer = window.setTimeout(() => {
      timersRef.current.delete(id);
      snapshotRects();
      setClosingIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      onRemoveRef.current(id);
    }, CHIP_EXIT_MS);
    timersRef.current.set(id, timer);
  }, [snapshotRects]);

  const renderedEntries = open ? entries : shownEntries;
  const idsKey = renderedEntries.map((entry) => entry.id).join("|");
  useLayoutEffect(() => {
    if (!present) { prevRectsRef.current.clear(); return; }
    const prevRects = prevRectsRef.current;
    const reduced = prefersReduced();
    const nextRects = new Map<string, DOMRect>();
    for (const [id, el] of chipRefs.current.entries()) {
      if (!el.isConnected) continue;
      const cur = el.getBoundingClientRect();
      nextRects.set(id, cur);
      const prev = prevRects.get(id);
      if (prev && !reduced && typeof el.animate === "function") {
        const dx = prev.left - cur.left;
        const dy = prev.top - cur.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          const anim = el.animate(
            [{ transform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
            { duration: 220, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
          );
          flipAnimsRef.current.add(anim);
          anim.onfinish = () => flipAnimsRef.current.delete(anim);
          anim.oncancel = () => flipAnimsRef.current.delete(anim);
        }
      }
    }
    prevRectsRef.current = nextRects;
  }, [idsKey, present]);

  if (!present || renderedEntries.length === 0) return null;

  const closing = !open;
  const fr = lang === "fr";

  return (
    <nav
      aria-label={fr ? "Captures" : "Captures"}
      data-testid="lasso-history-rail"
      data-closing={closing ? "true" : undefined}
      data-lasso-chrome="true"
      data-native-hit="true"
      inert={closing}
      className="lasso-rail"
    >
      <div
        ref={roving.containerRef}
        className="lasso-rail-host forma-roving-host"
        onPointerMove={roving.onPointerMove}
        onPointerLeave={roving.onPointerLeave}
        onFocusCapture={roving.onFocusCapture}
        onBlurCapture={roving.onBlurCapture}
      >
        <RovingPill style={roving.pillStyle} className="lasso-rail-pill" />
        <ul className="lasso-rail-list">
          {renderedEntries.map((entry) => {
            const active = entry.id === activeId;
            const isClosing = closingIds.has(entry.id);
            const label = formatChipLabel(entry.label);
            const removeLabel = fr ? `Retirer ${label}` : `Remove ${label}`;
            return (
              <li
                key={entry.id}
                ref={(el) => {
                  if (el) chipRefs.current.set(entry.id, el);
                  else chipRefs.current.delete(entry.id);
                }}
                data-testid={`lasso-rail-chip-${entry.id}`}
                data-active={active ? "true" : undefined}
                data-closing={isClosing ? "true" : undefined}
                inert={isClosing}
                className="lasso-rail-chip"
              >
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => onSelect(entry.id)}
                  className="lasso-rail-select forma-press inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-inherit"
                >
                  <span className="max-w-[140px] truncate">{label}</span>
                  {entry.regions.length === 2 ? (
                    <span className="tabular-nums opacity-70">×2</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  data-testid={`lasso-rail-remove-${entry.id}`}
                  aria-label={removeLabel}
                  title={removeLabel}
                  onClick={() => handleRemove(entry.id)}
                  className="lasso-rail-remove forma-press inline-flex cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-current opacity-65 hover:opacity-100"
                >
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

/* Compact session capture history rail rendered below LassoResultSurface when >= 2 captures exist. */
import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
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
  const onRemoveRef = useRef(onRemove);
  onRemoveRef.current = onRemove;

  if (entries.length > 0 && entries !== shownEntries) setShownEntries(entries);
  useEffect(() => {
    if (!present && !open && shownEntries.length > 0) setShownEntries([]);
  }, [present, open, shownEntries.length]);

  useEffect(() => () => {
    for (const timer of timersRef.current.values()) window.clearTimeout(timer);
    timersRef.current.clear();
  }, []);

  const handleRemove = useCallback((id: string) => {
    if (timersRef.current.has(id)) return;
    if (prefersReduced()) {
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
      setClosingIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      onRemoveRef.current(id);
    }, CHIP_EXIT_MS);
    timersRef.current.set(id, timer);
  }, []);

  const renderedEntries = open ? entries : shownEntries;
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
      <ul className="lasso-rail-list">
        {renderedEntries.map((entry) => {
          const active = entry.id === activeId;
          const isClosing = closingIds.has(entry.id);
          const label = formatChipLabel(entry.label);
          const removeLabel = fr ? `Retirer ${label}` : `Remove ${label}`;
          return (
            <li
              key={entry.id}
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
    </nav>
  );
}

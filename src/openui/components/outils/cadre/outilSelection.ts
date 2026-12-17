/* Sélection multi-éléments cohérente : clic simple, Cmd/Ctrl+clic, Shift+clic, Échap. */
import { useCallback, useEffect, useMemo, useState } from "react";

export interface SelectionModifiers {
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}

export interface SelectionState {
  readonly selectedIds: readonly string[];
  readonly anchorId: string | null;
}

export interface OutilSelectionResult {
  readonly selectedIds: readonly string[];
  readonly isSelected: (id: string) => boolean;
  readonly toggleSelect: (id: string, modifiers?: SelectionModifiers) => void;
  readonly clearSelection: () => void;
  readonly hasSelection: boolean;
}

/** Pure selection transition shared by the hook and unit tests. */
export function applyOutilSelection(
  prev: SelectionState,
  id: string,
  orderedIds: readonly string[],
  modifiers: SelectionModifiers = {},
): SelectionState {
  const valid = new Set(orderedIds);
  if (!valid.has(id)) return prev;

  const isToggle = Boolean(modifiers.metaKey || modifiers.ctrlKey);
  const isRange = Boolean(modifiers.shiftKey);

  if (isRange && prev.anchorId && valid.has(prev.anchorId)) {
    const startIdx = orderedIds.indexOf(prev.anchorId);
    const endIdx = orderedIds.indexOf(id);
    if (startIdx >= 0 && endIdx >= 0) {
      const lo = Math.min(startIdx, endIdx);
      const hi = Math.max(startIdx, endIdx);
      return {
        selectedIds: orderedIds.slice(lo, hi + 1),
        anchorId: prev.anchorId,
      };
    }
  }

  if (isToggle) {
    const exists = prev.selectedIds.includes(id);
    const nextIds = exists
      ? prev.selectedIds.filter((item) => item !== id)
      : [...prev.selectedIds, id];
    return {
      selectedIds: nextIds,
      anchorId: exists ? (nextIds[nextIds.length - 1] ?? null) : id,
    };
  }

  return { selectedIds: [id], anchorId: id };
}

/** Multi-selection hook for items inside an Outil widget (single, Cmd/Ctrl, Shift range, Escape). */
export function useOutilSelection(orderedIds: readonly string[]): OutilSelectionResult {
  const [state, setState] = useState<SelectionState>({ selectedIds: [], anchorId: null });

  const orderedKey = orderedIds.join("\u0001");
  const validSet = useMemo(() => new Set(orderedIds), [orderedKey]);

  const effectiveSelectedIds = useMemo(
    () => state.selectedIds.filter((id) => validSet.has(id)),
    [state.selectedIds, validSet],
  );

  const toggleSelect = useCallback(
    (id: string, modifiers: SelectionModifiers = {}) => {
      setState((prev) => applyOutilSelection(prev, id, orderedIds, modifiers));
    },
    [orderedKey],
  );

  const clearSelection = useCallback(() => {
    setState((prev) => (prev.selectedIds.length === 0 && prev.anchorId === null ? prev : { selectedIds: [], anchorId: null }));
  }, []);

  useEffect(() => {
    if (effectiveSelectedIds.length === 0 || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        clearSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [effectiveSelectedIds.length, clearSelection]);

  const selectedSet = useMemo(() => new Set(effectiveSelectedIds), [effectiveSelectedIds]);
  const isSelected = useCallback((id: string) => selectedSet.has(id), [selectedSet]);

  return {
    selectedIds: effectiveSelectedIds,
    isSelected,
    toggleSelect,
    clearSelection,
    hasSelection: effectiveSelectedIds.length > 0,
  };
}

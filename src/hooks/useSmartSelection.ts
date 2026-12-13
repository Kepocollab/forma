import { useCallback, useEffect, useState } from "react";

export interface SelectedElement {
  id: string;
  label: string;
}

const SELECTABLE_SELECTOR = [
  "[data-row-id]",
  "[data-candidate-id]",
  "[data-task-id]",
  "[data-testid^='spatial-item-']",
  "[data-testid^='spatial-card-']",
  "[data-testid='forma-projection-chart']",
  "[data-testid='forma-data-table']",
  "[data-source-ref]",
  "[role='checkbox']",
].join(",");

function resolveSelectable(target: EventTarget | null): { el: HTMLElement; item: SelectedElement } | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>(SELECTABLE_SELECTOR);
  if (!el) return null;
  const id =
    el.dataset.rowId ||
    el.dataset.candidateId ||
    el.dataset.taskId ||
    el.dataset.sourceRef ||
    el.getAttribute("data-testid") ||
    el.getAttribute("aria-label") ||
    "";
  if (!id) return null;
  const rawLabel =
    el.getAttribute("aria-label") ||
    el.querySelector("strong, h3, h4, span")?.textContent?.trim() ||
    el.textContent?.trim().slice(0, 36) ||
    id;
  const label = rawLabel.replace(/\s+/g, " ").trim().slice(0, 42);
  return { el, item: { id, label } };
}

/**
 * Lightweight opt-in element selection (`Shift+Alt+Click` or selection mode toggle)
 * that scopes CommandDock's Refine prompt to the chosen elements while leaving the rest intact.
 */
export function useSmartSelection(workspaceId: string) {
  const [selectMode, setSelectMode] = useState(false);
  const [items, setItems] = useState<SelectedElement[]>([]);

  useEffect(() => {
    setItems([]);
    setSelectMode(false);
  }, [workspaceId]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const ids = new Set(items.map((item) => item.id));
    document.querySelectorAll<HTMLElement>("[data-forma-selected='true']").forEach((node) => {
      const nid = node.dataset.formaSelId;
      if (!nid || !ids.has(nid)) {
        node.removeAttribute("data-forma-selected");
        node.removeAttribute("data-forma-sel-id");
      }
    });
  }, [items]);

  const handleSurfaceClickCapture = useCallback((event: React.MouseEvent<HTMLElement>): void => {
    if (!selectMode && !event.altKey) return;
    const hit = resolveSelectable(event.target);
    if (!hit) return;
    event.preventDefault();
    event.stopPropagation();
    setItems((prev) => {
      const exists = prev.some((entry) => entry.id === hit.item.id);
      if (exists) {
        hit.el.removeAttribute("data-forma-selected");
        hit.el.removeAttribute("data-forma-sel-id");
        return prev.filter((entry) => entry.id !== hit.item.id);
      }
      hit.el.setAttribute("data-forma-selected", "true");
      hit.el.setAttribute("data-forma-sel-id", hit.item.id);
      return [...prev, hit.item];
    });
  }, [selectMode]);

  const clear = useCallback(() => { setItems([]); setSelectMode(false); }, []);
  const toggleMode = useCallback(() => setSelectMode((prev) => !prev), []);

  const decoratePrompt = useCallback((prompt: string): string => {
    if (items.length === 0) return prompt;
    const scope = items.map((item) => item.label).join(", ");
    return `${prompt} (focus only on: ${scope}; keep other elements intact)`;
  }, [items]);

  return { selectMode, toggleMode, items, clear, handleSurfaceClickCapture, decoratePrompt };
}

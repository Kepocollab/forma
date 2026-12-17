import { Check, Lock, Plus } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ContextLang } from "@/context/types";
import type { WorkspaceStatus } from "@/engine/workspaceStore";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { SpaceKindIcon } from "./studio/spaceIcons";
import { TabRunIndicator, TabRunRetryButton, type TabRun } from "./TabRunIndicator";

export interface WorkspaceBarItem {
  id: string; scenarioId: string; title: string; patchCount: number;
  hasCustomState: boolean; updatedAt: number; verdict?: string; status?: WorkspaceStatus; run?: TabRun;
}

export interface WorkspaceBarProps {
  items: WorkspaceBarItem[]; activeId: string;
  onSelect: (id: string) => void;
  onRename?: (id: string, title: string) => void;
  onNew?: () => void;
  onRetry?: (id: string) => void;
  lang?: ContextLang;
}

export function resolveTabTargetIndex(currentIndex: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  const base = currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
  if (key === "ArrowRight" || key === "ArrowDown") return (base + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (base + count - 1) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function mergeStableTabOrder(previousOrder: string[], items: WorkspaceBarItem[]): WorkspaceBarItem[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const kept = previousOrder.map((id) => byId.get(id)).filter((item): item is WorkspaceBarItem => Boolean(item));
  const seen = new Set(kept.map((item) => item.id));
  return [...items.filter((item) => !seen.has(item.id)), ...kept];
}

/** The title opens this switcher. A background stream must never reorder choices under the pointer. */
export function WorkspaceBar({ items, activeId, onSelect, onRename, onNew, onRetry, lang = "en" }: WorkspaceBarProps) {
  const [order] = useState(() => items.map((w) => w.id));
  const spaces = mergeStableTabOrder(order, items);
  const current = items.find((w) => activeId === w.id);
  const [text, setText] = useState(current?.title ?? "");
  useEffect(() => { setText(current?.title ?? ""); }, [activeId, current?.title]);
  const fr = lang === "fr";
  const changed = text.trim() && text.trim() !== current?.title;
  const title = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const roving = useRovingHighlight('[role="tab"]');
  const stop = Math.max(0, spaces.findIndex((item) => item.id === activeId));
  function move(event: KeyboardEvent, index: number) {
    const next = resolveTabTargetIndex(index, event.key, spaces.length);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    tabRefs.current[next]?.focus();
  }
  return <div data-testid="space-switcher" className="fs-switcher">
    {onRename && current && <form className="fs-rename" onSubmit={(event) => {
      event.preventDefault();
      if (changed) onRename(activeId, text.trim());
      else title.current?.select();
    }}>
      <input ref={title} aria-label={fr ? "Nom de l’espace" : "Workspace title"} maxLength={70} value={text}
        className="min-h-11 pr-2 text-[14px] max-sm:text-[16px]"
        onFocus={(event) => event.target.select()} onChange={(event) => setText(event.target.value)} />
      {changed && <button type="submit" className="fs-icon" data-testid="space-rename"
        aria-label={fr ? "Enregistrer" : "Save"}>
        <Check size={16} aria-hidden="true" />
      </button>}
    </form>}
    <div role="tablist" aria-orientation="vertical" aria-label={fr ? "Mes espaces" : "Saved workspaces"}
      className="fs-scroll forma-roving-host" ref={roving.containerRef}
      onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
      <RovingPill style={roving.pillStyle} />
      {spaces.map((item, index) => {
        const active = item.id === activeId;
        return <div key={item.id} className="fs-option">
          <button type="button" className="fs-item text-[14px]" ref={(el) => { tabRefs.current[index] = el; }}
            onKeyDown={(event) => move(event, index)} onClick={() => onSelect(item.id)} role="tab"
            tabIndex={index === stop ? 0 : -1} aria-selected={active}>
            <SpaceKindIcon scenarioId={item.scenarioId} title={item.title} />
            <span className="fs-item-name">{item.title}</span>
            {item.run && <TabRunIndicator run={item.run} />}
            {item.verdict && <small data-testid="workspace-verdict" className="text-[12px] tabular-nums">{item.verdict}</small>}
            {item.status === "locked" && <><Lock size={13} aria-hidden="true" /><span className="sr-only">{fr ? "Verrouillé" : "Locked"}</span></>}
            {active && <Check size={15} aria-hidden="true" />}
          </button>
          {item.run && onRetry && <TabRunRetryButton run={item.run} onRetry={() => onRetry(item.id)} />}
        </div>;
      })}
    </div>
    {onNew && <button type="button" onClick={onNew} className="fs-item fs-divider text-[14px]" aria-label={fr ? "Nouvel espace" : "+ New"}>
      <Plus size={16} aria-hidden="true" /><span>{fr ? "Nouvel espace" : "New space"}</span>
    </button>}
  </div>;
}

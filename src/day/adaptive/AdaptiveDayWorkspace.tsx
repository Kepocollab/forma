import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { scheduleDay, type DayPlan } from "@/day/schedule";
import { compileEntityCommand } from "@/entities/aiCommands";
import { loadLocalEntityGraph, useEntityWorkspace } from "@/entities/store";
import type { EntityAction, LayoutCard } from "@/entities/types";
import { AdaptiveCalendar } from "./AdaptiveCalendar";
import { AdaptiveIndicator } from "./AdaptiveIndicator";
import { AdaptiveNotebook } from "./AdaptiveNotebook";
import { AdaptiveNotes } from "./AdaptiveNotes";
import { AdaptiveTasks } from "./AdaptiveTasks";
import { AtelierArchiveDock } from "./AtelierArchiveDock";

export interface AdaptiveDayWorkspaceProps {
  workspaceId: string;
  lang: "fr" | "en";
  readOnly?: boolean;
  seedDay?: DayPlan;
}

const NON_TEXT = new Set(["range", "checkbox", "radio", "button", "submit", "reset"]);
const FLIP_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SIZE_COLS: Record<LayoutCard["size"], number> = { XS: 3, S: 4, M: 6, L: 8, XL: 9, full: 12 };
const CORE_COLS: Record<"notebook" | "calendar" | "tasks", number> = { notebook: 5, calendar: 4, tasks: 3 };
const clampScale = (v: number) => Math.max(0.84, Math.min(1.18, v));
const isEditingText = (t: HTMLElement | null) => Boolean(
  t && (t instanceof HTMLInputElement ? !NON_TEXT.has(t.type.toLowerCase()) : t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable),
);

function secondaryCols(idx: number, total: number): number {
  if (total <= 1) return 12;
  if (total === 2 || total === 4) return 6;
  const rem = total % 3;
  return rem !== 0 && idx >= total - rem ? (rem === 1 ? 12 : 6) : 4;
}

function buildGridPlan(visibleCards: readonly LayoutCard[]) {
  const nb = visibleCards.find((c) => c.kind === "notebook");
  const cal = visibleCards.find((c) => c.kind === "calendar");
  const tsk = visibleCards.find((c) => c.kind === "tasks");
  const coreTriptych = Boolean(nb?.size === "M" && cal?.size === "L" && tsk?.size === "M");
  if (!coreTriptych) {
    return { coreTriptych, entries: visibleCards.map((card) => ({ card, cols: SIZE_COLS[card.size] })) };
  }
  const core = visibleCards.filter((c) => c.kind === "notebook" || c.kind === "calendar" || c.kind === "tasks");
  const secondary = visibleCards.filter((c) => c.kind !== "notebook" && c.kind !== "calendar" && c.kind !== "tasks");
  return {
    coreTriptych,
    entries: [
      ...core.map((card) => ({ card, cols: CORE_COLS[card.kind as "notebook" | "calendar" | "tasks"] })),
      ...secondary.map((card, i) => ({ card, cols: secondaryCols(i, secondary.length) })),
    ],
  };
}

function buildSeedActions(seed: DayPlan, lang: "fr" | "en", fallbackDate: string): EntityAction[] {
  const date = seed.date || fallbackDate;
  const actions: EntityAction[] = seed.date ? [{ type: "update_calendar_visuals", selectedDate: seed.date }] : [];
  seed.tasks.forEach((task, i) => actions.push({
    type: "add_task", id: `seed-task-${i + 1}`, title: task.label, estimatedMinutes: task.minutes ?? 30,
    status: task.completedOn?.includes(date) ? "done" : "pending", category: "work",
  }));
  const plan = scheduleDay(seed);
  if (plan.ready) {
    for (const s of plan.slots) actions.push({ type: "schedule_task", taskId: `seed-task-${s.task + 1}`, date, startMin: s.start, endMin: s.end });
  }
  for (const b of seed.busy) {
    if (b.start !== null && b.end !== null) {
      actions.push({ type: "add_time_block", title: b.label || (lang === "fr" ? "Indisponible" : "Busy"), date, startMin: b.start, endMin: Math.min(1440, b.end), category: "meeting" });
    }
  }
  return actions;
}

export function AdaptiveDayWorkspace({ workspaceId, lang, readOnly = false, seedDay }: AdaptiveDayWorkspaceProps) {
  const { graph, dispatch, dispatchBatch, undo, redo, canUndo, canRedo } = useEntityWorkspace(workspaceId);
  const [dropHighlighted, setDropHighlighted] = useState(false);
  const [pendingTear, setPendingTear] = useState<{ pageId: string; clientX: number; clientY: number } | null>(null);
  const notebookRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef(graph);
  graphRef.current = graph;
  const seedDayRef = useRef(seedDay);
  seedDayRef.current = seedDay;
  const seededWsRef = useRef<Set<string>>(new Set());
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevLayoutRef = useRef("");
  const prevWsRef = useRef(workspaceId);
  const animsRef = useRef<Map<string, Animation>>(new Map());

  const onNotify = useCallback((message: string, undoable = false) => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent("forma:notify", { detail: { message, undoable, onUndo: undoable ? undo : undefined } }));
  }, [undo]);

  const safeDispatch = useCallback((action: EntityAction) => (
    readOnly ? { graph: graphRef.current, conflicts: [], warnings: [], summary: "", applied: false } : dispatch(action)
  ), [dispatch, readOnly]);

  useEffect(() => {
    if (readOnly || seededWsRef.current.has(workspaceId)) return;
    seededWsRef.current.add(workspaceId);
    const seed = seedDayRef.current;
    if (!seed || (seed.tasks.length === 0 && seed.busy.length === 0)) return;
    if (graphRef.current.tasks.length > 0 || graphRef.current.timeBlocks.length > 0 || loadLocalEntityGraph(workspaceId).found) return;
    const actions = buildSeedActions(seed, lang, graphRef.current.visuals.calendar.selectedDate);
    if (actions.length > 0) dispatchBatch(actions);
  }, [dispatchBatch, lang, readOnly, workspaceId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onDayCommand = (event: Event) => {
      const custom = event as CustomEvent<{ prompt?: string; handled?: boolean }>;
      const prompt = custom.detail?.prompt?.trim();
      if (!prompt || readOnly) return;
      const compiled = compileEntityCommand(prompt, graphRef.current, lang);
      if (!compiled) return;
      custom.detail.handled = true;
      if (compiled.actions.length === 0) { onNotify(compiled.summary, false); return; }
      const res = dispatchBatch(compiled.actions);
      if (!res.applied) { onNotify(res.warnings[0] ?? compiled.summary, false); return; }
      const msg = res.conflicts.length > 0 ? `${compiled.summary} (${lang === "fr" ? "conflit détecté" : "conflict detected"})` : compiled.summary;
      onNotify(msg, true);
    };
    window.addEventListener("forma:day-command", onDayCommand);
    return () => window.removeEventListener("forma:day-command", onDayCommand);
  }, [dispatchBatch, lang, onNotify, readOnly]);

  useEffect(() => {
    if (typeof window === "undefined" || readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || (!event.metaKey && !event.ctrlKey)) return;
      if (isEditingText(event.target instanceof HTMLElement ? event.target : null) || document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey && canUndo) {
        event.preventDefault(); event.stopImmediatePropagation(); undo();
        onNotify(lang === "fr" ? "Modification annulée" : "Undid change", false);
      } else if (((key === "z" && event.shiftKey) || (key === "y" && !event.shiftKey)) && canRedo) {
        event.preventDefault(); event.stopImmediatePropagation(); redo();
        onNotify(lang === "fr" ? "Modification rétablie" : "Redid change", false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [canRedo, canUndo, lang, onNotify, readOnly, redo, undo]);

  const notesById = useMemo(() => new Map(graph.notes.map((n) => [n.id, n])), [graph.notes]);
  const visibleCards = useMemo(() => (
    [...graph.visuals.layout.cards]
      .filter((c) => c.visible && (c.kind !== "note" || Boolean(c.entityId && notesById.has(c.entityId))))
      .sort((a, b) => a.order - b.order)
  ), [graph.visuals.layout.cards, notesById]);
  const isTriptych = visibleCards.length === 3
    && visibleCards.some((c) => c.kind === "notebook" && c.size === "M")
    && visibleCards.some((c) => c.kind === "tasks" && c.size === "M")
    && visibleCards.some((c) => c.kind === "calendar" && c.size === "L");
  const gridPlan = useMemo(() => buildGridPlan(visibleCards), [visibleCards]);
  const layoutSignature = gridPlan.entries.map(({ card, cols }) => `${card.id}:${card.size}:${cols}:${card.order}:${card.visible}`).join("|");

  useLayoutEffect(() => {
    if (prevWsRef.current !== workspaceId) {
      prevWsRef.current = workspaceId; prevLayoutRef.current = ""; prevRectsRef.current = new Map();
    }
    const root = gridRef.current;
    if (!root) return;
    for (const anim of animsRef.current.values()) anim.cancel();
    animsRef.current.clear();

    const els = Array.from(root.querySelectorAll<HTMLElement>("[data-card-id]"));
    const nextRects = new Map<string, DOMRect>();
    for (const el of els) if (el.dataset.cardId) nextRects.set(el.dataset.cardId, el.getBoundingClientRect());

    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!reduced && prevLayoutRef.current && prevLayoutRef.current !== layoutSignature) {
      for (const el of els) {
        const id = el.dataset.cardId;
        const next = id ? nextRects.get(id) : undefined;
        if (!id || !next || typeof el.animate !== "function") continue;
        const prev = prevRectsRef.current.get(id);
        let anim: Animation | undefined;
        if (prev) {
          const dx = prev.left - next.left, dy = prev.top - next.top;
          const sx = clampScale(prev.width / Math.max(1, next.width)), sy = clampScale(prev.height / Math.max(1, next.height));
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(1 - sx) > 0.02 || Math.abs(1 - sy) > 0.02) {
            anim = el.animate([
              { transformOrigin: "top left", transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
              { transformOrigin: "top left", transform: "translate3d(0, 0, 0) scale(1, 1)" },
            ], { duration: 320, easing: FLIP_EASE });
          }
        } else {
          anim = el.animate([
            { opacity: 0, transform: "translate3d(0, 10px, 0) scale(0.97)" },
            { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
          ], { duration: 320, easing: FLIP_EASE });
        }
        if (anim) {
          animsRef.current.set(id, anim);
          anim.addEventListener("finish", () => { animsRef.current.delete(id); }, { once: true });
        }
      }
    }
    prevRectsRef.current = nextRects;
    prevLayoutRef.current = layoutSignature;
  });

  const handleBeginSheetTear = useCallback((pageId: string, clientX: number, clientY: number) => setPendingTear({ pageId, clientX, clientY }), []);
  const handleClearPendingTear = useCallback(() => setPendingTear(null), []);

  function renderCard(card: LayoutCard) {
    if (card.kind === "notebook") return <AdaptiveNotebook graph={graph} lang={lang} dispatch={safeDispatch} onNotify={onNotify} onBeginSheetTear={handleBeginSheetTear} dropHighlighted={dropHighlighted} notebookRef={notebookRef} />;
    if (card.kind === "calendar") return <AdaptiveCalendar graph={graph} lang={lang} dispatch={safeDispatch} onNotify={onNotify} />;
    if (card.kind === "tasks") return <AdaptiveTasks graph={graph} lang={lang} dispatch={safeDispatch} onNotify={onNotify} />;
    if (card.kind === "indicator") return <AdaptiveIndicator graph={graph} lang={lang} />;
    const note = card.entityId ? notesById.get(card.entityId) : undefined;
    return note ? <AdaptiveNotes note={note} graph={graph} lang={lang} dispatch={safeDispatch} onNotify={onNotify} /> : null;
  }

  return (
    <div className="ad-workspace" data-testid="adaptive-day-workspace" data-compact={graph.visuals.layout.compactMode || undefined}>
      <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
        <div ref={gridRef} className="ad-grid" data-triptych={isTriptych ? "true" : undefined} data-core-triptych={gridPlan.coreTriptych ? "true" : undefined}>
          {gridPlan.entries.map(({ card, cols }) => (
            <div key={card.id} className="ad-card" data-card-id={card.id} data-kind={card.kind} data-size={card.size} data-cols={cols}>{renderCard(card)}</div>
          ))}
        </div>
        <AtelierArchiveDock graph={graph} lang={lang} dispatch={safeDispatch} onNotify={onNotify} notebookRef={notebookRef} onNotebookDropHighlight={setDropHighlighted} pendingTear={pendingTear} onClearPendingTear={handleClearPendingTear} />
      </fieldset>
    </div>
  );
}

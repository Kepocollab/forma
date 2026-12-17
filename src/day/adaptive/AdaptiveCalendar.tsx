import "@/styles/adaptiveWorkspace.css";
import { AlertTriangle, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { Popup } from "@/components/studio/Popup";
import { clock, localToday } from "@/day/clock";
import { CATEGORY_COLORS } from "@/entities/defaults";
import { findTimeConflicts, linkedNotesForEvent } from "@/entities/dispatcher";
import type { DispatchResult, EntityAction, EntityGraph, TimeBlockEntity } from "@/entities/types";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useTravelLens } from "@/hooks/useTravelLens";
import { CheckGlyph } from "@/openui/components/interactive/CheckGlyph";
import { addDays, formatRange, monthLabel, parseIsoDay, toIso, weekdayIndex } from "@/plan/planDates";

export interface AdaptiveCalendarProps {
  graph: EntityGraph;
  lang: "fr" | "en";
  dispatch: (action: EntityAction) => DispatchResult;
  onNotify: (message: string, undoable?: boolean) => void;
}

type CalViewMode = "day" | "week" | "month";
interface DragEntity { kind: "task" | "note" | "time_block"; id: string }
const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19] as const;
const MIN_START = 480, MIN_SPAN = 720;
const CATS = ["work", "focus", "meeting", "personal"] as const;
const DURATIONS = [15, 30, 45, 60, 90] as const;
const WD = { fr: ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."], en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] };
const MO = { fr: ["Janv.", "Févr.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."], en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] };

function formatDiscreteDate(iso: string, lang: "fr" | "en"): string {
  const d = parseIsoDay(iso);
  if (!d) return iso;
  const wd = weekdayIndex(iso);
  return lang === "fr" ? `${WD.fr[wd] ?? ""} ${d.day} ${MO.fr[d.month - 1] ?? ""}` : `${WD.en[wd] ?? ""}, ${MO.en[d.month - 1] ?? ""} ${d.day}`;
}

function slotMetrics(startMin: number, endMin: number, minHeight = 5) {
  const s = Math.max(MIN_START, Math.min(1185, startMin)), e = Math.max(s + 15, Math.min(1200, endMin));
  return { top: `${((s - MIN_START) / MIN_SPAN) * 100}%`, height: `${Math.max(minHeight, ((e - s) / MIN_SPAN) * 100)}%` };
}

function layoutDayBlocks(blocks: TimeBlockEntity[]) {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const ends: number[] = [];
  const raw = sorted.map((block) => {
    let lane = ends.findIndex((end) => end <= block.startMin);
    if (lane < 0) { lane = ends.length; ends.push(block.endMin); } else ends[lane] = block.endMin;
    return { block, lane, conflict: findTimeConflicts(sorted, block, block.id).length > 0 };
  });
  return raw.map((item) => ({
    ...item,
    lanes: Math.max(1, ...raw.filter((o) => item.block.startMin < o.block.endMin && o.block.startMin < item.block.endMin).map((o) => o.lane + 1)),
  }));
}

function readDrag(event: DragEvent): DragEntity | null {
  try {
    const raw = event.dataTransfer.getData("application/x-forma-entity");
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<DragEntity>;
    return (p.kind === "task" || p.kind === "note" || p.kind === "time_block") && typeof p.id === "string" ? { kind: p.kind, id: p.id } : null;
  } catch { return null; }
}

const rovingProps = (r: ReturnType<typeof useRovingHighlight>) => ({
  ref: r.containerRef, role: "radiogroup" as const, className: "ad-pop-roving forma-roving-host",
  onPointerMove: r.onPointerMove, onPointerLeave: r.onPointerLeave, onFocusCapture: r.onFocusCapture, onBlurCapture: r.onBlurCapture,
});

export function AdaptiveCalendar({ graph, lang, dispatch, onNotify }: AdaptiveCalendarProps) {
  const fr = lang === "fr";
  const selectedDate = graph.visuals.calendar.selectedDate;
  const [monthMode, setMonthMode] = useState(false);
  const prevViewRef = useRef(graph.visuals.calendar.view);
  useEffect(() => {
    if (prevViewRef.current !== graph.visuals.calendar.view) { prevViewRef.current = graph.visuals.calendar.view; setMonthMode(false); }
  }, [graph.visuals.calendar.view]);

  const activeView: CalViewMode = monthMode ? "month" : graph.visuals.calendar.view;
  const lens = useTravelLens(activeView, lang);
  const catRoving = useRovingHighlight('[role="radio"]'), durRoving = useRovingHighlight('[role="radio"]');
  const { clear: clearCat } = catRoving, { clear: clearDur } = durRoving;
  const [slotDraft, setSlotDraft] = useState<{ date: string; startMin: number } | null>(null);
  const [draftTitle, setDraftTitle] = useState(""), [draftCat, setDraftCat] = useState<(typeof CATS)[number]>("work"), [draftDur, setDraftDur] = useState(30);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const slotAnchorRef = useRef<HTMLButtonElement | null>(null), zoomOriginRef = useRef<DOMRect | null>(null), stageRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => { if (!slotDraft) { clearCat(); clearDur(); } }, [slotDraft, clearCat, clearDur]);
  useLayoutEffect(() => {
    const origin = zoomOriginRef.current, stage = stageRef.current;
    if (activeView !== "day" || !origin || !stage) return;
    zoomOriginRef.current = null;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || typeof stage.animate !== "function") return;
    const t = stage.getBoundingClientRect();
    if (!t.width || !t.height) return;
    const dx = origin.left + origin.width / 2 - (t.left + t.width / 2), dy = origin.top + origin.height / 2 - (t.top + t.height / 2);
    const sx = Math.max(0.22, Math.min(0.92, origin.width / t.width)), sy = Math.max(0.16, Math.min(0.92, origin.height / t.height));
    stage.animate([{ opacity: 0.42, transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` }, { opacity: 1, transform: "translate3d(0, 0, 0) scale(1, 1)" }], { duration: 300, easing: "cubic-bezier(0.45, 0, 0.15, 1)" });
  }, [activeView, selectedDate]);

  const colors = graph.visuals.calendar.categoryColors;
  const blockColor = (b: TimeBlockEntity) => colors[b.category] ?? b.color ?? CATEGORY_COLORS[b.category] ?? "#3B82F6";
  const taskMap = useMemo(() => new Map(graph.tasks.map((t) => [t.id, t])), [graph.tasks]);
  const weekStart = addDays(selectedDate, -weekdayIndex(selectedDate));
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const monthCells = useMemo(() => {
    const d = parseIsoDay(selectedDate) ?? { year: 2026, month: 12, day: 14 };
    const first = toIso({ year: d.year, month: d.month, day: 1 }), offset = weekdayIndex(first);
    const total = new Date(Date.UTC(d.year, d.month, 0)).getUTCDate(), start = addDays(first, -offset);
    return Array.from({ length: Math.ceil((offset + total) / 7) * 7 }, (_, i) => {
      const iso = addDays(start, i), p = parseIsoDay(iso);
      return { iso, day: p?.day ?? 1, inMonth: p?.month === d.month };
    });
  }, [selectedDate]);

  const setView = (next: CalViewMode) => { if (next === "month") { setMonthMode(true); return; } setMonthMode(false); dispatch({ type: "update_calendar_visuals", view: next }); };
  const stepDate = (dir: -1 | 1) => dispatch({ type: "update_calendar_visuals", selectedDate: addDays(selectedDate, activeView === "day" ? dir : activeView === "week" ? dir * 7 : dir * 30) });
  const zoomToDay = (iso: string, el: HTMLElement) => { zoomOriginRef.current = el.getBoundingClientRect(); setMonthMode(false); dispatch({ type: "update_calendar_visuals", selectedDate: iso, view: "day" }); };
  const notifyRes = (res: DispatchResult, msg: string) => { if (res.conflicts.length > 0) onNotify(fr ? `Chevauchement : ${res.conflicts[0]}` : `Overlap: ${res.conflicts[0]}`); else if (res.applied) onNotify(msg, true); };

  const handleDrop = (event: DragEvent, date: string, startMin: number) => {
    event.preventDefault(); setDropKey(null);
    const payload = readDrag(event);
    if (!payload) return;
    if (payload.kind === "task") notifyRes(dispatch({ type: "schedule_task", taskId: payload.id, date, startMin }), fr ? `Planifiée à ${clock(startMin)}` : `Scheduled at ${clock(startMin)}`);
    else if (payload.kind === "note") {
      const note = graph.notes.find((n) => n.id === payload.id);
      if (!note) return;
      const res = dispatch({ type: "add_time_block", noteId: note.id, title: note.title, date, startMin, endMin: startMin + 30, category: "work" });
      const created = res.graph.timeBlocks[res.graph.timeBlocks.length - 1];
      if (created) dispatch({ type: "link_entity", sourceKind: "note", sourceId: note.id, targetKind: "event", targetId: created.id });
      notifyRes(res, fr ? `Note planifiée à ${clock(startMin)}` : `Note scheduled at ${clock(startMin)}`);
    } else if (payload.kind === "time_block") {
      const blk = graph.timeBlocks.find((b) => b.id === payload.id);
      if (blk) notifyRes(dispatch({ type: "update_time_block", blockId: blk.id, date, startMin, endMin: startMin + Math.max(15, blk.endMin - blk.startMin) }), fr ? `Déplacé à ${clock(startMin)}` : `Moved to ${clock(startMin)}`);
    }
  };

  const dropProps = (key: string, date: string, getMin: (e: DragEvent<HTMLElement>) => number) => ({
    "data-drop-target": dropKey === key,
    onDragOver: (e: DragEvent<HTMLElement>) => { if (e.dataTransfer.types.includes("application/x-forma-entity")) { e.preventDefault(); setDropKey(key); } },
    onDragLeave: () => setDropKey((p) => (p === key ? null : p)),
    onDrop: (e: DragEvent<HTMLElement>) => handleDrop(e, date, getMin(e)),
  });

  const openOrCreateNote = (block: TimeBlockEntity) => {
    const existing = linkedNotesForEvent(graph, block.id)[0] ?? (block.noteId ? graph.notes.find((n) => n.id === block.noteId) : undefined);
    if (existing) {
      if (existing.collapsed) dispatch({ type: "update_note", noteId: existing.id, collapsed: false });
      const card = graph.visuals.layout.cards.find((c) => c.kind === "note" && c.entityId === existing.id);
      if (card && !card.visible) dispatch({ type: "set_card_visibility", cardId: card.id, visible: true });
      else if (!card) dispatch({ type: "add_layout_card", card: { id: `card-note-${existing.id}`, kind: "note", entityId: existing.id, size: "S", visible: true } });
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-entity-note="${existing.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
      return;
    }
    dispatch({ type: "add_note", title: block.title, linkedEventId: block.id, ...(block.taskId ? { linkedTaskId: block.taskId } : {}), addLayoutCard: true, cardSize: "S" });
    onNotify(fr ? "Note liée créée" : "Linked note created", true);
  };

  const linkOrOpenTask = (block: TimeBlockEntity) => {
    if (block.taskId) { document.querySelector<HTMLElement>(`[data-entity-task="${block.taskId}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
    const notes = linkedNotesForEvent(graph, block.id);
    const created = dispatch({ type: "add_task", title: block.title, category: block.category, estimatedMinutes: Math.max(15, block.endMin - block.startMin) }).graph.tasks.at(-1);
    if (!created) return;
    dispatch({ type: "remove_time_block", blockId: block.id });
    dispatch({ type: "schedule_task", taskId: created.id, date: block.date, startMin: block.startMin, endMin: block.endMin, blockId: block.id });
    for (const n of notes) dispatch({ type: "link_entity", sourceKind: "note", sourceId: n.id, targetKind: "event", targetId: block.id });
    onNotify(fr ? "Converti en tâche liée" : "Converted to linked task", true);
  };

  const today = localToday(), dayBlocks = layoutDayBlocks(graph.timeBlocks.filter((b) => b.date === selectedDate));
  const headerDate = activeView === "day" ? formatDiscreteDate(selectedDate, lang) : activeView === "week" ? formatRange(weekStart, addDays(weekStart, 6), lang) : monthLabel(selectedDate, lang);
  const catLabels: Record<(typeof CATS)[number], string> = fr ? { work: "Travail", focus: "Focus", meeting: "Réunion", personal: "Perso" } : { work: "Work", focus: "Focus", meeting: "Meeting", personal: "Personal" };

  return (
    <section className="ad-panel cal-card" data-testid="adaptive-calendar" aria-label={fr ? "Agenda" : "Calendar"}>
      <header className="ad-head">
        <div className="ad-cal-nav">
          <button type="button" className="ad-icon-btn" aria-label={fr ? "Précédent" : "Previous"} onClick={() => stepDate(-1)}><ChevronLeft size={15} aria-hidden="true" /></button>
          <span className="ad-cal-date" data-testid="adaptive-calendar-date">{headerDate}</span>
          <button type="button" className="ad-icon-btn" aria-label={fr ? "Suivant" : "Next"} onClick={() => stepDate(1)}><ChevronRight size={15} aria-hidden="true" /></button>
          {selectedDate !== today && <button type="button" className="ad-cal-today" onClick={() => dispatch({ type: "update_calendar_visuals", selectedDate: today })}>{fr ? "Aujourd’hui" : "Today"}</button>}
        </div>
        <div ref={lens.containerRef} role="tablist" aria-label={fr ? "Vue agenda" : "Calendar view"} className="ad-cal-seg forma-lens-group">
          {lens.lensStyle && <span aria-hidden="true" className="forma-travel-lens" style={lens.lensStyle} />}
          {([["day", fr ? "Jour" : "Day"], ["week", fr ? "Sem" : "Week"], ["month", fr ? "Mois" : "Month"]] as const).map(([id, label]) => (
            <button key={id} ref={lens.setItemRef(id)} type="button" role="tab" aria-selected={activeView === id} className="ad-cal-tab" onClick={() => setView(id)}>{label}</button>
          ))}
        </div>
      </header>

      <div ref={stageRef} className="ad-cal-stage" data-view={activeView}>
        {activeView === "day" && (
          <div className="ad-cal-day">
            <div className="ad-cal-hours" aria-hidden="true">
              {HOURS.map((h) => <span key={h} className="ad-cal-hour-lbl tabular-nums">{String(h).padStart(2, "0")}:00</span>)}
              <span className="ad-cal-hour-lbl ad-cal-hour-end tabular-nums">20:00</span>
            </div>
            <div className="ad-cal-lane">
              <div className="ad-cal-slots">
                {HOURS.map((h) => <button key={h} type="button" className="ad-cal-slot" aria-label={fr ? `Planifier à ${h}:00` : `Schedule at ${h}:00`} onClick={(e) => { slotAnchorRef.current = e.currentTarget; setDraftTitle(""); setSlotDraft({ date: selectedDate, startMin: h * 60 }); }} {...dropProps(`${selectedDate}-${h}`, selectedDate, () => h * 60)} />)}
              </div>
              <div className="ad-cal-events">
                {dayBlocks.map(({ block, lane, lanes, conflict }) => {
                  const task = block.taskId ? taskMap.get(block.taskId) : undefined, done = task?.status === "done";
                  const compactBlock = Math.max(15, block.endMin - block.startMin) < 55;
                  const style = { ...slotMetrics(block.startMin, block.endMin, compactBlock ? 5.6 : 8.5), left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)`, "--ad-cat": blockColor(block) } as CSSProperties;
                  return (
                    <div key={block.id} className="ad-cal-block" style={style} draggable data-entity-block={block.id} data-done={done} data-compact={compactBlock ? "true" : undefined} title={`${clock(block.startMin)}–${clock(block.endMin)} · ${block.title}`}
                      onDragStart={(ev) => { ev.dataTransfer.setData("application/x-forma-entity", JSON.stringify({ kind: "time_block", id: block.id })); ev.dataTransfer.effectAllowed = "move"; }}>
                      <div className="ad-cal-block-top">
                        {task && <button type="button" role="checkbox" aria-checked={done} className="ad-cal-block-check" aria-label={fr ? `Terminer ${task.title}` : `Complete ${task.title}`} onClick={() => dispatch({ type: "toggle_task", taskId: task.id })}><CheckGlyph checked={done} shape="circle" /></button>}
                        {compactBlock && <span className="ad-cal-block-time tabular-nums">{clock(block.startMin)}</span>}
                        <span className="ad-cal-block-title ad-strike" data-done={done}>{block.title}</span>
                        {conflict && <span className="ad-cal-conflict"><AlertTriangle size={12} aria-hidden="true" />{fr ? "Conflit" : "Overlap"}</span>}
                        <div className="ad-cal-actions">
                          <button type="button" className="ad-cal-act" onClick={() => openOrCreateNote(block)}>{fr ? "→ Note" : "→ Note"}</button>
                          <button type="button" className="ad-cal-act" onClick={() => linkOrOpenTask(block)}>{fr ? "→ Tâche" : "→ Task"}</button>
                          <button type="button" className="ad-cal-act" aria-label={fr ? `Retirer ${block.title}` : `Remove ${block.title}`} onClick={() => { dispatch({ type: "remove_time_block", blockId: block.id }); onNotify(fr ? "Créneau retiré" : "Slot removed", true); }}><X size={12} aria-hidden="true" /></button>
                        </div>
                      </div>
                      {!compactBlock && <span className="ad-cal-block-meta tabular-nums">{clock(block.startMin)}–{clock(block.endMin)}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeView === "week" && (
          <div className="ad-cal-week">
            {weekDays.map((iso, idx) => (
              <div key={iso} className="ad-cal-wday-col">
                <button type="button" className="ad-cal-wday-btn" data-active={iso === selectedDate} onClick={(e) => zoomToDay(iso, e.currentTarget)}><span>{(fr ? WD.fr : WD.en)[idx]}</span><strong className="tabular-nums">{parseIsoDay(iso)?.day}</strong></button>
                <div className="ad-cal-wcol" {...dropProps(`w-${iso}`, iso, (e) => { const r = e.currentTarget.getBoundingClientRect(); return MIN_START + Math.floor(Math.max(0, Math.min(0.95, (e.clientY - r.top) / Math.max(1, r.height))) * 12) * 60; })}>
                  {graph.timeBlocks.filter((b) => b.date === iso).map((b) => (
                    <button key={b.id} type="button" className="ad-cal-wblk" data-done={Boolean(b.taskId && taskMap.get(b.taskId)?.status === "done")}
                      style={{ ...slotMetrics(b.startMin, b.endMin, 8), "--ad-cat": blockColor(b) } as CSSProperties} onClick={(e) => zoomToDay(iso, e.currentTarget)}>{b.title}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {activeView === "month" && (
          <div>
            <div className="ad-cal-month-head">{(fr ? WD.fr : WD.en).map((d) => <span key={d}>{d}</span>)}</div>
            <div className="ad-cal-month">
              {monthCells.map((c) => (
                <button key={c.iso} type="button" className="ad-cal-mcell" data-out={!c.inMonth} data-active={c.iso === selectedDate} onClick={(e) => zoomToDay(c.iso, e.currentTarget)} {...dropProps(`m-${c.iso}`, c.iso, () => 540)}>
                  <span className="tabular-nums">{c.day}</span>
                  <div className="ad-cal-mbars">{graph.timeBlocks.filter((b) => b.date === c.iso).slice(0, 3).map((b) => <span key={b.id} className="ad-cal-mbar" style={{ "--ad-cat": blockColor(b) } as CSSProperties} />)}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <Popup anchor={slotAnchorRef} open={Boolean(slotDraft)} close={() => setSlotDraft(null)} align="start" wide label={fr ? "Planifier un bloc" : "Schedule time block"}>
        {slotDraft && (
          <form className="ad-pop-form" onSubmit={(e) => {
            e.preventDefault();
            const res = dispatch({ type: "add_time_block", title: draftTitle.trim() || (fr ? "Bloc de travail" : "Work block"), date: slotDraft.date, startMin: slotDraft.startMin, endMin: slotDraft.startMin + draftDur, category: draftCat, color: colors[draftCat] ?? CATEGORY_COLORS[draftCat] });
            setSlotDraft(null);
            notifyRes(res, fr ? `Ajouté à ${clock(slotDraft.startMin)}` : `Added at ${clock(slotDraft.startMin)}`);
          }}>
            <input type="text" className="ad-pop-input" autoFocus value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} placeholder={fr ? `Bloc à ${clock(slotDraft.startMin)}…` : `Block at ${clock(slotDraft.startMin)}…`} aria-label={fr ? "Titre du créneau" : "Block title"} />
            <div><span className="ad-pop-lbl">{fr ? "Catégorie" : "Category"}</span>
              <div {...rovingProps(catRoving)}><RovingPill style={catRoving.pillStyle} />{CATS.map((c) => <button key={c} type="button" role="radio" aria-checked={draftCat === c} className="ad-pop-opt" onClick={() => setDraftCat(c)}><span className="ad-pop-swatch" style={{ background: colors[c] ?? CATEGORY_COLORS[c] }} aria-hidden="true" />{catLabels[c]}</button>)}</div>
            </div>
            <div><span className="ad-pop-lbl">{fr ? "Durée" : "Duration"}</span>
              <div {...rovingProps(durRoving)}><RovingPill style={durRoving.pillStyle} />{DURATIONS.map((m) => <button key={m} type="button" role="radio" aria-checked={draftDur === m} className="ad-pop-opt tabular-nums" onClick={() => setDraftDur(m)}>{m}m</button>)}</div>
            </div>
            <div className="ad-pop-foot">
              <button type="button" className="ad-btn-ghost" onClick={() => setSlotDraft(null)}>{fr ? "Annuler" : "Cancel"}</button>
              <button type="submit" className="ad-btn-primary">{fr ? "Planifier" : "Schedule"}</button>
            </div>
          </form>
        )}
      </Popup>
    </section>
  );
}

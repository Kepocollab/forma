/* Google Calendar — planning journalier 120 Hz : glisser 15 min, étirer, créneaux libres, live OAuth. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import "@/styles/outils-workspace.css";
import { GoogleCalendarIcon } from "@/components/studio/GoogleBrandIcons";
import { useFormaHost } from "@/openui/hostContext";
import { openExternalUrl } from "@/engine/externalUrl";
import { fetchGoogleCalendar, subscribeGoogleScope } from "@/engine/googleBridgeClient";
import { OutilFrame, clamp, emitOutilToast, loadLastToolState, prefersReduced, saveLastToolState } from "../cadre";
import { CAL_DAYS, CAL_END_MIN, CAL_START_MIN, buildInitialCalendarEvents, buildLiveCalDays, calFreeBandCopy, computeCalGaps, fmtCalFree, fmtHm, formatCalendarCopy, hasEventConflict, mapLiveCalEvents, normalizeCalendarState, parseWorkspaceJson, type CalDayMeta, type CalEvent, type CalendarPersistedState } from "./workspaceLogic";
const PX_PER_HR = 34, PX_PER_MIN = PX_PER_HR / 60, SLIDE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const START_H = Math.floor(CAL_START_MIN / 60), END_H = Math.ceil(CAL_END_MIN / 60);
const HOURS = Array.from({ length: END_H - START_H + 1 }, (_, i) => START_H + i);
const TIMELINE_H = ((CAL_END_MIN - CAL_START_MIN) / 60) * PX_PER_HR;
const FALLBACK_DAY: CalDayMeta = { iso: "2026-12-15", shortFr: "Mar", shortEn: "Tue", num: 15, labelFr: "Mardi 15 déc.", labelEn: "Tuesday, Dec 15", isToday: true, nowMin: 645 };
const topFor = (start: number): number => (start - CAL_START_MIN) * PX_PER_MIN + 1;
const heightFor = (dur: number): number => Math.max(20, dur * PX_PER_MIN - 2);
const readState = (raw: string | undefined): CalendarPersistedState | null => normalizeCalendarState(parseWorkspaceJson<CalendarPersistedState>(raw));
function placePill(el: HTMLDivElement | null, btn: HTMLButtonElement | null, show = true): void {
  if (!el || !btn) return;
  el.style.width = `${btn.offsetWidth}px`; el.style.transform = `translate3d(${btn.offsetLeft - 3}px, 0, 0)`;
  if (show) el.style.opacity = "1";
}
function trackVertical(e: ReactPointerEvent<HTMLElement>, handle: HTMLElement | null, onMove: (dy: number) => void, onEnd: () => void): void {
  const y0 = e.clientY, target = handle ?? e.currentTarget;
  try { target.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  const move = (me: PointerEvent) => onMove(me.clientY - y0);
  const up = () => {
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
    try { target.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    onEnd();
  };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
}
type PopState = { readonly mode: "event"; readonly id: string } | { readonly mode: "add"; readonly start: number; readonly maxDur: number };
type PopView = { readonly mode: "event"; readonly ev: CalEvent } | { readonly mode: "add"; readonly start: number; readonly maxDur: number };
const propsSchema = z.object({ day: z.string().default("2026-12-15"), state: reactive(z.string()), lang: z.enum(["fr", "en"]).optional() });

export const CalendarPlanner = defineComponent({
  name: "CalendarPlanner",
  description: "Interactive Google Calendar day planner with 5-day liquid tabs, free-time bands, 15-minute dragged/resized events, inline block-slot popover and persisted state. Pass day, $state and lang.",
  props: propsSchema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state), host = useFormaHost(), lang = props.lang ?? host?.lang ?? "en", fr = lang === "fr";
    const fieldRef = useRef(field); fieldRef.current = field;
    const [state, setState] = useState<CalendarPersistedState>(() => {
      const seeded = readState(field.value) ?? normalizeCalendarState(loadLastToolState<unknown>("calendar"));
      const wanted = CAL_DAYS.find((d) => d.iso === props.day);
      if (seeded) return wanted && props.day !== FALLBACK_DAY.iso ? { ...seeded, activeDay: wanted.iso } : seeded;
      return { activeDay: (wanted ?? CAL_DAYS.find((d) => d.isToday) ?? FALLBACK_DAY).iso, events: buildInitialCalendarEvents(lang) };
    });
    const stateRef = useRef(state); stateRef.current = state;
    const lastWrittenRef = useRef<string | null>(null);
    const [pop, setPop] = useState<PopState | null>(null);
    const [addTitle, setAddTitle] = useState("");
    const [liveOn, setLiveOn] = useState(false);
    const [liveDay, setLiveDay] = useState("");
    const [liveEvents, setLiveEvents] = useState<readonly CalEvent[]>([]);
    const [liveTick, setLiveTick] = useState(0);
    const liveOnRef = useRef(liveOn); liveOnRef.current = liveOn;
    const liveDays = useMemo(() => buildLiveCalDays(), [liveTick]);
    const days: readonly CalDayMeta[] = liveOn ? liveDays : CAL_DAYS;
    const daysRef = useRef(days); daysRef.current = days;
    const activeDayIso = liveOn ? (liveDays.some((d) => d.iso === liveDay) ? liveDay : (liveDays[0]?.iso ?? FALLBACK_DAY.iso)) : state.activeDay;
    const activeDayRef = useRef(activeDayIso); activeDayRef.current = activeDayIso;
    const popOpen = pop !== null;
    const viewportRef = useRef<HTMLDivElement | null>(null), daysRefEl = useRef<HTMLDivElement | null>(null), pillRef = useRef<HTMLDivElement | null>(null), hoverRef = useRef<HTMLDivElement | null>(null), slotsRef = useRef<HTMLDivElement | null>(null);
    const dayBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

    useEffect(() => subscribeGoogleScope("calendar", (on) => { setLiveOn(on); setLiveTick((n) => n + 1); }), []);
    useEffect(() => {
      if (!liveOn) { setLiveEvents([]); return; }
      let alive = true; const ac = new AbortController();
      void fetchGoogleCalendar(activeDayIso, ac.signal).then((res) => {
        if (alive && !ac.signal.aborted) setLiveEvents(res ? mapLiveCalEvents(res.events, activeDayIso, props.lang) : []);
      });
      return () => { alive = false; ac.abort(); };
    }, [liveOn, activeDayIso, props.lang, liveTick]);

    const commit = useCallback((next: CalendarPersistedState) => {
      stateRef.current = next; setState(next);
      const json = JSON.stringify(next);
      lastWrittenRef.current = json; fieldRef.current.setValue(json); saveLastToolState("calendar", next);
    }, []);
    const commitEvent = useCallback((id: string, patch: Partial<CalEvent>) => {
      if (liveOnRef.current) { setLiveEvents((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e))); return; }
      const cur = stateRef.current; commit({ ...cur, events: cur.events.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
    }, [commit]);
    const dayMeta = days.find((d) => d.iso === activeDayIso) ?? days[0] ?? FALLBACK_DAY, todayMeta = days.find((d) => d.isToday) ?? dayMeta;
    const dayEvents = useMemo(() => (liveOn ? liveEvents : state.events.filter((e) => e.day === dayMeta.iso)), [liveOn, liveEvents, state.events, dayMeta.iso]);
    const gaps = useMemo(() => computeCalGaps(dayEvents, dayMeta), [dayEvents, dayMeta]);
    const freeMin = gaps.reduce((sum, g) => sum + (g.end - g.start), 0), nEv = dayEvents.length;
    const dayLabel = fr ? dayMeta.labelFr : dayMeta.labelEn;
    const metaCopy = fr ? `${nEv} événement${nEv > 1 ? "s" : ""} · ${fmtCalFree(freeMin)} libre` : `${nEv} event${nEv === 1 ? "" : "s"} · ${fmtCalFree(freeMin)} free`;
    const collapsedLabel = fr ? `${nEv} événement${nEv > 1 ? "s" : ""}` : `${nEv} event${nEv === 1 ? "" : "s"}`;
    const slideDir = useCallback((dir: 1 | -1) => {
      const el = viewportRef.current;
      if (!el || prefersReduced() || typeof el.animate !== "function") return;
      el.animate([{ transform: `translate3d(${dir * 22}px, 0, 0)`, opacity: 0.25 }, { transform: "translate3d(0, 0, 0)", opacity: 1 }], { duration: 260, easing: SLIDE_EASE });
    }, []);
    const changeDay = useCallback((iso: string) => {
      const list = daysRef.current, curIso = activeDayRef.current;
      if (iso === curIso || !list.some((d) => d.iso === iso)) return;
      slideDir(list.findIndex((d) => d.iso === iso) >= list.findIndex((d) => d.iso === curIso) ? 1 : -1);
      setPop(null);
      if (liveOnRef.current) setLiveDay(iso); else commit({ ...stateRef.current, activeDay: iso });
    }, [commit, slideDir]);
    const syncPill = useCallback(() => placePill(pillRef.current, dayBtnRefs.current[activeDayRef.current] ?? null), []);
    const setDaysEl = useCallback((el: HTMLDivElement | null) => {
      daysRefEl.current = el; if (el && typeof requestAnimationFrame === "function") requestAnimationFrame(syncPill);
    }, [syncPill]);
    useLayoutEffect(() => {
      syncPill();
      if (typeof window === "undefined") return;
      const onResize = () => syncPill(); window.addEventListener("resize", onResize);
      let ro: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined" && daysRefEl.current) { ro = new ResizeObserver(onResize); ro.observe(daysRefEl.current); }
      const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame(syncPill) : 0;
      return () => { window.removeEventListener("resize", onResize); ro?.disconnect(); if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf); };
    }, [syncPill, dayMeta.iso, fr]);
    useEffect(() => {
      const raw = field.value; if (!raw || raw === lastWrittenRef.current) return;
      const incoming = readState(raw); if (!incoming) return;
      lastWrittenRef.current = raw; stateRef.current = incoming; setState(incoming);
    }, [field.value]);
    const prevDayRef = useRef(props.day);
    useEffect(() => { if (prevDayRef.current !== props.day) { prevDayRef.current = props.day; changeDay(props.day); } }, [props.day, changeDay]);
    useEffect(() => {
      if (!popOpen || typeof window === "undefined") return;
      const onDown = (e: PointerEvent) => { if (!(e.target as HTMLElement | null)?.closest(".ws-cal-card")) setPop(null); };
      const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPop(null); };
      window.addEventListener("pointerdown", onDown, true); window.addEventListener("keydown", onKey, true);
      return () => { window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("keydown", onKey, true); };
    }, [popOpen]);
    const nudgeEvent = (ev: CalEvent, dS: number, dD: number) => {
      if (dS) commitEvent(ev.id, { start: clamp(ev.start + dS, CAL_START_MIN, Math.max(CAL_END_MIN - ev.dur, ev.start)) });
      if (dD) commitEvent(ev.id, { dur: clamp(ev.dur + dD, 30, Math.max(CAL_END_MIN - ev.start, ev.dur)) });
    };
    const removeEvent = (ev: CalEvent) => {
      setPop(null);
      if (liveOnRef.current) setLiveEvents((prev) => prev.filter((e) => e.id !== ev.id));
      else commit({ ...stateRef.current, events: stateRef.current.events.filter((e) => e.id !== ev.id) });
      emitOutilToast(fr ? `« ${ev.title} » retiré` : `“${ev.title}” removed`);
    };
    const addEvent = (start: number, maxDur: number, title: string) => {
      const ev: CalEvent = { id: `c-${Date.now().toString(36)}`, day: dayMeta.iso, title, start, dur: Math.min(60, maxDur), ink: "forest", meta: fr ? "Créneau bloqué · Forma" : "Blocked slot · Forma", note: fr ? "Ajouté directement depuis le planning." : "Added directly from the planner.", visio: false };
      setPop(null); setAddTitle("");
      if (liveOnRef.current) setLiveEvents((prev) => [...prev, ev]);
      else commit({ ...stateRef.current, events: [...stateRef.current.events, ev] });
      emitOutilToast(fr ? `« ${title} » posé à ${fmtHm(start)}` : `“${title}” set at ${fmtHm(start)}`);
    };
    const startDrag = (e: ReactPointerEvent<HTMLDivElement>, ev: CalEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button, .ws-cal-ev-resize")) return;
      e.stopPropagation();
      const node = e.currentTarget, timeEl = node.querySelector<HTMLElement>(".ws-cal-ev-time"), start0 = ev.start, maxStart = Math.max(CAL_END_MIN - ev.dur, start0);
      let live = start0, moved = false;
      trackVertical(e, null, (dy) => {
        if (!moved && Math.abs(dy) > 4) { moved = true; node.style.transition = "none"; node.classList.add("is-drag"); if (slotsRef.current) slotsRef.current.style.opacity = "0.25"; setPop(null); }
        if (!moved) return;
        live = clamp(start0 + dy / PX_PER_MIN, CAL_START_MIN, maxStart);
        node.style.transform = `translate3d(0, ${topFor(live).toFixed(1)}px, 0)`;
        if (timeEl) timeEl.textContent = `${fmtHm(live)} – ${fmtHm(live + ev.dur)}`;
      }, () => {
        node.classList.remove("is-drag"); if (slotsRef.current) slotsRef.current.style.opacity = "";
        if (!moved) { setPop({ mode: "event", id: ev.id }); return; }
        const snapped = clamp(Math.round(live / 15) * 15, CAL_START_MIN, maxStart);
        node.style.transition = prefersReduced() ? "none" : `transform 220ms ${SLIDE_EASE}`;
        node.style.transform = `translate3d(0, ${topFor(snapped).toFixed(1)}px, 0)`;
        if (timeEl) timeEl.textContent = `${fmtHm(snapped)} – ${fmtHm(snapped + ev.dur)}`;
        emitOutilToast(fr ? `${ev.title} déplacé à ${fmtHm(snapped)}` : `${ev.title} moved to ${fmtHm(snapped)}`);
        commitEvent(ev.id, { start: snapped });
        window.setTimeout(() => { if (node.isConnected) node.style.transition = ""; }, 240);
      });
    };
    const startResize = (e: ReactPointerEvent<HTMLDivElement>, ev: CalEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const handle = e.currentTarget, node = handle.closest<HTMLElement>(".ws-cal-ev");
      if (!node) return;
      const timeEl = node.querySelector<HTMLElement>(".ws-cal-ev-time"), dur0 = ev.dur, maxDur = Math.max(CAL_END_MIN - ev.start, dur0);
      let live = dur0; setPop(null); node.style.transition = "none"; node.classList.add("is-drag");
      trackVertical(e, handle, (dy) => {
        live = clamp(dur0 + dy / PX_PER_MIN, 30, maxDur); node.style.height = `${heightFor(live).toFixed(1)}px`;
        if (timeEl) timeEl.textContent = `${fmtHm(ev.start)} – ${fmtHm(ev.start + live)}`;
      }, () => {
        node.classList.remove("is-drag");
        const snapped = clamp(Math.round(live / 15) * 15, 30, maxDur);
        node.style.transition = "";
        node.style.height = `${heightFor(snapped).toFixed(1)}px`;
        if (timeEl) timeEl.textContent = `${fmtHm(ev.start)} – ${fmtHm(ev.start + snapped)}`;
        commitEvent(ev.id, { dur: snapped });
      });
    };
    const popEvent = pop?.mode === "event" ? dayEvents.find((e) => e.id === pop.id) ?? null : null;
    const addPop = pop?.mode === "add" ? pop : null;
    const livePop: PopView | null = pop?.mode === "event" && popEvent ? { mode: "event", ev: popEvent } : addPop ? { mode: "add", start: addPop.start, maxDur: addPop.maxDur } : null;
    const [retainedPop, setRetainedPop] = useState<PopView | null>(null);
    const liveKey = livePop?.mode === "event" ? `e:${livePop.ev.id}:${livePop.ev.start}:${livePop.ev.dur}` : livePop ? `a:${livePop.start}:${livePop.maxDur}` : "";
    useEffect(() => {
      if (livePop) { setRetainedPop(livePop); return; }
      const timer = window.setTimeout(() => setRetainedPop(null), prefersReduced() ? 0 : 240);
      return () => window.clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [liveKey]);
    const shownPop = livePop ?? retainedPop;
    const shownEv = shownPop?.mode === "event" ? shownPop.ev : null;
    const shownAdd = shownPop?.mode === "add" ? shownPop : null;
    const openMeet = (ev: CalEvent, msg: string) => { if (ev.htmlLink) void openExternalUrl(ev.htmlLink); emitOutilToast(msg); };

    return (
      <OutilFrame toolId="calendar" title="Google Calendar" ink="amber" collapsedLabel={collapsedLabel} selectedText={formatCalendarCopy(dayLabel, dayEvents, fr ? "fr" : "en")}>
        <div className="obj ws-cal-card" data-testid="outil-calendar-planner" {...(bindSource ? bindSource() : {})}>
          <header className="ws-cal-head" data-sk="struct" data-sk-shape="bottom">
            <div className="ws-cal-head-top">
              <div className="ws-cal-brand">
                <span className="ws-cal-gicon"><GoogleCalendarIcon size={22} /></span>
                <div className="ws-cal-title-col"><div className="ws-cal-day-title">{dayLabel}</div><div className="ws-cal-day-meta num">{metaCopy}</div></div>
              </div>
              <button type="button" className="ws-cal-today-btn" hidden={dayMeta.isToday} data-no-drag="true" onClick={() => changeDay(todayMeta.iso)}>{fr ? "Aujourd’hui" : "Today"}</button>
            </div>
            <div ref={setDaysEl} className="ws-cal-days" role="tablist" data-no-drag="true" aria-label={fr ? "Jours de la semaine" : "Days of the week"} onPointerLeave={() => { if (hoverRef.current) hoverRef.current.style.opacity = "0"; }}>
              <div ref={hoverRef} className="ws-cal-day-hover" aria-hidden="true" /><div ref={pillRef} className="ws-cal-day-pill" aria-hidden="true" />
              {days.map((d) => (
                <button key={d.iso} ref={(el) => { dayBtnRefs.current[d.iso] = el; }} type="button" role="tab" aria-selected={d.iso === dayMeta.iso} data-active={d.iso === dayMeta.iso ? "true" : "false"} className="ws-cal-day-btn" onClick={() => changeDay(d.iso)}
                  onPointerEnter={(e) => { const h = hoverRef.current, b = e.currentTarget; if (!h) return; h.style.width = `${b.offsetWidth}px`; h.style.transform = `translate3d(${b.offsetLeft - 3}px, 0, 0)`; h.style.opacity = "1"; }}>
                  <span>{fr ? d.shortFr : d.shortEn}</span><b className="num">{d.num}</b>
                </button>
              ))}
            </div>
          </header>
          <div className="ws-cal-body">
            <div ref={viewportRef} className="ws-cal-viewport" style={{ height: TIMELINE_H }}>
              <div className="ws-cal-grid" aria-hidden="true">
                {HOURS.map((h) => (<div key={h} className="ws-cal-hour-row" style={{ top: (h - START_H) * PX_PER_HR }}><span className="ws-cal-hour-lbl num">{String(h).padStart(2, "0")}h</span><span className="ws-cal-hour-line" /></div>))}
              </div>
              <div ref={slotsRef} className="ws-cal-slots">
                {gaps.map((g) => {
                  const dur = g.end - g.start;
                  return (
                    <button key={`${g.start}-${g.end}`} type="button" className="ws-cal-free-band" data-no-drag="true" style={{ top: (g.start - CAL_START_MIN) * PX_PER_MIN + 3, height: Math.max(24, dur * PX_PER_MIN - 6) }} onClick={(e) => { e.stopPropagation(); setAddTitle(""); setPop({ mode: "add", start: g.start, maxDur: dur }); }}>
                      <span className="ws-cal-free-lbl num">{calFreeBandCopy(g.start, dur, fr)}</span><span className="ws-cal-free-cta">{fr ? "+ Bloquer" : "+ Block"}</span>
                    </button>
                  );
                })}
              </div>
              <div className="ws-cal-events">
                {dayEvents.map((ev) => {
                  const evH = heightFor(ev.dur), compact = ev.dur <= 45 || evH < 46;
                  return (
                    <div key={ev.id} data-ev-id={ev.id} data-no-drag="true" data-sk="struct" onPointerDown={(e) => startDrag(e, ev)} className={`ws-cal-ev${compact ? " is-compact" : ""}${hasEventConflict(ev, dayEvents) ? " is-conflict" : ""}`} style={{ "--ev-ink": `var(--ws-${ev.ink})`, transform: `translate3d(0, ${topFor(ev.start).toFixed(1)}px, 0)`, height: `${evH.toFixed(1)}px` } as CSSProperties}>
                      <div className="ws-cal-ev-top"><span className="ws-cal-ev-title">{ev.title}</span><span className="ws-cal-ev-time num">{fmtHm(ev.start)} – {fmtHm(ev.start + ev.dur)}</span></div>
                      <div className="ws-cal-ev-sub">
                        <span className="ws-cal-ev-meta">{ev.meta}</span>
                        {ev.visio ? <button type="button" className="ws-cal-meet-pill" data-no-drag="true" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); openMeet(ev, fr ? `Google Meet lancé · ${ev.title}` : `Google Meet launched · ${ev.title}`); }}>Meet ↗</button> : null}
                      </div>
                      <div className="ws-cal-ev-resize" data-no-drag="true" title={fr ? "Étirer la durée" : "Resize duration"} onPointerDown={(e) => startResize(e, ev)} />
                    </div>
                  );
                })}
              </div>
              {dayMeta.isToday && dayMeta.nowMin !== undefined ? <div className="ws-cal-now" aria-hidden="true" style={{ top: (clamp(dayMeta.nowMin, CAL_START_MIN, CAL_END_MIN) - CAL_START_MIN) * PX_PER_MIN }}><i /><b /></div> : null}
            </div>
          </div>
          <div className="ws-cal-pop" data-no-drag="true" data-open={popOpen ? "true" : "false"} aria-hidden={!popOpen} aria-live="polite">
            {shownEv ? (
              <>
                <div className="ws-cal-pop-head">
                  <div><div className="ws-cal-pop-title">{shownEv.title}</div><div className="ws-cal-pop-time num">{fmtHm(shownEv.start)} – {fmtHm(shownEv.start + shownEv.dur)} · {shownEv.meta}</div></div>
                  <button type="button" className="ws-cal-pop-close" aria-label={fr ? "Fermer" : "Close"} onClick={() => setPop(null)}>×</button>
                </div>
                <div className="ws-cal-pop-note">{shownEv.note}</div>
                <div className="ws-cal-pop-acts">
                  {shownEv.visio ? <button type="button" className="ws-mini-pill done" onClick={() => { setPop(null); openMeet(shownEv, fr ? `Visio ouverte · ${shownEv.title}` : `Meeting opened · ${shownEv.title}`); }}>Meet ↗</button> : null}
                  <button type="button" className="ws-mini-pill" title={fr ? "Décaler de 30 min" : "Shift 30 min later"} onClick={() => nudgeEvent(shownEv, 30, 0)}>+30 min</button>
                  <button type="button" className="ws-mini-pill" title={fr ? "Prolonger de 15 min" : "Extend by 15 min"} onClick={() => nudgeEvent(shownEv, 0, 15)}>+15 min</button>
                  <button type="button" className="ws-mini-pill" onClick={() => removeEvent(shownEv)}>{fr ? "Retirer" : "Remove"}</button>
                </div>
              </>
            ) : shownAdd ? (
              <>
                <div className="ws-cal-pop-head">
                  <div><div className="ws-cal-pop-title">{fr ? "Bloquer ce créneau" : "Block this slot"}</div><div className="ws-cal-pop-time num" style={{ color: "var(--ws-forest)" }}>{fmtHm(shownAdd.start)} – {fmtHm(shownAdd.start + Math.min(60, shownAdd.maxDur))}</div></div>
                  <button type="button" className="ws-cal-pop-close" aria-label={fr ? "Fermer" : "Close"} onClick={() => { setPop(null); setAddTitle(""); }}>×</button>
                </div>
                <form className="ws-cal-add-row" onSubmit={(e) => { e.preventDefault(); const title = addTitle.trim(); if (title) addEvent(shownAdd.start, shownAdd.maxDur, title); }}>
                  <input className="ws-cal-add-in" value={addTitle} onChange={(e) => setAddTitle(e.target.value)} maxLength={60} autoComplete="off" autoFocus={popOpen} aria-label={fr ? "Titre du rendez-vous" : "Event title"} placeholder={fr ? "Titre du rendez-vous… (Entrée)" : "Event title… (Enter)"} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setPop(null); setAddTitle(""); } }} />
                  <button type="submit" className="ws-mini-pill done ws-cal-add-btn">{fr ? "Ajouter" : "Add"}</button>
                </form>
              </>
            ) : null}
          </div>
        </div>
      </OutilFrame>
    );
  },
});

/* Google Calendar — planning journalier 120 Hz : glisser 15 min, étirer GPU scaleY, créneaux libres, live OAuth. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import "@/styles/outils-workspace.css";
import { GoogleCalendarIcon } from "@/components/studio/GoogleBrandIcons";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { openExternalUrl } from "@/engine/externalUrl";
import { fetchGoogleCalendar, subscribeGoogleScope } from "@/engine/googleBridgeClient";
import { OutilFrame, clamp, emitOutilToast, loadLastToolState, prefersReduced, saveLastToolState } from "../cadre";
import { CalendarPop, FALLBACK_DAY, HOURS, PX_PER_HR, PX_PER_MIN, SLIDE_EASE, START_H, TIMELINE_H, heightFor, placePill, topFor, trackVertical, type PopState, type PopView } from "./calendarSub";
import { CAL_DAYS, CAL_END_MIN, CAL_START_MIN, buildInitialCalendarEvents, buildLiveCalDays, calFreeBandCopy, computeCalGaps, fmtCalFree, fmtHm, formatCalendarCopy, hasEventConflict, mapLiveCalEvents, normalizeCalendarState, parseWorkspaceJson, type CalDayMeta, type CalEvent, type CalendarPersistedState } from "./workspaceLogic";

const readState = (raw: string | undefined): CalendarPersistedState | null => normalizeCalendarState(parseWorkspaceJson<CalendarPersistedState>(raw));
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
    const [closingIds, setClosingIds] = useState<readonly string[]>([]);
    const [liveOn, setLiveOn] = useState(false);
    const [liveDay, setLiveDay] = useState("");
    const [liveEvents, setLiveEvents] = useState<readonly CalEvent[]>([]);
    const [liveTick, setLiveTick] = useState(0);
    const liveOnRef = useRef(liveOn); liveOnRef.current = liveOn;
    const dragCleanupRef = useRef<(() => void) | null>(null);
    const removeTimersRef = useRef<number[]>([]);
    const liveDays = useMemo(() => buildLiveCalDays(), [liveTick]);
    const days: readonly CalDayMeta[] = liveOn ? liveDays : CAL_DAYS;
    const daysRef = useRef(days); daysRef.current = days;
    const activeDayIso = liveOn ? (liveDays.some((d) => d.iso === liveDay) ? liveDay : (liveDays[0]?.iso ?? FALLBACK_DAY.iso)) : state.activeDay;
    const activeDayRef = useRef(activeDayIso); activeDayRef.current = activeDayIso;
    const popOpen = pop !== null;
    const dayRoving = useRovingHighlight(".ws-cal-day-btn");
    const viewportRef = useRef<HTMLDivElement | null>(null), pillRef = useRef<HTMLDivElement | null>(null), slotsRef = useRef<HTMLDivElement | null>(null);
    const dayBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

    useEffect(() => () => {
      dragCleanupRef.current?.(); dragCleanupRef.current = null;
      removeTimersRef.current.forEach((id) => window.clearTimeout(id));
      removeTimersRef.current = [];
    }, []);
    useEffect(() => subscribeGoogleScope("calendar", (on) => { setLiveOn(on); setLiveTick((n) => n + 1); }), []);
    useEffect(() => {
      if (!liveOn) { setLiveEvents([]); return; }
      let alive = true; const ac = new AbortController();
      void fetchGoogleCalendar(activeDayIso, ac.signal)
        .then((res) => { if (alive && !ac.signal.aborted) setLiveEvents(res ? mapLiveCalEvents(res.events, activeDayIso, props.lang) : []); })
        .catch(() => { if (alive && !ac.signal.aborted) setLiveEvents([]); });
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
    useLayoutEffect(() => {
      syncPill();
      if (typeof window === "undefined") return;
      let roRaf = 0;
      const schedule = () => {
        if (typeof requestAnimationFrame !== "function") { syncPill(); return; }
        if (roRaf) return;
        roRaf = requestAnimationFrame(() => { roRaf = 0; syncPill(); });
      };
      window.addEventListener("resize", schedule);
      let ro: ResizeObserver | null = null;
      const hostEl = dayRoving.containerRef.current;
      if (typeof ResizeObserver !== "undefined" && hostEl) { ro = new ResizeObserver(schedule); ro.observe(hostEl); }
      const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame(syncPill) : 0;
      return () => {
        window.removeEventListener("resize", schedule); ro?.disconnect();
        if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
        if (roRaf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(roRaf);
      };
    }, [syncPill, dayMeta.iso, fr, dayRoving.containerRef]);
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
      const finalize = () => {
        setClosingIds((prev) => prev.filter((id) => id !== ev.id));
        if (liveOnRef.current) setLiveEvents((prev) => prev.filter((e) => e.id !== ev.id));
        else commit({ ...stateRef.current, events: stateRef.current.events.filter((e) => e.id !== ev.id) });
        emitOutilToast(fr ? `« ${ev.title} » retiré` : `“${ev.title}” removed`);
      };
      if (prefersReduced()) { finalize(); return; }
      setClosingIds((prev) => (prev.includes(ev.id) ? prev : [...prev, ev.id]));
      const timer = window.setTimeout(() => { removeTimersRef.current = removeTimersRef.current.filter((id) => id !== timer); finalize(); }, 170);
      removeTimersRef.current.push(timer);
    };
    const addEvent = (start: number, maxDur: number, title: string) => {
      const ev: CalEvent = { id: `c-${Date.now().toString(36)}`, day: dayMeta.iso, title, start, dur: Math.min(60, maxDur), ink: "forest", meta: fr ? "Créneau bloqué · TRAIT" : "Blocked slot · TRAIT", note: fr ? "Ajouté directement depuis le planning." : "Added directly from the planner.", visio: false };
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
      dragCleanupRef.current?.();
      dragCleanupRef.current = trackVertical(e, null, (dy) => {
        if (!moved && Math.abs(dy) > 4) { moved = true; node.style.transition = "none"; node.classList.add("is-drag"); if (slotsRef.current) slotsRef.current.style.opacity = "0.25"; setPop(null); }
        if (!moved) return;
        live = clamp(start0 + dy / PX_PER_MIN, CAL_START_MIN, maxStart);
        node.style.transform = `translate3d(0, ${topFor(live).toFixed(1)}px, 0)`;
        if (timeEl) timeEl.textContent = `${fmtHm(live)} – ${fmtHm(live + ev.dur)}`;
      }, () => {
        dragCleanupRef.current = null;
        node.classList.remove("is-drag"); if (slotsRef.current) slotsRef.current.style.opacity = "";
        if (!moved) { setPop({ mode: "event", id: ev.id }); return; }
        const snapped = clamp(Math.round(live / 15) * 15, CAL_START_MIN, maxStart);
        node.style.transition = prefersReduced() ? "none" : `transform 220ms ${SLIDE_EASE}`;
        node.style.transform = `translate3d(0, ${topFor(snapped).toFixed(1)}px, 0)`;
        if (timeEl) timeEl.textContent = `${fmtHm(snapped)} – ${fmtHm(snapped + ev.dur)}`;
        emitOutilToast(fr ? `${ev.title} déplacé à ${fmtHm(snapped)}` : `${ev.title} moved to ${fmtHm(snapped)}`);
        commitEvent(ev.id, { start: snapped });
        const t = window.setTimeout(() => { removeTimersRef.current = removeTimersRef.current.filter((id) => id !== t); if (node.isConnected) node.style.transition = ""; }, 240);
        removeTimersRef.current.push(t);
      });
    };
    const startResize = (e: ReactPointerEvent<HTMLDivElement>, ev: CalEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const handle = e.currentTarget, node = handle.closest<HTMLElement>(".ws-cal-ev");
      if (!node) return;
      const topRow = node.querySelector<HTMLElement>(".ws-cal-ev-top"), subRow = node.querySelector<HTMLElement>(".ws-cal-ev-sub");
      const timeEl = node.querySelector<HTMLElement>(".ws-cal-ev-time"), dur0 = ev.dur, h0 = Math.max(1, heightFor(dur0)), yTop = topFor(ev.start), maxDur = Math.max(CAL_END_MIN - ev.start, dur0);
      let live = dur0;
      setPop(null); node.style.transition = "none"; node.style.transformOrigin = "top center"; node.classList.add("is-drag");
      if (topRow) topRow.style.transformOrigin = "top center";
      if (subRow) subRow.style.transformOrigin = "top center";
      dragCleanupRef.current?.();
      dragCleanupRef.current = trackVertical(e, handle, (dy) => {
        live = clamp(dur0 + dy / PX_PER_MIN, 30, maxDur);
        const sy = heightFor(live) / h0, inv = (1 / Math.max(0.2, sy)).toFixed(4);
        node.style.transform = `translate3d(0, ${yTop.toFixed(1)}px, 0) scaleY(${sy.toFixed(4)})`;
        if (topRow) topRow.style.transform = `scaleY(${inv})`;
        if (subRow) subRow.style.transform = `scaleY(${inv})`;
        if (timeEl) timeEl.textContent = `${fmtHm(ev.start)} – ${fmtHm(ev.start + live)}`;
      }, () => {
        dragCleanupRef.current = null;
        node.classList.remove("is-drag"); node.style.transformOrigin = ""; node.style.transition = "";
        if (topRow) { topRow.style.transform = ""; topRow.style.transformOrigin = ""; }
        if (subRow) { subRow.style.transform = ""; subRow.style.transformOrigin = ""; }
        const snapped = clamp(Math.round(live / 15) * 15, 30, maxDur);
        node.style.transform = `translate3d(0, ${yTop.toFixed(1)}px, 0)`;
        if (timeEl) timeEl.textContent = `${fmtHm(ev.start)} – ${fmtHm(ev.start + snapped)}`;
        commitEvent(ev.id, { dur: snapped });
      });
    };

    const popEvent = pop?.mode === "event" ? dayEvents.find((e) => e.id === pop.id) ?? null : null;
    const livePop: PopView | null = pop?.mode === "event" && popEvent ? { mode: "event", ev: popEvent } : pop?.mode === "add" ? { mode: "add", start: pop.start, maxDur: pop.maxDur } : null;
    const popPresent = usePanelPresence(Boolean(livePop), 220);
    const lastPopRef = useRef<PopView | null>(null); if (livePop) lastPopRef.current = livePop;
    const shownPop = livePop ?? (popPresent ? lastPopRef.current : null);
    const todayPresent = usePanelPresence(!dayMeta.isToday, 170);
    const hasNow = Boolean(dayMeta.isToday && dayMeta.nowMin !== undefined);
    const nowPresent = usePanelPresence(hasNow, 170);
    const lastNowRef = useRef(dayMeta.nowMin ?? CAL_START_MIN); if (hasNow && dayMeta.nowMin !== undefined) lastNowRef.current = dayMeta.nowMin;
    const openMeet = (ev: CalEvent, msg: string) => { if (ev.htmlLink) void openExternalUrl(ev.htmlLink); emitOutilToast(msg); };

    return (
      <OutilFrame toolId="calendar" title="Google Calendar" ink="amber" collapsedLabel={collapsedLabel} selectedText={formatCalendarCopy(dayLabel, dayEvents, fr ? "fr" : "en")}>
        <div className="obj ws-cal-card" data-testid="outil-calendar-planner" {...(bindSource ? bindSource() : {})}>
          <header className="ws-cal-head" data-sk="struct" data-sk-shape="bottom">
            <div className="ws-cal-head-top">
              <div className="ws-cal-brand">
                <span className="ws-cal-gicon"><GoogleCalendarIcon size={22} /></span>
                <div className="ws-cal-title-col"><div className="ws-cal-day-title">{dayLabel}</div><div className="ws-cal-day-meta num"><LiquidValue text={metaCopy} /></div></div>
              </div>
              {todayPresent ? <button type="button" className="ws-cal-today-btn ws-presence-pop" data-closing={dayMeta.isToday ? "true" : undefined} data-no-drag="true" onClick={() => changeDay(todayMeta.iso)}>{fr ? "Aujourd’hui" : "Today"}</button> : null}
            </div>
            <div ref={dayRoving.containerRef} className="ws-cal-days forma-roving-host" role="tablist" data-no-drag="true" aria-label={fr ? "Jours de la semaine" : "Days of the week"}
              onPointerMove={dayRoving.onPointerMove} onPointerLeave={dayRoving.onPointerLeave} onFocusCapture={dayRoving.onFocusCapture} onBlurCapture={dayRoving.onBlurCapture}>
              <RovingPill style={dayRoving.pillStyle} /><div ref={pillRef} className="ws-cal-day-pill" aria-hidden="true" />
              {days.map((d) => (
                <button key={d.iso} ref={(el) => { dayBtnRefs.current[d.iso] = el; }} type="button" role="tab" aria-selected={d.iso === dayMeta.iso} data-active={d.iso === dayMeta.iso ? "true" : "false"} className="ws-cal-day-btn" onClick={() => changeDay(d.iso)}>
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
                  const evH = heightFor(ev.dur), compact = ev.dur <= 45 || evH < 46, isClosing = closingIds.includes(ev.id);
                  return (
                    <div key={ev.id} data-ev-id={ev.id} data-no-drag="true" data-sk="struct" data-closing={isClosing ? "true" : undefined} onPointerDown={(e) => startDrag(e, ev)} className={`ws-cal-ev${compact ? " is-compact" : ""}${hasEventConflict(ev, dayEvents) ? " is-conflict" : ""}`} style={{ "--ev-ink": `var(--ws-${ev.ink})`, transform: `translate3d(0, ${topFor(ev.start).toFixed(1)}px, 0)`, height: `${evH.toFixed(1)}px` } as CSSProperties}>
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
              {nowPresent ? <div className="ws-cal-now ws-presence-pop" data-closing={!hasNow ? "true" : undefined} aria-hidden="true" style={{ top: (clamp(hasNow && dayMeta.nowMin !== undefined ? dayMeta.nowMin : lastNowRef.current, CAL_START_MIN, CAL_END_MIN) - CAL_START_MIN) * PX_PER_MIN }}><i /><b /></div> : null}
            </div>
          </div>
          <CalendarPop popOpen={Boolean(livePop)} shownEv={shownPop?.mode === "event" ? shownPop.ev : null} shownAdd={shownPop?.mode === "add" ? shownPop : null} addTitle={addTitle} fr={fr} onAddTitle={setAddTitle} onClose={() => setPop(null)} onCloseAdd={() => { setPop(null); setAddTitle(""); }} onAddSubmit={addEvent} onOpenMeet={openMeet} onNudge={nudgeEvent} onRemove={removeEvent} />
        </div>
      </OutilFrame>
    );
  },
});

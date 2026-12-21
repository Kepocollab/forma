/* 01 · KitchenTimer — Cadran mécanique, multi-minuteurs (max 4), synchro RecipeCard. */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useFormaHost } from "@/openui/hostContext";
import { z } from "zod";
import "@/styles/outils-temps.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { saveLastToolState, useSharedTimers } from "../cadre/outilBudgetStore";
import { anim, clamp, EASE, emitOutilToast, mmss, pop } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import {
  TIMER_TICKS, formatTimerCopy, parseToolJson,
  timerRemainingSec, wedgePath, type TempsLang, type TimerEntry, type TimerPersistedState,
} from "./tempsLogic";
import { LiquidTime } from "./LiquidTime";
import {
  DIAL_KEY_DELTAS, buildKitchenTimerInitial, computeAddedTimerList, computeDialDragMin,
  formatTimerSeedKey, mergeSharedTimersIntoModel, paintTimerDom, parseTimerPaste,
  resolveTimerSeconds, sweepTimerSignature,
} from "./timerState";

const schema = z.object({
  title: z.string().default("Pâtes"),
  minutes: z.number().default(11),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
  seconds: z.number().optional(),
});

const DIAL_LABEL_RADIUS = 54;
const ICON_PLAY = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" /></svg>;
const ICON_PAUSE = <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="3" width="2.8" height="10" rx="1" /><rect x="9.2" y="3" width="2.8" height="10" rx="1" /></svg>;
const ICON_AGAIN = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12.5 8A4.5 4.5 0 1 1 8 3.5h2.2M8.6 1.6l1.9 1.9-1.9 1.9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const TICKS_M = [0, 15, 30, 45] as const;

export const KitchenTimer = defineComponent({
  name: "KitchenTimer",
  description: 'Interactive multi-timer kitchen dial (up to 4 simultaneous timers, shared with RecipeCard). Pass title, minutes (fractional ok, e.g. 1.5 for 01:30), $state bound to "", lang ("fr" | "en"), and optional exact seconds.',
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const labelMaskId = `tm-m-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const host = useFormaHost();
    const sharedTimers = useSharedTimers();
    const lang: TempsLang = props.lang ?? host?.lang ?? "fr", fr = lang === "fr";
    const [model, setModel] = useState<TimerPersistedState>(() =>
      buildKitchenTimerInitial(typeof field.value === "string" ? field.value : undefined, props.title, props.minutes, lang, sharedTimers, true, props.seconds),
    );
    const seedKey = formatTimerSeedKey(props.title.trim() || (fr ? "Pâtes" : "Pasta"), resolveTimerSeconds(props.minutes, props.seconds), lang);
    const lastSeedRef = useRef(seedKey), lastSavedRef = useRef(""), origLabelRef = useRef("");
    const modelRef = useRef(model); modelRef.current = model;
    const dialRef = useRef<HTMLDivElement | null>(null), handRef = useRef<SVGGElement | null>(null);
    const wedgeRef = useRef<SVGPathElement | null>(null), knobRef = useRef<HTMLButtonElement | null>(null);
    const listLeftRefs = useRef(new Map<string, HTMLSpanElement | null>());
    const dragRef = useRef<{ pointerId: number; cx: number; cy: number; prev: number } | null>(null);
    const sweepingRef = useRef(false), sweepCancelRef = useRef<(() => void) | null>(null);
    const active0 = model.timers.find((t) => t.id === model.activeId) ?? model.timers[0]!;
    const [displayText, setDisplayText] = useState<string>(() => (active0.done ? (fr ? "Prêt" : "Done") : mmss(timerRemainingSec(active0))));
    const displayTextRef = useRef(displayText); displayTextRef.current = displayText;

    const commit = useCallback((next: TimerPersistedState) => {
      modelRef.current = next; setModel(next);
      const serialized = JSON.stringify(next);
      lastSavedRef.current = serialized; field.setValue(serialized); saveLastToolState("minuteur", next);
    }, [field]);

    useEffect(() => {
      if (typeof field.value === "string" && field.value.trim().startsWith("{")) {
        lastSeedRef.current = seedKey;
        if (field.value === lastSavedRef.current) return;
        const parsed = parseToolJson<TimerPersistedState>(field.value);
        if (parsed && Array.isArray(parsed.timers) && parsed.timers.length > 0) {
          lastSavedRef.current = field.value;
          setModel(mergeSharedTimersIntoModel(parsed, sharedTimers, true) ?? parsed);
        }
        return;
      }
      if (seedKey !== lastSeedRef.current) {
        lastSeedRef.current = seedKey;
        setModel(buildKitchenTimerInitial(undefined, props.title, props.minutes, lang, sharedTimers, false, props.seconds));
      }
    }, [field.value, seedKey, props.title, props.minutes, props.seconds, lang, sharedTimers]);

    useEffect(() => {
      const merged = mergeSharedTimersIntoModel(modelRef.current, sharedTimers, true);
      if (merged) commit(merged);
    }, [sharedTimers, commit]);

    const active = model.timers.find((t) => t.id === model.activeId) ?? model.timers[0]!;
    const selection = useOutilSelection(useMemo(() => [active.id], [active.id]));

    const paintDomNow = useCallback((nowMs: number) => {
      const freezeDial = sweepingRef.current || dragRef.current !== null;
      paintTimerDom(modelRef.current, { dial: dialRef.current, hand: freezeDial ? null : handRef.current, wedge: freezeDial ? null : wedgeRef.current, time: null, listLeft: listLeftRefs.current }, fr, nowMs);
      const act = modelRef.current.timers.find((t) => t.id === modelRef.current.activeId) ?? modelRef.current.timers[0];
      if (!act) return;
      const nextText = act.done ? (fr ? "Prêt" : "Done") : mmss(timerRemainingSec(act, nowMs));
      if (nextText !== displayTextRef.current) { displayTextRef.current = nextText; setDisplayText(nextText); }
    }, [fr]);

    useLayoutEffect(() => { paintDomNow(Date.now()); }, [model, paintDomNow]);

    const hasRunning = model.timers.some((t) => !t.done && t.startedAt !== null);
    useEffect(() => {
      if (!hasRunning || typeof requestAnimationFrame !== "function") return;
      let raf = 0;
      const loop = () => {
        const nowMs = Date.now();
        const cur = modelRef.current;
        const finished: TimerEntry[] = [];
        const updated = cur.timers.map((t) => {
          if (!t.done && t.startedAt !== null && timerRemainingSec(t, nowMs) <= 0) {
            const doneTimer: TimerEntry = { ...t, left: 0, startedAt: null, done: true };
            finished.push(doneTimer);
            return doneTimer;
          }
          return t;
        });
        if (finished.length > 0) {
          commit({ ...cur, timers: updated });
          finished.forEach((t) => {
            if (t.id === cur.activeId) anim(dialRef.current, [0, -4, 4, -3, 3, -1, 0].map((d) => ({ transform: `rotate(${d}deg)` })), { duration: 480, easing: EASE.tactile });
            emitOutilToast(`${t.label} : ${fr ? "c’est prêt." : "ready."}`);
          });
          return;
        }
        paintDomNow(nowMs);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(raf);
    }, [hasRunning, commit, paintDomNow, fr]);

    const setActiveSeconds = useCallback((sec: number) => {
      const s = clamp(Math.round(sec), 1, 3600);
      const nowMs = Date.now();
      const cur = modelRef.current;
      commit({ ...cur, timers: cur.timers.map((t) => (t.id === cur.activeId ? { ...t, done: false, left: s, total: t.startedAt !== null ? t.total : s, startedAt: t.startedAt !== null ? nowMs : null } : t)) });
    }, [commit]);
    const setActiveMinutes = useCallback((min: number) => setActiveSeconds(clamp(Math.round(min), 1, 60) * 60), [setActiveSeconds]);

    const cancelSweep = useCallback(() => { sweepCancelRef.current?.(); sweepCancelRef.current = null; sweepingRef.current = false; }, []);
    useEffect(() => cancelSweep, [cancelSweep]);
    const startSweep = useCallback((fromSec: number, toSec: number) => {
      cancelSweep();
      if (Math.abs(fromSec - toSec) < 0.5) return;
      sweepCancelRef.current = sweepTimerSignature(toSec, handRef.current, wedgeRef.current, () => { sweepingRef.current = true; }, () => { sweepingRef.current = false; sweepCancelRef.current = null; paintDomNow(Date.now()); }, fromSec);
    }, [cancelSweep, paintDomNow]);

    const toggleActive = useCallback(() => {
      const nowMs = Date.now();
      const cur = modelRef.current;
      const act = cur.timers.find((t) => t.id === cur.activeId) ?? cur.timers[0];
      const wasDone = Boolean(act?.done);
      commit({
        ...cur,
        timers: cur.timers.map((t) => {
          if (t.id !== cur.activeId) return t;
          if (t.done) return { ...t, done: false, left: t.total, startedAt: null };
          if (t.startedAt !== null) return { ...t, left: timerRemainingSec(t, nowMs), startedAt: null };
          return { ...t, left: t.left <= 0 ? t.total : t.left, startedAt: nowMs };
        }),
      });
      if (wasDone && act) startSweep(0, act.total);
      pop(knobRef.current, 0.9);
    }, [commit, startSweep]);

    const addTimer = useCallback((label: string, min: number, run = true, seconds?: number) => {
      const cur = modelRef.current;
      const { entry, timers } = computeAddedTimerList(cur, label, min, run, fr, seconds);
      commit({ ...cur, timers, activeId: entry.id });
    }, [commit, fr]);

    const onSignature = useCallback(() => {
      const act = modelRef.current.timers.find((t) => t.id === modelRef.current.activeId) ?? modelRef.current.timers[0]!;
      startSweep(0, timerRemainingSec(act));
    }, [startSweep]);

    const applyDrag = (cx: number, cy: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      const deg = ((((Math.atan2(cx - drag.cx, drag.cy - cy) * 180) / Math.PI) % 360) + 360) % 360;
      const m = computeDialDragMin(drag.cx, drag.cy, cx, cy);
      const exactSec = clamp((deg / 360) * 3600, 60, 3600);
      if (handRef.current) handRef.current.style.transform = `rotate(${(exactSec * 0.1).toFixed(2)}deg)`;
      if (wedgeRef.current) wedgeRef.current.setAttribute("d", wedgePath(exactSec));
      if (m !== drag.prev) { drag.prev = m; setActiveMinutes(m); }
    };
    const endDrag = useCallback((pointerId?: number) => {
      const drag = dragRef.current;
      if (!drag || (pointerId !== undefined && drag.pointerId !== pointerId)) return;
      dragRef.current = null;
      const el = dialRef.current;
      if (el?.hasPointerCapture?.(drag.pointerId)) {
        try { el.releasePointerCapture(drag.pointerId); } catch { /* capture lost */ }
      }
      paintDomNow(Date.now());
    }, [paintDomNow]);

    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinEnd = () => endDrag();
      window.addEventListener("pointerup", onWinEnd); window.addEventListener("blur", onWinEnd);
      return () => { window.removeEventListener("pointerup", onWinEnd); window.removeEventListener("blur", onWinEnd); };
    }, [endDrag]);

    const initialRem = timerRemainingSec(active);
    const initialDialRef = useRef({ deg: (initialRem * 0.1).toFixed(2), wedge: wedgePath(initialRem) });
    return (
      <OutilFrame
        toolId="minuteur" title={fr ? "Minuteur" : "Kitchen timer"} ink="amber"
        collapsedLabel={`${active.label} · ${active.done ? (fr ? "Prêt" : "Done") : mmss(initialRem)}`}
        selectedText={formatTimerCopy(model.timers, selection.selectedIds, lang)}
        canPaste={(txt) => parseTimerPaste(txt) !== null}
        onPasteText={(txt) => {
          const p = parseTimerPaste(txt);
          if (!p) return;
          if (p.label) addTimer(p.label, p.minutes, true, p.seconds);
          else if (p.seconds !== undefined) setActiveSeconds(p.seconds);
          else setActiveMinutes(p.minutes);
        }}
        onSignature={onSignature}
      >
        <div {...(bindSource ? bindSource() : {})} className={`obj paper tm${active.done ? " is-done" : ""}`} data-testid="outil-minuteur"
          onContextMenu={(e) => { if (!(e.target as HTMLElement).closest(".tm-item") && !selection.hasSelection) selection.toggleSelect(active.id); }}>
          <div ref={dialRef} className="tm-dial" role="slider" tabIndex={0}
            aria-label={fr ? "Durée du minuteur" : "Timer duration"} aria-valuemin={1} aria-valuemax={60} aria-valuenow={Math.max(1, Math.ceil(initialRem / 60))}
            onPointerDown={(e) => {
              if (e.button !== 0 || (e.target as HTMLElement).closest(".tm-knob") || !dialRef.current) return;
              cancelSweep();
              const r = dialRef.current.getBoundingClientRect();
              dragRef.current = { pointerId: e.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2, prev: Math.max(1, Math.ceil(timerRemainingSec(active) / 60)) };
              try { dialRef.current.setPointerCapture?.(e.pointerId); } catch { /* noop */ }
              applyDrag(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => { if (dragRef.current?.pointerId === e.pointerId) applyDrag(e.clientX, e.clientY); }}
            onPointerUp={(e) => endDrag(e.pointerId)}
            onPointerCancel={(e) => endDrag(e.pointerId)}
            onLostPointerCapture={(e) => endDrag(e.pointerId)}
            onKeyDown={(e) => {
              const m = Math.max(1, Math.ceil(timerRemainingSec(active) / 60));
              const d = DIAL_KEY_DELTAS[e.key];
              if (d !== undefined) { e.preventDefault(); setActiveMinutes(clamp(m + d, 1, 60)); }
              else if (e.key === "Home" || e.key === "End") { e.preventDefault(); setActiveMinutes(e.key === "Home" ? 1 : 60); }
              else if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggleActive(); }
            }}>
            <svg className="tm-svg" viewBox="0 0 200 200" aria-hidden="true">
              <defs>
                <mask id={labelMaskId}>
                  <rect x="0" y="0" width="200" height="200" fill="white" />
                  {TICKS_M.map((m) => { const a = (m * 6 * Math.PI) / 180; return <circle key={m} cx={(100 + Math.sin(a) * DIAL_LABEL_RADIUS).toFixed(1)} cy={(100 - Math.cos(a) * DIAL_LABEL_RADIUS).toFixed(1)} r="12" fill="black" />; })}
                </mask>
              </defs>
              <circle className="tm-rim" cx="100" cy="100" r="90" data-sk="" />
              <path className="tm-ticks" d={TIMER_TICKS} data-sk="" />
              <path ref={wedgeRef} className="tm-wedge" d={initialDialRef.current.wedge} mask={`url(#${labelMaskId})`} />
              <g ref={handRef} className="tm-hand" style={{ transform: `rotate(${initialDialRef.current.deg}deg)` }}><line x1="100" y1="100" x2="100" y2="24" data-sk="" /></g>
              {TICKS_M.map((m) => { const a = (m * 6 * Math.PI) / 180, lx = (100 + Math.sin(a) * DIAL_LABEL_RADIUS).toFixed(1), ly = (100 - Math.cos(a) * DIAL_LABEL_RADIUS).toFixed(1); return <g key={m}><circle className="tm-lab-bg" cx={lx} cy={ly} r="10.5" /><text className="tm-lab" x={lx} y={ly}>{m}</text></g>; })}
            </svg>
            <button ref={knobRef} type="button" className="tm-knob" onClick={toggleActive}
              aria-label={active.done ? (fr ? "Réarmer" : "Reset") : active.startedAt !== null ? (fr ? "Mettre en pause" : "Pause") : (fr ? "Démarrer" : "Start")}>
              <span key={active.done ? "again" : active.startedAt !== null ? "pause" : "play"} className="tm-knob-ico">
                {active.done ? ICON_AGAIN : active.startedAt !== null ? ICON_PAUSE : ICON_PLAY}
              </span>
            </button>
          </div>
          <div className="tm-side">
            <span className="tm-name-wrap" data-ink="">
              <input className="ttl tm-name" data-ink="" maxLength={24} value={active.label}
                placeholder={fr ? "Ce qu’on attend…" : "Waiting for…"}
                aria-label={fr ? "Ce qu’on attend" : "Waiting for"}
                onFocus={() => { origLabelRef.current = active.label; }}
                onChange={(e) => commit({ ...model, timers: model.timers.map((t) => (t.id === active.id ? { ...t, label: e.target.value } : t)) })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); commit({ ...model, timers: model.timers.map((t) => (t.id === active.id ? { ...t, label: origLabelRef.current } : t)) }); e.currentTarget.blur(); }
                }} />
            </span>
            <button type="button" className="tm-time num" data-ink="" aria-pressed={selection.isSelected(active.id)} aria-label={`${active.label}, ${displayText}`} data-selected={selection.isSelected(active.id) ? "true" : undefined} onClick={(e) => selection.toggleSelect(active.id, e)}>
              <LiquidTime text={displayText} running={!active.done && active.startedAt !== null} done={active.done} />
            </button>
          </div>
        </div>
      </OutilFrame>
    );
  },
});

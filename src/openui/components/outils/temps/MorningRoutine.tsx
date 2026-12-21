/* 02 · MorningRoutine — Ruban de temps fluide à rebours, superposition libre, chiffres liquides. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { flushSync } from "react-dom";
import { z } from "zod";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-temps.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { clamp, flip, hm } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "./LiquidTime";
import {
  applyRoutineDragDom, clearRoutineDragDom, createRoutineDragSession, exitRowThenFlip,
  releaseRoutinePointer, runRoutineSignature, type RoutineDragSession,
} from "./routineDrag";
import { RoutineFooter } from "./RoutineFooter";
import {
  adjustRoutineWindow, buildRoutineInitialState, computeRoutineOffsets, enforceRoutineMinDur, formatRoutineCopy,
  parseRoutinePaste, parseToolJson, ROUTINE_MAX_SPAN, ROUTINE_MIN_DUR, wakeOf,
  type RoutinePersistedState, type TempsLang,
} from "./tempsLogic";

const schema = z.object({
  departure: z.string().default("08:15"),
  steps: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

export const MorningRoutine = defineComponent({
  name: "MorningRoutine",
  description:
    'Backward time ribbon from departure time with fluid draggable & overlapping step bars and liquid wake/departure steppers. Pass departure ("HH:MM"), steps (["Name:min"]), $state bound to "", and lang ("fr" | "en").',
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const lang: TempsLang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const [routine, setRoutine] = useState<RoutinePersistedState>(() =>
      buildRoutineInitialState(typeof field.value === "string" ? field.value : undefined, props.departure, props.steps, lang, loadLastToolState<RoutinePersistedState>("routine")),
    );
    const [laneWidth, setLaneWidth] = useState(310);
    const [dragId, setDragId] = useState<string | null>(null);
    const [lockedSpan, setLockedSpan] = useState<number | null>(null);

    const lastSavedRef = useRef("");
    const routineRef = useRef(routine);
    routineRef.current = routine;
    const rowsRef = useRef<HTMLDivElement | null>(null);
    const laneRef = useRef<HTMLDivElement | null>(null);
    const barRefs = useRef(new Map<string, HTMLDivElement | null>());
    const dragRef = useRef<RoutineDragSession | null>(null);
    const suppressClickRef = useRef(false);
    const suppressTimerRef = useRef(0);
    const exitAnimsRef = useRef(new Set<Animation>());
    const exitingIdsRef = useRef(new Set<string>());
    const seedKey = `${props.departure}|${props.steps.join(",")}|${lang}`;
    const lastSeedRef = useRef(seedKey);

    const rowsRoving = useRovingHighlight(".rt-row");
    const showRemove = routine.steps.length > 1;
    const removePresent = usePanelPresence(showRemove, 180);

    const commit = useCallback((next: RoutinePersistedState) => {
      routineRef.current = next;
      setRoutine(next);
      const serialized = JSON.stringify(next);
      lastSavedRef.current = serialized;
      field.setValue(serialized);
      saveLastToolState("routine", next);
    }, [field]);

    const getRows = useCallback(
      () => Array.from(rowsRef.current?.querySelectorAll<HTMLElement>(".rt-row") ?? []),
      [],
    );

    useEffect(() => () => {
      window.clearTimeout(suppressTimerRef.current);
      exitAnimsRef.current.forEach((a) => a.cancel());
      exitAnimsRef.current.clear();
    }, []);

    useEffect(() => {
      if (typeof field.value === "string" && field.value.trim().startsWith("{")) {
        lastSeedRef.current = seedKey;
        if (field.value === lastSavedRef.current) return;
        const parsed = parseToolJson<RoutinePersistedState>(field.value);
        if (parsed && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
          lastSavedRef.current = field.value;
          setRoutine({ ...parsed, steps: enforceRoutineMinDur(parsed.steps) });
        }
        return;
      }
      if (seedKey !== lastSeedRef.current) {
        lastSeedRef.current = seedKey;
        setRoutine(buildRoutineInitialState(undefined, props.departure, props.steps, lang, null, false));
      }
    }, [field.value, seedKey, props.departure, props.steps, lang]);

    const selection = useOutilSelection(useMemo(() => routine.steps.map((s) => s.id), [routine.steps]));
    const offsets = useMemo(() => computeRoutineOffsets(routine.steps), [routine.steps]);
    const minWakeFromTasks = wakeOf(routine.dep, routine.steps);
    const taskSpan = Math.min(ROUTINE_MAX_SPAN, Math.max(0, routine.dep - minWakeFromTasks));
    const wakeMin = typeof routine.wake === "number" && Number.isFinite(routine.wake)
      ? clamp(routine.wake, routine.dep - ROUTINE_MAX_SPAN, routine.dep - Math.max(ROUTINE_MIN_DUR, taskSpan))
      : minWakeFromTasks;
    const windowMin = clamp(routine.dep - wakeMin, Math.max(60, taskSpan + 6), ROUTINE_MAX_SPAN);
    const totalSpan = lockedSpan ?? windowMin;
    const ppm = laneWidth / totalSpan;

    const syncDepLine = useCallback(() => {
      const lw = laneRef.current?.clientWidth ?? 0;
      if (lw > 0) setLaneWidth((prev) => (Math.abs(prev - lw) > 0.5 ? lw : prev));
    }, []);

    useLayoutEffect(() => {
      syncDepLine();
      const rowsEl = rowsRef.current, laneEl = laneRef.current;
      if (!rowsEl || typeof ResizeObserver === "undefined") return;
      let raf = 0;
      const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(syncDepLine); };
      const ro = new ResizeObserver(schedule);
      ro.observe(rowsEl);
      if (laneEl) ro.observe(laneEl);
      return () => { cancelAnimationFrame(raf); ro.disconnect(); };
    }, [syncDepLine, routine.steps.length]);

    const barsGeometry = useMemo(() => {
      const map = new Map<string, { wPct: number; leftPct: number; compact: boolean; tight: boolean }>();
      for (const s of routine.steps) {
        const off = offsets.get(s.id) ?? 0;
        const clampedDur = Math.min(s.dur, totalSpan);
        const clampedOff = clamp(off, 0, Math.max(0, totalSpan - clampedDur));
        const wPct = (clampedDur / totalSpan) * 100;
        const leftPct = clamp(100 - ((clampedOff + clampedDur) / totalSpan) * 100, 0, Math.max(0, 100 - wPct));
        const wPx = clampedDur * ppm;
        map.set(s.id, { wPct, leftPct, compact: wPx < 62, tight: wPx < 40 });
      }
      return map;
    }, [routine.steps, offsets, totalSpan, ppm]);

    const finishDrag = useCallback((cancelOnly = false) => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      clearRoutineDragDom(barRefs.current.get(d.id) ?? null);
      releaseRoutinePointer(d);
      setDragId(null);
      setLockedSpan(null);
      if (d.moved) {
        suppressClickRef.current = true;
        window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = window.setTimeout(() => { suppressClickRef.current = false; }, 0);
        if (!cancelOnly) {
          const cur = routineRef.current;
          const step = cur.steps.find((s) => s.id === d.id);
          if (step && d.mode === "resize" && d.nextDur !== step.dur) {
            commit({ ...cur, steps: cur.steps.map((it) => (it.id === d.id ? { ...it, dur: d.nextDur } : it)) });
          } else if (step && d.mode === "move" && d.nextOff !== step.offset) {
            commit({ ...cur, steps: cur.steps.map((it) => (it.id === d.id ? { ...it, offset: d.nextOff } : it)) });
          }
        }
      }
    }, [commit]);

    const onSignature = useCallback(() => {
      runRoutineSignature(routineRef.current.steps.map((s) => barRefs.current.get(s.id)).filter((el): el is HTMLDivElement => el !== null));
    }, []);

    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => { if (!(e.target as HTMLElement | null)?.closest(".rt-bar, .outil-ctx-menu")) clearSelection(); };
      const onWinUp = () => finishDrag(false);
      const onWinBlur = () => finishDrag(true);
      window.addEventListener("pointerdown", onWinDown, true);
      window.addEventListener("pointerup", onWinUp, true);
      window.addEventListener("blur", onWinBlur);
      return () => {
        window.removeEventListener("pointerdown", onWinDown, true);
        window.removeEventListener("pointerup", onWinUp, true);
        window.removeEventListener("blur", onWinBlur);
      };
    }, [clearSelection, finishDrag]);

    const axisTicks = useMemo(() => [0, 0.333, 0.667, 1].map((frac) => ({ pct: frac * 100, label: hm(Math.round(routine.dep - totalSpan + frac * totalSpan)) })), [routine.dep, totalSpan]);
    const adjustWake = (deltaSteps: number) => commit(adjustRoutineWindow(routineRef.current, "wake", deltaSteps));
    const adjustDep = (deltaSteps: number) => commit(adjustRoutineWindow(routineRef.current, "dep", deltaSteps));

    const startDrag = (id: string, mode: "resize" | "move", e: React.PointerEvent<HTMLElement>) => {
      e.stopPropagation();
      const visualW = laneRef.current?.getBoundingClientRect().width ?? laneWidth;
      const session = createRoutineDragSession(routineRef.current, id, mode, e.clientX, visualW, ppm, totalSpan, e.pointerId, e.currentTarget);
      if (!session) return;
      dragRef.current = session;
      try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* noop */ }
    };

    const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
      const d = dragRef.current;
      if (!d || d.pointerId !== e.pointerId) return;
      if (!d.moved) { if (Math.abs(e.clientX - d.x) <= 3) return; d.moved = true; setDragId(d.id); setLockedSpan(d.span); }
      applyRoutineDragDom(d, e.clientX, barRefs.current.get(d.id) ?? null);
    };

    const handlePaste = (txt: string) => {
      const parsed = parseRoutinePaste(txt);
      if (parsed.length === 0) return;
      const next = routineRef.current.steps.slice();
      parsed.forEach((p, idx) => {
        const durVal = Math.max(ROUTINE_MIN_DUR, p.dur), i = next.findIndex((s) => s.name.toLowerCase() === p.name.toLowerCase());
        if (i >= 0) next[i] = { ...next[i]!, dur: durVal, on: true };
        else next.push({ id: `step-${Date.now().toString(36)}-${idx}`, name: p.name, dur: durVal, on: true });
      });
      flip(getRows, () => flushSync(() => commit({ ...routineRef.current, steps: next })));
    };

    const handleRemoveStep = (id: string) => {
      if (routineRef.current.steps.length <= 1 || exitingIdsRef.current.has(id)) return;
      exitingIdsRef.current.add(id);
      const rowEl = rowsRef.current?.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(id)}"]`) ?? null;
      exitRowThenFlip(
        getRows, rowEl,
        () => flushSync(() => {
          exitingIdsRef.current.delete(id);
          if (routineRef.current.steps.length > 1) {
            commit({ ...routineRef.current, steps: routineRef.current.steps.filter((it) => it.id !== id) });
          }
        }),
        (a) => exitAnimsRef.current.add(a),
        (a) => exitAnimsRef.current.delete(a),
      );
    };

    return (
      <OutilFrame toolId="routine" title={fr ? "Routine du matin" : "Morning routine"} ink="amber" collapsedLabel={`${fr ? "Réveil" : "Wake"} ${hm(wakeMin)} → ${hm(routine.dep)}`} selectedText={formatRoutineCopy(routine.steps, selection.selectedIds)} canPaste={(txt) => parseRoutinePaste(txt).length > 0} onPasteText={handlePaste} onSignature={onSignature}>
        <div {...(bindSource ? bindSource() : {})} className={`obj paper rt${dragId ? " is-dragging" : ""}`} data-testid="outil-routine">
          <div className="rt-head">
            <div className="rt-clock">
              <div className="sec">{fr ? "Réveil" : "Wake up"}</div>
              <div className="step rt-step">
                <button type="button" className="step-b" aria-label={fr ? "Réveil 1 min plus tôt" : "Wake 1 min earlier"} onClick={() => adjustWake(-1)}>−</button>
                <span className="num rt-time-v" data-ink="" aria-label={fr ? "Heure de réveil" : "Wake time"}><LiquidTime text={hm(wakeMin)} running={false} done={false} /></span>
                <button type="button" className="step-b" aria-label={fr ? "Réveil 1 min plus tard" : "Wake 1 min later"} onClick={() => adjustWake(1)}>+</button>
              </div>
            </div>
            <div className="rt-clock rt-dep">
              <div className="sec">{fr ? "Départ" : "Departure"}</div>
              <div className="step rt-step">
                <button type="button" className="step-b" aria-label={fr ? "Partir 1 min plus tôt" : "Leave 1 min earlier"} onClick={() => adjustDep(-1)}>−</button>
                <span className="num rt-time-v" data-ink="" aria-label={fr ? "Heure de départ" : "Departure time"}><LiquidTime text={hm(routine.dep)} running={false} done={false} /></span>
                <button type="button" className="step-b" aria-label={fr ? "Partir 1 min plus tard" : "Leave 1 min later"} onClick={() => adjustDep(1)}>+</button>
              </div>
            </div>
          </div>
          <div ref={(node) => { rowsRef.current = node; rowsRoving.containerRef.current = node; }} className="rt-rows forma-roving-host"
            onPointerMove={rowsRoving.onPointerMove} onPointerLeave={rowsRoving.onPointerLeave} onFocusCapture={rowsRoving.onFocusCapture} onBlurCapture={rowsRoving.onBlurCapture}>
            <RovingPill style={rowsRoving.pillStyle} />
            {routine.steps.map((s, idx) => {
              const geom = barsGeometry.get(s.id) ?? { wPct: 14, leftPct: 86, compact: false, tight: false };
              return (
                <div key={s.id} data-step-id={s.id} className={`rt-row${s.on ? "" : " is-off"}${geom.compact ? " is-compact" : ""}${geom.tight ? " is-tight" : ""}`} data-selected={selection.isSelected(s.id) ? "true" : undefined} onClick={(e) => { if ((e.target as HTMLElement).closest(".rt-tog") || suppressClickRef.current) { suppressClickRef.current = false; return; } selection.toggleSelect(s.id, e); }} onContextMenu={() => { if (!selection.isSelected(s.id)) selection.toggleSelect(s.id); }}>
                  <button type="button" className="rt-tog" role="checkbox" aria-checked={s.on} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) { selection.toggleSelect(s.id, e); return; } commit({ ...routineRef.current, steps: routineRef.current.steps.map((item) => (item.id === s.id ? { ...item, on: !item.on } : item)) }); }}>
                    <span className="rt-tog-lbl">{s.name}</span>
                  </button>
                  <div ref={idx === 0 ? laneRef : undefined} className="rt-lane">
                    <div ref={(el) => { if (el) barRefs.current.set(s.id, el); else barRefs.current.delete(s.id); }} className={`rt-bar${dragId === s.id ? " is-active-drag" : ""}`} data-no-drag="" style={{ width: `${geom.wPct.toFixed(2)}%`, left: `max(0px, min(calc(100% - 46px), ${geom.leftPct.toFixed(2)}%))` }} onPointerDown={(e) => startDrag(s.id, "move", e)} onPointerMove={moveDrag} onPointerUp={() => finishDrag(false)} onPointerCancel={() => finishDrag(true)} onLostPointerCapture={() => finishDrag(false)}>
                      <span className="rt-grip" role="slider" tabIndex={0} aria-label={`${fr ? "Durée" : "Duration"} ${s.name}`} aria-valuemin={ROUTINE_MIN_DUR} aria-valuemax={90} aria-valuenow={s.dur} onPointerDown={(e) => startDrag(s.id, "resize", e)} onPointerMove={moveDrag} onPointerUp={() => finishDrag(false)} onPointerCancel={() => finishDrag(true)} onLostPointerCapture={() => finishDrag(false)} onKeyDown={(e) => { const delta = ({ ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 } as Record<string, number>)[e.key]; if (delta !== undefined) { e.preventDefault(); const cur = routineRef.current; commit({ ...cur, steps: cur.steps.map((it) => (it.id === s.id ? { ...it, dur: clamp(s.dur + delta, ROUTINE_MIN_DUR, 90) } : it)) }); } }} />
                      <span className="rt-min num"><LiquidTime text={String(s.dur)} running={false} done={false} /></span>
                      <span className="rt-drag-val num" aria-hidden="true" />
                    </div>
                  </div>
                  {removePresent ? (
                    <button type="button" className="outil-row-x rt-x" data-no-drag="" data-closing={!showRemove || undefined} inert={!showRemove || undefined} disabled={!showRemove} aria-label={fr ? `Retirer ${s.name}` : `Remove ${s.name}`} onClick={(e) => { e.stopPropagation(); handleRemoveStep(s.id); }}>×</button>
                  ) : <span aria-hidden="true" />}
                </div>
              );
            })}
          </div>
          <div className="rt-axis" aria-hidden="true"><span /><div className="rt-axis-track">{axisTicks.map((t, i) => <span key={i} className="rt-tick num" style={{ left: `${t.pct.toFixed(1)}%` }}><LiquidValue text={t.label} /></span>)}</div><span /></div>
          <RoutineFooter
            fr={fr}
            onAdd={(name, dur) => flip(getRows, () => flushSync(() => commit({ ...routineRef.current, steps: [...routineRef.current.steps, { id: `step-${Date.now().toString(36)}-${routineRef.current.steps.length}`, name, dur, on: true }] })))}
            onReset={() => commit(buildRoutineInitialState(undefined, props.departure, props.steps, lang, null, false))}
          />
        </div>
      </OutilFrame>
    );
  },
});

/* 02 · MorningRoutine — Ruban de temps fluide à rebours, superposition libre, chiffres liquides. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-temps.css";
import { OutilFrame } from "../cadre/OutilFrame";
import { writeClipboardSafe } from "../cadre/outilFrameHelpers";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { anim, clamp, EASE, emitOutilToast, hm } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "./LiquidTime";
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

type DragSession = { id: string; mode: "resize" | "move"; x: number; startDur: number; startOffset: number; ppm: number; span: number; moved: boolean };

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
    const dragRef = useRef<DragSession | null>(null);
    const suppressClickRef = useRef(false);
    const seedKey = `${props.departure}|${props.steps.join(",")}|${lang}`;
    const lastSeedRef = useRef(seedKey);

    const commit = useCallback((next: RoutinePersistedState) => {
      routineRef.current = next;
      setRoutine(next);
      const serialized = JSON.stringify(next);
      lastSavedRef.current = serialized;
      field.setValue(serialized);
      saveLastToolState("routine", next);
    }, [field]);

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

    const onSignature = useCallback(() => {
      const bars = routineRef.current.steps.map((s) => barRefs.current.get(s.id)).filter((el): el is HTMLDivElement => el !== null).reverse();
      bars.forEach((b, k) => anim(b, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 420, delay: k * 55, easing: EASE.settle, fill: "backwards" }));
    }, []);

    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => { if (!(e.target as HTMLElement | null)?.closest(".rt-bar, .outil-ctx-menu")) clearSelection(); };
      const onWinUp = () => { if (dragRef.current) { dragRef.current = null; setDragId(null); setLockedSpan(null); } };
      window.addEventListener("pointerdown", onWinDown, true); window.addEventListener("pointerup", onWinUp, true); window.addEventListener("blur", onWinUp);
      return () => { window.removeEventListener("pointerdown", onWinDown, true); window.removeEventListener("pointerup", onWinUp, true); window.removeEventListener("blur", onWinUp); };
    }, [clearSelection]);

    const axisTicks = useMemo(() => [0, 0.333, 0.667, 1].map((frac) => ({ pct: frac * 100, label: hm(Math.round(routine.dep - totalSpan + frac * totalSpan)) })), [routine.dep, totalSpan]);
    const adjustWake = (deltaSteps: number) => commit(adjustRoutineWindow(routineRef.current, "wake", deltaSteps));
    const adjustDep = (deltaSteps: number) => commit(adjustRoutineWindow(routineRef.current, "dep", deltaSteps));

    const startDrag = (id: string, mode: "resize" | "move", e: React.PointerEvent<HTMLElement>) => {
      e.stopPropagation();
      const cur = routineRef.current, step = cur.steps.find((s) => s.id === id);
      if (!step || !step.on) return;
      const visualW = laneRef.current?.getBoundingClientRect().width ?? laneWidth;
      dragRef.current = { id, mode, x: e.clientX, startDur: step.dur, startOffset: computeRoutineOffsets(cur.steps).get(id) ?? 0, ppm: visualW > 0 ? visualW / totalSpan : ppm, span: totalSpan, moved: false };
      try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* noop */ }
    };

    const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.moved) { if (Math.abs(e.clientX - d.x) <= 3) return; d.moved = true; setDragId(d.id); setLockedSpan(d.span); }
      const deltaMin = (d.x - e.clientX) / d.ppm, cur = routineRef.current, step = cur.steps.find((s) => s.id === d.id);
      if (!step) return;
      if (d.mode === "resize") {
        const nextDur = clamp(Math.round(d.startDur + deltaMin), ROUTINE_MIN_DUR, Math.min(90, Math.max(ROUTINE_MIN_DUR, Math.floor(d.span - d.startOffset))));
        if (nextDur !== step.dur) commit({ ...cur, steps: cur.steps.map((it) => (it.id === d.id ? { ...it, dur: nextDur } : it)) });
      } else {
        const nextOff = clamp(Math.round(d.startOffset + deltaMin), 0, Math.max(0, Math.floor(d.span - d.startDur)));
        if (nextOff !== step.offset) commit({ ...cur, steps: cur.steps.map((it) => (it.id === d.id ? { ...it, offset: nextOff } : it)) });
      }
    };

    const endDrag = (e?: React.PointerEvent<HTMLElement>) => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null; setDragId(null); setLockedSpan(null);
      if (e) { try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* noop */ } }
      if (d.moved) { suppressClickRef.current = true; window.setTimeout(() => { suppressClickRef.current = false; }, 0); }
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
      commit({ ...routineRef.current, steps: next });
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
          <div ref={rowsRef} className="rt-rows">
            {routine.steps.map((s, idx) => {
              const geom = barsGeometry.get(s.id) ?? { wPct: 14, leftPct: 86, compact: false, tight: false };
              return (
                <div key={s.id} className={`rt-row${s.on ? "" : " is-off"}${geom.compact ? " is-compact" : ""}${geom.tight ? " is-tight" : ""}`} data-selected={selection.isSelected(s.id) ? "true" : undefined} onClick={(e) => { if ((e.target as HTMLElement).closest(".rt-tog") || suppressClickRef.current) { suppressClickRef.current = false; return; } selection.toggleSelect(s.id, e); }} onContextMenu={() => { if (!selection.isSelected(s.id)) selection.toggleSelect(s.id); }}>
                  <button type="button" className="rt-tog" role="checkbox" aria-checked={s.on} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) { selection.toggleSelect(s.id, e); return; } commit({ ...routineRef.current, steps: routineRef.current.steps.map((item) => (item.id === s.id ? { ...item, on: !item.on } : item)) }); }}>
                    <span className="rt-tog-lbl">{s.name}</span>
                  </button>
                  <div ref={idx === 0 ? laneRef : undefined} className="rt-lane">
                    <div ref={(el) => { if (el) barRefs.current.set(s.id, el); else barRefs.current.delete(s.id); }} className={`rt-bar${dragId === s.id ? " is-active-drag" : ""}`} data-no-drag="" style={{ width: `${geom.wPct.toFixed(2)}%`, left: `${geom.leftPct.toFixed(2)}%` }} onPointerDown={(e) => startDrag(s.id, "move", e)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
                      <span className="rt-grip" role="slider" tabIndex={0} aria-label={`${fr ? "Durée" : "Duration"} ${s.name}`} aria-valuemin={ROUTINE_MIN_DUR} aria-valuemax={90} aria-valuenow={s.dur} onPointerDown={(e) => startDrag(s.id, "resize", e)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={(e) => { const delta = ({ ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 } as Record<string, number>)[e.key]; if (delta !== undefined) { e.preventDefault(); const cur = routineRef.current; commit({ ...cur, steps: cur.steps.map((it) => (it.id === s.id ? { ...it, dur: clamp(s.dur + delta, ROUTINE_MIN_DUR, 90) } : it)) }); } }} />
                      <span className="rt-min num">{s.dur}</span>
                    </div>
                  </div>
                  {routine.steps.length > 1 ? (
                    <button type="button" className="outil-row-x rt-x" data-no-drag="" aria-label={fr ? `Retirer ${s.name}` : `Remove ${s.name}`} onClick={(e) => { e.stopPropagation(); commit({ ...routineRef.current, steps: routineRef.current.steps.filter((it) => it.id !== s.id) }); }}>×</button>
                  ) : <span aria-hidden="true" />}
                </div>
              );
            })}
          </div>
          <div className="rt-axis" aria-hidden="true"><span /><div className="rt-axis-track">{axisTicks.map((t, i) => <span key={i} className="rt-tick num" style={{ left: `${t.pct.toFixed(1)}%` }}>{t.label}</span>)}</div><span /></div>
          <RoutineFooter
            fr={fr}
            onAdd={(name, dur) => commit({ ...routineRef.current, steps: [...routineRef.current.steps, { id: `step-${Date.now().toString(36)}-${routineRef.current.steps.length}`, name, dur, on: true }] })}
            onCopy={() => { void writeClipboardSafe([`${fr ? "Réveil" : "Wake"} ${hm(wakeMin)} → ${hm(routine.dep)}`, ...routine.steps.filter((s) => s.on).map((s) => `- ${s.name}: ${s.dur} min`)].join("\n")); emitOutilToast(fr ? "Résumé copié" : "Summary copied"); }}
            onReset={() => commit(buildRoutineInitialState(undefined, props.departure, props.steps, lang, null, false))}
          />
        </div>
      </OutilFrame>
    );
  },
});

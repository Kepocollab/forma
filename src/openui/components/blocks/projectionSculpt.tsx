import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { computeDomain, type Domain } from "./projectionDomain";
import { PLOT_B, PLOT_R, PLOT_T } from "./projectionMath";

export interface SculptField { value: unknown; setValue: (value: number) => void }
export interface SculptSpec { field: SculptField | null; min?: number; max?: number; label?: string }

interface Session { start: number; end: number; values: number[]; domain: Domain; last: number | null }

const stepFor = (min: number, max: number): number => (max - min >= 10 ? 1 : 0.1);
const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

/**
 * Sculpting a proportional series: the primary curve is k × parameter, so dragging its end to V
 * sets parameter = start × V / end. The scale freezes for the session so the handle stays under
 * the pointer. Hovering never writes; Cancel restores the start value and Reapply sets the last one.
 */
export function useSculpt(spec: SculptSpec, values: readonly number[], baseline: readonly number[] | null, target: number | null) {
  const current = typeof spec.field?.value === "number" && Number.isFinite(spec.field.value) ? spec.field.value : null;
  const end = values[values.length - 1] ?? 0;
  const min = spec.min ?? 0, max = spec.max ?? (current ?? 0) * 2;
  const available = spec.field !== null && current !== null && current > 0 && end > 0 && max > min;
  const [session, setSession] = useState<Session | null>(null);
  const [undone, setUndone] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const step = stepFor(min, max);

  const write = (next: number) => {
    const clean = Math.min(max, Math.max(min, Number(roundTo(next, step).toFixed(4))));
    if (clean !== current) spec.field?.setValue(clean);
    setSession((s) => (s ? { ...s, last: clean } : s));
  };
  const begin = () => {
    if (!available || current === null) return;
    const scaled = (ratio: number) => values.map((v) => v * ratio);
    const ratios = [min / current, max / current];
    const domain = computeDomain([...values, ...ratios.flatMap(scaled), ...(baseline ?? []), ...ratios.flatMap((r) => (baseline ?? []).map((v) => v * r)), ...(target === null ? [] : [target])]);
    setSession({ start: current, end, values: [...values], domain, last: null });
    setUndone(null);
  };
  const cancel = () => { if (!session) return; setUndone(session.last); spec.field?.setValue(session.start); setSession({ ...session, last: null }); };
  const reapply = () => { if (undone !== null) { spec.field?.setValue(undone); setSession((s) => (s ? { ...s, last: undone } : s)); setUndone(null); } };
  const finish = () => { setSession(null); setUndone(null); };

  const fromPointer = (event: PointerEvent<SVGElement>) => {
    const svg = event.currentTarget.ownerSVGElement ?? (event.currentTarget as SVGSVGElement);
    const matrix = svg.getScreenCTM();
    if (!session || !matrix?.d) return;
    const y = Math.min(PLOT_B, Math.max(PLOT_T, (event.clientY - matrix.f) / matrix.d));
    const value = session.domain.min + ((PLOT_B - y) / (PLOT_B - PLOT_T)) * (session.domain.max - session.domain.min);
    write((session.start * value) / session.end);
  };
  const handle = {
    onPointerDown: (event: PointerEvent<SVGElement>) => { event.stopPropagation(); drag.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); },
    onPointerMove: (event: PointerEvent<SVGElement>) => { event.stopPropagation(); if (drag.current === event.pointerId) fromPointer(event); },
    onPointerUp: (event: PointerEvent<SVGElement>) => { event.stopPropagation(); drag.current = null; },
    onPointerCancel: () => { drag.current = null; },
    onKeyDown: (event: KeyboardEvent<SVGElement>) => {
      if (current === null) return;
      const moves: Record<string, number> = { ArrowUp: current + step, ArrowRight: current + step, ArrowDown: current - step, ArrowLeft: current - step, PageUp: current + step * 10, PageDown: current - step * 10, Home: min, End: max };
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); return; }
      if (event.key === "Enter") { event.preventDefault(); finish(); return; }
      const next = moves[event.key];
      if (next === undefined) return;
      event.preventDefault(); event.stopPropagation(); write(next);
    },
  };
  return { available, session, current, min, max, undone, begin, cancel, reapply, finish, handle, dragging: () => drag.current !== null };
}

export type SculptState = ReturnType<typeof useSculpt>;

/** Reference copy of the curve at the start of the session and the draggable end handle. */
export function SculptLayer({ sculpt, refPath, end, label }: { sculpt: SculptState; refPath: string | null; end: { x: number; y: number } | null; label: string }) {
  if (!sculpt.session || !end) return null;
  return (
    <g data-chart-sculpt="true">
      {refPath ? <path data-chart-reference="true" d={refPath} fill="none" strokeWidth={1.5} strokeLinecap="round" style={{ stroke: "var(--fg-muted)", opacity: 0.45 }} /> : null}
      <line x1={PLOT_R} x2={PLOT_R} y1={PLOT_T} y2={PLOT_B} strokeWidth={1} strokeDasharray="2 4" style={{ stroke: "var(--fg-muted)", opacity: 0.5 }} />
      <g
        role="slider" tabIndex={0} aria-label={label} aria-orientation="vertical" aria-valuemin={sculpt.min} aria-valuemax={sculpt.max} aria-valuenow={sculpt.current ?? undefined}
        data-chart-handle="true" className="cursor-ns-resize outline-none" style={{ touchAction: "none" }} {...sculpt.handle}
      >
        <circle cx={end.x} cy={end.y} r={16} style={{ fill: "transparent" }} />
        <circle cx={end.x} cy={end.y} r={10} fillOpacity={0.14} style={{ fill: "var(--signal)" }} />
        <circle cx={end.x} cy={end.y} r={6} strokeWidth={2.5} style={{ fill: "var(--surface)", stroke: "var(--signal)" }} />
      </g>
    </g>
  );
}

const QUIET = "forma-press inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-medium transition-colors duration-[160ms] focus-visible:outline-2 focus-visible:outline-[var(--signal)] disabled:opacity-40";

/** One contextual action while idle; Cancel / Reapply / Done while sculpting. */
export function SculptBar({ sculpt, label }: { sculpt: SculptState; label: string }) {
  if (!sculpt.available && !sculpt.session) return null;
  if (!sculpt.session) {
    return <button type="button" className={`${QUIET} border border-[var(--line)] text-[var(--fg-muted)] hover:text-[var(--fg)]`} onClick={sculpt.begin}>Sculpt</button>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--fg-muted)]" aria-live="polite">
      <span className="tabular-nums">{label} <b className="font-semibold text-[var(--fg)]">{sculpt.current}</b></span>
      {sculpt.undone !== null
        ? <button type="button" className={`${QUIET} text-[var(--fg)] hover:bg-[var(--surface-hover)]`} onClick={sculpt.reapply}>Reapply</button>
        : <button type="button" className={`${QUIET} text-[var(--fg)] hover:bg-[var(--surface-hover)]`} disabled={sculpt.session.last === null || sculpt.session.last === sculpt.session.start} onClick={sculpt.cancel}>Cancel</button>}
      <button type="button" className={`${QUIET} bg-[var(--fg)] text-[var(--surface)]`} onClick={sculpt.finish}>Done</button>
    </span>
  );
}

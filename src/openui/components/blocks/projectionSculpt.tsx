import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { computeDomain, type Domain } from "./projectionDomain";
import { PLOT_B, PLOT_R, PLOT_T } from "./projectionMath";
import { preciseAmount } from "./projectionFormat";

export interface SculptField { value: unknown; setValue: (value: number) => void }
export interface SculptSpec { field: SculptField | null; min?: number; max?: number; label?: string }

interface Session { start: number; end: number; values: number[]; domain: Domain; last: number | null }

const stepFor = (min: number, max: number): number => (max - min >= 10 ? 1 : 0.1);
const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

/**
 * Sculpting a proportional series: the primary curve is k × parameter, so dragging its end to V
 * sets parameter = start × V / end. Supports 240Hz coalesced pointers and Shift-drag 5x fine-tuning.
 * The scale freezes for the session so the handle stays under the pointer.
 */
export function useSculpt(spec: SculptSpec, values: readonly number[], baseline: readonly number[] | null, target: number | null) {
  const current = typeof spec.field?.value === "number" && Number.isFinite(spec.field.value) ? spec.field.value : null;
  const end = values[values.length - 1] ?? 0;
  const min = spec.min ?? 0, max = spec.max ?? (current ?? 0) * 2;
  const available = spec.field !== null && current !== null && current > 0 && end > 0 && max > min;
  const [session, setSession] = useState<Session | null>(null);
  const [undone, setUndone] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const beforeDrag = useRef<number | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const handleRef = useRef<SVGGElement>(null);
  const editing = Boolean(session);
  const wasEditing = useRef(false);
  useLayoutEffect(() => {
    if (editing) handleRef.current?.focus({ preventScroll: true });
    else if (wasEditing.current) trigger.current?.focus({ preventScroll: true });
    wasEditing.current = editing;
  }, [editing]);
  const shiftAnchor = useRef<{ clientY: number; value: number } | null>(null);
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
  const finish = () => { drag.current = null; setSession(null); setUndone(null); };

  const fromPointer = (event: PointerEvent<SVGElement>) => {
    const svg = event.currentTarget.ownerSVGElement ?? (event.currentTarget as SVGSVGElement);
    const matrix = svg.getScreenCTM();
    if (!session || !matrix?.d) return;
    const native = event.nativeEvent;
    const coalesced = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : null;
    const latest = coalesced && coalesced.length > 0 ? coalesced[coalesced.length - 1]! : native;
    const span = session.domain.max - session.domain.min;
    if (latest.shiftKey) {
      if (!shiftAnchor.current) shiftAnchor.current = { clientY: latest.clientY, value: end };
      const dySvg = (latest.clientY - shiftAnchor.current.clientY) / matrix.d;
      const dValue = (-dySvg / (PLOT_B - PLOT_T)) * span * 0.2;
      write((session.start * (shiftAnchor.current.value + dValue)) / session.end);
      return;
    }
    shiftAnchor.current = null;
    const y = Math.min(PLOT_B, Math.max(PLOT_T, (latest.clientY - matrix.f) / matrix.d));
    const value = session.domain.min + ((PLOT_B - y) / (PLOT_B - PLOT_T)) * span;
    write((session.start * value) / session.end);
  };

  const endDrag = () => { drag.current = null; shiftAnchor.current = null; };
  const handle = {
    onPointerDown: (event: PointerEvent<SVGElement>) => {
      event.stopPropagation();
      if (!event.isPrimary || event.button !== 0 || drag.current !== null) return;
      beforeDrag.current = current;
      drag.current = event.pointerId;
      shiftAnchor.current = null;
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<SVGElement>) => { event.stopPropagation(); if (drag.current === event.pointerId) fromPointer(event); },
    onPointerUp: (event: PointerEvent<SVGElement>) => {
      event.stopPropagation();
      if (drag.current === event.pointerId) endDrag();
    },
    onPointerCancel: (event: PointerEvent<SVGElement>) => {
      event.stopPropagation();
      if (drag.current !== event.pointerId) return;
      const previous = beforeDrag.current;
      if (previous !== null) {
        spec.field?.setValue(previous);
        setSession(s => s ? { ...s, last: previous } : s);
      }
      endDrag();
    },
    onLostPointerCapture: () => endDrag(),
    onKeyDown: (event: KeyboardEvent<SVGElement>) => {
      if (current === null) return;
      const moves: Record<string, number> = { ArrowUp: current + step, ArrowRight: current + step, ArrowDown: current - step, ArrowLeft: current - step, PageUp: current + step * 10, PageDown: current - step * 10, Home: min, End: max };
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); finish(); return; }
      if (event.key === "Enter") { event.preventDefault(); finish(); return; }
      const next = moves[event.key];
      if (next === undefined) return;
      event.preventDefault(); event.stopPropagation(); write(next);
    },
  };
  const endDelta = session ? Number((end - session.end).toFixed(2)) : 0;
  return { trigger, handleRef, available, session, current, min, max, undone, endDelta, begin, cancel, reapply, finish, handle, dragging: () => drag.current !== null };
}

export type SculptState = ReturnType<typeof useSculpt>;

/** Reference copy of the curve at the start of the session and the draggable end handle. */
export function SculptLayer({ sculpt, refPath, end, label, radii }: { radii: (px: number) => { rx: number; ry: number }; sculpt: SculptState; refPath: string | null; end: { x: number; y: number } | null; label: string }) {
  if (!sculpt.session || !end) return null;
  return (
    <g data-chart-sculpt="true">
      {refPath ? <path data-chart-reference="true" d={refPath} fill="none" strokeWidth={1.5} strokeDasharray="8 4 2 4" vectorEffect="non-scaling-stroke" strokeLinecap="round" style={{ stroke: "var(--fg-muted)" }} /> : null}
      <line x1={PLOT_R} x2={PLOT_R} y1={PLOT_T} y2={PLOT_B} strokeWidth={1} strokeDasharray="2 4" style={{ stroke: "var(--fg-muted)", opacity: 0.5 }} />
      <g
        ref={sculpt.handleRef} role="slider" tabIndex={0} aria-label={label} aria-orientation="vertical" aria-valuemin={sculpt.min} aria-valuemax={sculpt.max} aria-valuenow={sculpt.current ?? undefined}
        data-chart-handle="true" className="cursor-ns-resize outline-none" style={{ touchAction: "none" }} {...sculpt.handle}
      >
        <ellipse cx={end.x} cy={end.y} {...radii(22)} fill="transparent" />
        <ellipse cx={end.x} cy={end.y} {...radii(10)} className="forma-sculpt-focus" strokeWidth={2} vectorEffect="non-scaling-stroke" fill="none" />
        <ellipse cx={end.x} cy={end.y} {...radii(6)} strokeWidth={2.5} vectorEffect="non-scaling-stroke"
          style={{ fill: "var(--surface)", stroke: "var(--ink-data, var(--signal))" }} />
      </g>
    </g>
  );
}

const QUIET = "forma-press inline-flex min-h-8 items-center rounded-full px-2.5 text-[12px] font-medium transition-colors duration-[160ms] focus-visible:outline-2 focus-visible:outline-[var(--signal)] disabled:opacity-40";

function splitUnitLabel(label: string): { text: string; suffix: string } {
  const trimmed = label.trim();
  if (trimmed.endsWith(" %") || trimmed.endsWith("%")) {
    return { text: trimmed.replace(/\s*%$/, "").trim(), suffix: "%" };
  }
  return { text: trimmed, suffix: "" };
}

/** One contextual action while idle; clean full-width row with formatted value, delta, Cancel / Reapply / Done while sculpting. */
export function SculptBar({ sculpt, label, symbol = "" }: { sculpt: SculptState; label: string; symbol?: string }) {
  if (!sculpt.available && !sculpt.session) return null;
  if (!sculpt.session) {
    return <button ref={sculpt.trigger} type="button" className={`${QUIET} border border-[var(--line)] text-[var(--fg-muted)] hover:text-[var(--fg)]`} onClick={sculpt.begin}>Sculpt</button>;
  }
  const { text, suffix } = splitUnitLabel(label);
  const deltaText = sculpt.endDelta !== 0 ? `${sculpt.endDelta > 0 ? "+" : "-"}${symbol}${preciseAmount(Math.abs(sculpt.endDelta))}` : null;
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 pt-0.5 text-[12px] text-[var(--fg-muted)]" aria-live="polite">
      <span className="inline-flex items-baseline gap-1.5 tabular-nums">
        <span>{text}</span>
        <b className="font-semibold text-[var(--fg)]">{`${sculpt.current}${suffix}`}</b>
        {deltaText ? (
          <>
            <span className="opacity-45">·</span>
            <span className={`font-medium ${sculpt.endDelta > 0 ? "text-[var(--positive)]" : "text-[var(--warning)]"}`}>{deltaText}</span>
          </>
        ) : null}
      </span>
      <span className="inline-flex items-center gap-1.5">
        {sculpt.undone !== null
          ? <button type="button" className={`${QUIET} text-[var(--fg)] hover:bg-[var(--surface-hover)]`} onClick={sculpt.reapply}>Reapply</button>
          : <button type="button" className={`${QUIET} text-[var(--fg)] hover:bg-[var(--surface-hover)]`} disabled={sculpt.session.last === null || sculpt.session.last === sculpt.session.start} onClick={sculpt.cancel}>Cancel</button>}
        <button type="button" className={`${QUIET} bg-[var(--fg)] text-[var(--surface)]`} onClick={sculpt.finish}>Done</button>
      </span>
    </div>
  );
}

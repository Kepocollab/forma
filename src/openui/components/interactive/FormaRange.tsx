import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clamp } from "../../format";
import { applyMagneticDetent, computeFineRatio, normalizeRangeMarks, snapRatioToDomain, type FormaRangeMark } from "./formaRangeMath";

export type { FormaRangeMark, FormaRangeMarkKind } from "./formaRangeMath";

export interface FormaRangeProps {
  min: number; max: number; step: number; value: number;
  ariaLabel: string; ariaValuetext?: string; disabled?: boolean;
  defaultValue?: number; marks?: readonly FormaRangeMark[];
  previewValue?: number | null; marksDimmed?: boolean;
  onChange: (value: number) => void;
}

const SETTLE_CLEAR_MS = 160;

/**
 * Hold-to-Lens pro-instrument slider: 240Hz coalesced direct-DOM tracking (zero
 * setState/layout reads per move), Shift-drag 5x fine-tuning, double-click / Alt+click
 * baseline reset, and scented track detents (origin, target, tipping points).
 */
export const FormaRange = memo(function FormaRange({
  min, max, step, value, ariaLabel, ariaValuetext, disabled, defaultValue, marks, previewValue, marksDimmed = false, onChange,
}: FormaRangeProps) {
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
  const [fineActive, setFineActive] = useState(false);
  const [detentActive, setDetentActive] = useState(false);
  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  const previewRatio =
    typeof previewValue === "number" && Number.isFinite(previewValue) && max > min && Math.abs(previewValue - value) >= Math.max(step * 0.4, 1)
      ? clamp((previewValue - min) / (max - min), 0, 1)
      : null;
  const normalizedMarks = useMemo(
    () => normalizeRangeMarks(min, max, marks, defaultValue, value, step),
    [min, max, marks, defaultValue, value, step],
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const carrierRef = useRef<HTMLDivElement | null>(null);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const continuousRef = useRef<number | null>(null);
  const settleTargetRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const settlingRef = useRef(false);
  const fineAnchorRef = useRef<{ clientX: number; ratio: number } | null>(null);
  const suppressNativeRef = useRef(false);
  const lastEmittedRef = useRef(value);
  lastEmittedRef.current = value;

  const live = useRef({ min, max, step, ratio, disabled: disabled ?? false, defaultValue, marks: normalizedMarks, onChange });
  live.current = { min, max, step, ratio, disabled: disabled ?? false, defaultValue, marks: normalizedMarks, onChange };

  const writeVisual = (r: number) => {
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${r})`;
    if (carrierRef.current) carrierRef.current.style.transform = `translate3d(${r * 100}%, 0, 0)`;
  };
  const clearSettleTimer = () => {
    if (settleTimerRef.current !== null) { window.clearTimeout(settleTimerRef.current); settleTimerRef.current = null; }
  };
  const enableSettling = () => { settlingRef.current = true; setSettling(true); };
  const emitDomain = (next: number) => {
    if (next === lastEmittedRef.current) return;
    lastEmittedRef.current = next;
    live.current.onChange(next);
  };

  const snappedRatioFromInput = (): number => {
    const { min: lo, max: hi, ratio: curRatio } = live.current;
    if (hi <= lo) return 0;
    if (suppressNativeRef.current) return clamp((lastEmittedRef.current - lo) / (hi - lo), 0, 1);
    const raw = inputRef.current ? Number(inputRef.current.value) : Number.NaN;
    const base = Number.isFinite(raw) ? raw : lo + curRatio * (hi - lo);
    return clamp((base - lo) / (hi - lo), 0, 1);
  };

  const endDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    fineAnchorRef.current = null;
    setFineActive(false);
    setDetentActive(false);
    settleTargetRef.current = snappedRatioFromInput();
    suppressNativeRef.current = false;
    enableSettling();
    setDragging(false);
  };

  const resetToDefault = () => {
    const { disabled: off, defaultValue: origin, min: lo, max: hi } = live.current;
    if (off || origin === undefined || !Number.isFinite(origin)) return;
    const clamped = clamp(origin, lo, hi);
    clearSettleTimer();
    continuousRef.current = null;
    settleTargetRef.current = hi > lo ? (clamped - lo) / (hi - lo) : 0;
    enableSettling();
    emitDomain(clamped);
  };

  const processPointer = (clientX: number, shiftKey: boolean) => {
    const { disabled: off, min: lo, max: hi, step: st, ratio: curRatio, marks: activeMarks } = live.current;
    if (!draggingRef.current || off) return;
    const rect = rectRef.current;
    if (!rect || rect.width <= 0) return;
    if (settlingRef.current) { settlingRef.current = false; setSettling(false); }
    if (shiftKey) {
      if (!fineAnchorRef.current) {
        fineAnchorRef.current = { clientX, ratio: continuousRef.current ?? curRatio };
        suppressNativeRef.current = true;
        setFineActive(true);
      }
      const nextRatio = computeFineRatio(fineAnchorRef.current.ratio, fineAnchorRef.current.clientX, clientX, rect.width);
      continuousRef.current = nextRatio;
      writeVisual(nextRatio);
      emitDomain(snapRatioToDomain(nextRatio, lo, hi, st, true));
      return;
    }
    if (fineAnchorRef.current) { fineAnchorRef.current = null; suppressNativeRef.current = false; setFineActive(false); }
    const rawRatio = clamp((clientX - rect.left) / rect.width, 0, 1);
    const detented = applyMagneticDetent(rawRatio, activeMarks);
    continuousRef.current = detented.ratio;
    writeVisual(detented.ratio);
    if (detented.snappedMark) {
      if (!detentActive) setDetentActive(true);
      suppressNativeRef.current = true;
      emitDomain(snapRatioToDomain(detented.ratio, lo, hi, st, false));
    } else {
      if (detentActive) setDetentActive(false);
      suppressNativeRef.current = false;
    }
  };

  const handlePointerEvent = (event: PointerEvent | React.PointerEvent<HTMLInputElement>) => {
    const native = "nativeEvent" in event ? event.nativeEvent : event;
    const coalesced = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : null;
    const latest = coalesced && coalesced.length > 0 ? coalesced[coalesced.length - 1]! : native;
    processPointer(latest.clientX, latest.shiftKey);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLInputElement>) => {
    if (live.current.disabled) return;
    if (event.altKey && live.current.defaultValue !== undefined) { event.preventDefault(); resetToDefault(); return; }
    clearSettleTimer();
    const source = carrierRef.current?.parentElement ?? trackRef.current ?? inputRef.current;
    if (source) { const rect = source.getBoundingClientRect(); rectRef.current = { left: rect.left, width: rect.width }; }
    continuousRef.current = null; settleTargetRef.current = null; fineAnchorRef.current = null; suppressNativeRef.current = false;
    draggingRef.current = true; setDragging(true); enableSettling();
  };

  const handleKeyDown = (key: string) => {
    if (live.current.disabled) return;
    const isArrow = key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
    if (!isArrow && key !== "Home" && key !== "End" && key !== "PageUp" && key !== "PageDown") return;
    clearSettleTimer(); continuousRef.current = null; settleTargetRef.current = null;
    if (isArrow) { draggingRef.current = true; setDragging(true); }
    enableSettling();
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: PointerEvent) => handlePointerEvent(event);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    window.addEventListener("blur", endDrag);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
      window.removeEventListener("blur", endDrag);
    };
  }, [dragging]);

  useLayoutEffect(() => {
    if (dragging && !settlingRef.current && continuousRef.current !== null) writeVisual(continuousRef.current);
  });

  useLayoutEffect(() => {
    if (dragging || !settling) return;
    if (settleTargetRef.current !== null) { writeVisual(settleTargetRef.current); settleTargetRef.current = null; }
    continuousRef.current = null;
    clearSettleTimer();
    settleTimerRef.current = window.setTimeout(() => { settleTimerRef.current = null; settlingRef.current = false; setSettling(false); }, SETTLE_CLEAR_MS);
    return () => { clearSettleTimer(); };
  }, [dragging, settling]);

  const prevValueRef = useRef(value);
  useEffect(() => {
    const prev = prevValueRef.current;
    prevValueRef.current = value;
    if (prev === value || draggingRef.current || settlingRef.current) return;
    clearSettleTimer(); continuousRef.current = null; settleTargetRef.current = null; enableSettling();
  }, [value]);

  useEffect(() => () => { clearSettleTimer(); }, []);

  return (
    <div
      className="forma-range-wrap"
      data-dragging={dragging ? "true" : "false"}
      data-settling={settling ? "true" : "false"}
      data-fine={fineActive ? "true" : "false"}
      data-detent={detentActive ? "true" : "false"}
      data-disabled={disabled ? "true" : "false"}
      data-testid="forma-range"
    >
      <input
        ref={inputRef}
        type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        aria-label={ariaLabel} aria-valuetext={ariaValuetext}
        onPointerDown={handlePointerDown} onPointerMove={handlePointerEvent}
        onPointerUp={endDrag} onPointerCancel={endDrag} onDoubleClick={resetToDefault}
        onKeyDown={(event) => handleKeyDown(event.key)} onKeyUp={endDrag} onBlur={endDrag}
        onChange={(event) => { if (!suppressNativeRef.current) emitDomain(Number(event.currentTarget.value)); }}
        className="forma-range-input"
      />
      <div aria-hidden="true" className="forma-range-visual">
        <div ref={trackRef} className="forma-range-track">
          <div ref={fillRef} className="forma-range-fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
        <div className="forma-range-rail">
          {normalizedMarks.map((mark, idx) => (
            <span
              key={`${mark.kind}-${idx}`}
              data-range-mark={mark.kind}
              data-dim={marksDimmed ? "true" : "false"}
              className="forma-range-mark"
              style={{ left: `${mark.ratio * 100}%` }}
            />
          ))}
          {previewRatio !== null ? (
            <span
              data-testid="forma-range-ghost"
              className="forma-range-ghost"
              style={{ transform: `translate3d(${previewRatio * 100}%, 0, 0)` }}
            >
              <span className="forma-range-ghost-ring" />
            </span>
          ) : null}
          <div ref={carrierRef} className="forma-range-carrier" style={{ transform: `translate3d(${ratio * 100}%, 0, 0)` }}>
            <span data-testid="forma-range-thumb" className="forma-range-thumb" />
          </div>
        </div>
      </div>
    </div>
  );
});

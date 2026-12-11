import { memo, useEffect, useState } from "react";
import { clamp } from "../../format";

export interface FormaRangeProps {
  min: number;
  max: number;
  step: number;
  value: number;
  ariaLabel: string;
  ariaValuetext?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/**
 * Hold-to-Lens slider: the thumb morphs into a rim-lit glass capsule while
 * held. Fill (scaleX) and thumb position (left) update synchronously with
 * zero transitions, so dragging tracks the pointer at 0 ms lag; only the
 * thumb shape transition is animated.
 */
export const FormaRange = memo(function FormaRange({
  min,
  max,
  step,
  value,
  ariaLabel,
  ariaValuetext,
  disabled,
  onChange,
}: FormaRangeProps) {
  const [dragging, setDragging] = useState(false);
  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  const half = dragging ? 20 : 9;

  // Safety: if the pointer is released outside the input, never stick stretched.
  useEffect(() => {
    if (!dragging) return;
    const release = () => setDragging(false);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("blur", release);
    };
  }, [dragging]);

  return (
    <div
      className="forma-range-wrap"
      data-dragging={dragging ? "true" : "false"}
      data-disabled={disabled ? "true" : "false"}
      data-testid="forma-range"
    >
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-valuetext={ariaValuetext}
        onPointerDown={() => {
          if (!disabled) setDragging(true);
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "ArrowDown") setDragging(true);
        }}
        onKeyUp={() => setDragging(false)}
        onBlur={() => setDragging(false)}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        className="forma-range-input"
      />
      <div aria-hidden="true" className="forma-range-visual">
        <div className="forma-range-track">
          <div className="forma-range-fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
        <span
          data-testid="forma-range-thumb"
          className="forma-range-thumb"
          style={{ left: `calc(${half}px + (100% - ${half * 2}px) * ${ratio})` }}
        />
      </div>
    </div>
  );
});

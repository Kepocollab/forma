/* Rotating SVG chore wheel dial (DOM-mutated drag target refs, zero per-frame React renders). */
import type { JSX, KeyboardEvent as ReactKeyboardEvent, MutableRefObject, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { clampWheelLabel, wheelArcPath, wheelSectorPath, wheelSpokesPath } from "./maisonHomeLogic";

export interface ChoreWheelSvgProps {
  readonly uid: string;
  readonly svgRef: RefObject<SVGSVGElement | null>;
  readonly innerRef: RefObject<SVGGElement | null>;
  readonly nameRefs: MutableRefObject<(SVGTextElement | null)[]>;
  readonly people: readonly string[];
  readonly chores: readonly string[];
  readonly steps: number;
  readonly rot: number;
  readonly count: number;
  readonly stepDeg: number;
  readonly arcHalfSpan: number;
  readonly maxChoreChars: number;
  readonly maxPersonChars: number;
  readonly doneSet: ReadonlySet<string>;
  readonly whenLabel: string;
  readonly fr: boolean;
  readonly onPointerDown: (e: ReactPointerEvent<SVGSVGElement>) => void;
  readonly onPointerMove: (e: ReactPointerEvent<SVGSVGElement>) => void;
  readonly onPointerUp: () => void;
  readonly onPointerCancel: () => void;
  readonly onLostPointerCapture: () => void;
  readonly onInnerKeyDown: (e: ReactKeyboardEvent<SVGGElement>) => void;
}

export function ChoreWheelSvg({
  uid, svgRef, innerRef, nameRefs, people, chores, steps, rot, count, stepDeg, arcHalfSpan,
  maxChoreChars, maxPersonChars, doneSet, whenLabel, fr, onPointerDown, onPointerMove,
  onPointerUp, onPointerCancel, onLostPointerCapture, onInnerKeyDown,
}: ChoreWheelSvgProps): JSX.Element {
  return (
    <div className="wh-wheel">
      <svg
        ref={svgRef}
        className="wh-svg"
        viewBox="0 0 220 220"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onLostPointerCapture}
      >
        <defs>
          <pattern id={`wh-h-${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" className="wh-hatch-l" />
          </pattern>
          {chores.map((_, i) => {
            const c = i * stepDeg;
            const rev = c > 90 && c < 270;
            return <path key={i} id={`wh-a-${uid}-${i}`} d={wheelArcPath(c, rev ? 92 : 84, rev, arcHalfSpan)} />;
          })}
        </defs>
        <circle className="wh-outer" cx="110" cy="110" r="104" data-sk />
        {chores.map((chore, i) => (
          <path key={`s-${i}`} className={`wh-done ${doneSet.has(`${steps}:${chore}`) ? "is-on" : ""}`} d={wheelSectorPath(i * stepDeg, stepDeg / 2)} fill={`url(#wh-h-${uid})`} />
        ))}
        <path className="wh-spokes" data-sk d={wheelSpokesPath(count, stepDeg, 70, 104, 0.5)} />
        {chores.map((chore, i) => (
          <text key={`c-${i}`} className="wh-chore"><textPath href={`#wh-a-${uid}-${i}`} startOffset="50%">{clampWheelLabel(chore, maxChoreChars)}</textPath></text>
        ))}
        <g
          ref={innerRef}
          className="wh-inner"
          tabIndex={0}
          role="slider"
          aria-label={fr ? "Rotation des corvées" : "Rotate chores"}
          aria-valuemin={0}
          aria-valuemax={count - 1}
          aria-valuenow={steps}
          aria-valuetext={whenLabel}
          style={{ transform: `rotate(${rot}deg)` }}
          onKeyDown={onInnerKeyDown}
        >
          <circle cx="110" cy="110" r="68" className="wh-disc" data-sk />
          <path className="wh-ispokes" d={wheelSpokesPath(count, stepDeg, 58, 66, 0.5)} />
          {people.map((person, i) => {
            const rad = (i * stepDeg * Math.PI) / 180;
            return (
              <text
                key={`p-${i}`}
                ref={(el) => { nameRefs.current[i] = el; }}
                className="wh-name"
                x={(110 + Math.sin(rad) * 39).toFixed(1)}
                y={(110 - Math.cos(rad) * 39).toFixed(1)}
                style={{ transform: `rotate(${-rot}deg)` }}
              >
                {clampWheelLabel(person, maxPersonChars)}
              </text>
            );
          })}
        </g>
        <circle className="wh-hub" cx="110" cy="110" r="9" />
      </svg>
    </div>
  );
}

import { useId, type JSX } from "react";

const STAR = "M0 -5.5 L1.4 -1.4 L5.5 0 L1.4 1.4 L0 5.5 L-1.4 1.4 L-5.5 0 L-1.4 -1.4 Z";
/** Snapping hand, drawn in a 40-unit box. */
const PALM = "M14 36 C8 32 8 24 12 20 L22 18 C27 18 29 22 28 27 C27 33 22 37 14 36 Z";
const SPIRAL = (x: number) => `M${x} 45 a1.2 1.2 0 0 1 2.4 0 a2.4 2.4 0 0 1 -4.8 0 a3.6 3.6 0 0 1 7.2 0 a4.8 4.8 0 0 1 -9.6 0`;

function PencilFilter({ id }: { id: string }): JSX.Element {
  return (
    <defs>
      <filter id={id} x="-25%" y="-25%" width="150%" height="150%">
        <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves={2} seed={1} result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale={1.9} />
      </filter>
    </defs>
  );
}

/**
 * The hand-drawn pencil companion split into GPU-composited HTML transform layers
 * (body, root, ring, nib, face, eyes, props). Local seed=1 pencil filters live strictly
 * on the two static-geometry SVGs (.trait-root-svg and .trait-ring-svg) — zero cross-SVG
 * url(#id) references and zero CPU filter invalidation on animated layers.
 */
export function TraitFigure(props: { uid?: string }): JSX.Element {
  const autoId = useId().replace(/:/g, "");
  const uid = props.uid ?? autoId;
  const fRoot = `trait-pencil-root-${uid}`;
  const fRing = `trait-pencil-ring-${uid}`;
  return (
    <span className="trait-stage" data-eyes="neutral" data-mouth="none" data-brows="none">
      <svg className="trait-svg trait-ground-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
        <path className="trait-ground trait-ink" pathLength={1} d="M10 120 H90" />
      </svg>
      <span className="trait-layer trait-root-layer">
        <svg className="trait-svg trait-root-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
          <PencilFilter id={fRoot} />
          <g className="trait-root" filter={`url(#${fRoot})`}>
            <circle className="trait-hit" cx="50" cy="50" r="62" />
            <circle className="trait-fill" cx="50" cy="50" r="43" />
          </g>
        </svg>
        <span className="trait-layer trait-ring-layer">
          <svg className="trait-svg trait-ring-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
            <PencilFilter id={fRing} />
            <circle className="trait-ring" cx="50" cy="50" r="43" pathLength={100} transform="rotate(-90 50 50)" filter={`url(#${fRing})`} />
          </svg>
        </span>
        <span className="trait-layer trait-nib">
          <svg className="trait-svg trait-nib-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
            <circle className="trait-amber-fill" cx="50" cy="7" r="3.3" />
          </svg>
        </span>
        <span className="trait-layer trait-face-layer">
          <svg className="trait-svg trait-face-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
            <g className="trait-face">
              <path className="b b-raise trait-ink" d="M54 31 q6 -5 12 -1" />
              <path className="b b-focus trait-ink" d="M35 33 l9 2.2" /><path className="b b-focus trait-ink" d="M65 33 l-9 2.2" />
              <path className="b b-worried trait-ink" d="M34 35 l10 -4" /><path className="b b-worried trait-ink" d="M66 35 l-10 -4" />
              <path className="m m-smile trait-ink" pathLength={1} d="M43 62 q7 6 14 0" />
              <path className="m m-grin trait-ink" pathLength={1} d="M39 60 h22 q-1 12 -11 12 q-10 0 -11 -12 z" />
              <circle className="m m-o trait-ink" pathLength={1} cx="50" cy="64" r="3.4" />
              <circle className="m m-bigo trait-ink" pathLength={1} cx="50" cy="64" r="5.8" />
              <path className="m m-hmm trait-ink" pathLength={1} d="M46 64 q3 -3 6 0 t6 0" />
              <path className="m m-flat trait-ink" pathLength={1} d="M45 64 h10" />
              <path className="m m-tongue trait-ink" pathLength={1} d="M41 61 q9 6 17 0" />
              <path className="m m-tongue trait-ink" pathLength={1} d="M52 64 q0 6 4 5.5 q3 -.5 1.5 -6" />
              <path className="m m-smirk trait-ink" pathLength={1} d="M44 64 q8 3 13 -3" />
              <path className="m m-wavy trait-ink" pathLength={1} d="M39 64 q2.75 -3 5.5 0 t5.5 0 t5.5 0 t5.5 0" />
            </g>
          </svg>
          <span className="trait-layer trait-eyes-layer">
            <svg className="trait-svg trait-eyes-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
              <g className="trait-eyes">
                <path className="e e-neutral trait-ink" d="M41 39 v13" /><path className="e e-neutral e-r trait-ink" d="M59 39 v13" />
                <circle className="e e-wide trait-ink" cx="41" cy="45" r="4.6" /><circle className="e e-wide trait-ink" cx="59" cy="45" r="4.6" />
                <path className="e e-happy trait-ink" d="M35 48 q6 -9 12 0" /><path className="e e-happy trait-ink" d="M53 48 q6 -9 12 0" />
                <path className="e e-squeeze trait-ink" d="M36 40 l8 5 l-8 5" /><path className="e e-squeeze trait-ink" d="M64 40 l-8 5 l8 5" />
                <path className="e e-spiral trait-ink" d={SPIRAL(41)} /><path className="e e-spiral trait-ink" d={SPIRAL(59)} />
              </g>
              <g className="trait-slot-eyes" />
            </svg>
          </span>
        </span>
        <span className="trait-layer trait-head-layer">
          <svg className="trait-svg trait-head-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
            <g className="trait-slot-head" />
          </svg>
        </span>
        <span className="trait-layer trait-hand-layer">
          <svg className="trait-svg trait-hand-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
            <g className="trait-slot-hand" />
          </svg>
        </span>
        <span className="trait-layer trait-nib-overlay">
          <svg className="trait-svg trait-nib-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
            <g className="draw-nib" data-active="false" transform="translate(50 7)">
              <circle className="draw-nib-ring" cx="0" cy="0" r="6" />
              <circle className="trait-amber-fill" cx="0" cy="0" r="3.4" />
            </g>
          </svg>
        </span>
      </span>
      <span className="trait-layer trait-props-layer">
        <svg className="trait-svg trait-props-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
          <g className="trait-props">
            <g className="p-dots">
              <circle className="p-dot trait-amber-fill" cx="88" cy="20" r="2.6" />
              <circle className="p-dot trait-amber-fill" cx="97" cy="8" r="3.5" />
              <circle className="p-dot trait-amber-fill" cx="108" cy="-6" r="4.6" />
            </g>
            <path className="p-check trait-amber" pathLength={1} d="M82 20 l8 9 l16 -21" />
            <g className="p-sparks trait-amber">
              <path pathLength={1} d="M16 12 l-8 -8" /><path pathLength={1} d="M33 1 l-2 -11" /><path pathLength={1} d="M2 30 l-11 -3" />
            </g>
            <g className="p-scribble trait-amber">
              <path pathLength={1} d="M88 76 q3 -4 6 0 t6 0" /><path pathLength={1} d="M86 86 q4 -4 8 0 t8 0" />
            </g>
            <g className="p-comp trait-ink">
              <path pathLength={1} d="M98 2 L89 11" /><path pathLength={1} d="M2 2 L11 11" /><path pathLength={1} d="M2 98 L11 89" />
              <path pathLength={1} d="M98 98 L89 89" /><path pathLength={1} d="M120 50 H107" /><path pathLength={1} d="M-20 50 H-7" />
            </g>
            <g className="p-burst trait-amber">
              <path pathLength={1} d="M50 -6 V-18" /><path pathLength={1} d="M90 10 L99 1" /><path pathLength={1} d="M106 50 H118" />
              <path pathLength={1} d="M90 90 L99 99" /><path pathLength={1} d="M50 106 V118" /><path pathLength={1} d="M10 90 L1 99" />
              <path pathLength={1} d="M-6 50 H-18" /><path pathLength={1} d="M10 10 L1 1" />
            </g>
            <g className="p-dust trait-amber">
              <path pathLength={1} d="M6 81 l-10 -6" /><path pathLength={1} d="M4 90 l-12 0" />
              <path pathLength={1} d="M94 81 l10 -6" /><path pathLength={1} d="M96 90 l12 0" />
            </g>
            <g className="p-arcs trait-ink">
              <path d="M32 1 A52 52 0 0 1 83 10" /><path d="M101 59 A52 52 0 0 1 68 99" /><path d="M17 90 A52 52 0 0 1 -1 41" />
            </g>
            <path className="p-star trait-amber-fill" d={STAR} />
            <path className="p-star trait-amber-fill" d={STAR} />
            <path className="p-star trait-amber-fill" d={STAR} />
            <g transform="translate(84 -26) scale(.9)"><g className="t-hand">
              <g className="t-hand-a">
                <path className="t-hand-palm trait-ink" d={PALM} /><path className="trait-ink" d="M13 21 C11 15 14 10 18 9" />
                <path className="trait-ink" d="M22 18 C25 13 22 9 18 9" /><path className="trait-ink" d="M26 20 q4 -2 4 2" />
              </g>
              <g className="t-hand-b">
                <path className="t-hand-palm trait-ink" d={PALM} /><path className="trait-ink" d="M13 21 C12 14 13 8 15 4" />
                <path className="trait-ink" d="M22 18 C29 17 31 23 27 27" />
              </g>
            </g></g>
          </g>
        </svg>
        <span className="trait-layer trait-sweat-layer">
          <svg className="trait-svg trait-sweat-svg" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
            <path className="p-sweat trait-ink" d="M90 14 q6 8 0 12 q-6 -4 0 -12 z" />
          </svg>
        </span>
      </span>
    </span>
  );
}

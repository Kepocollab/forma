import { forwardRef, type CSSProperties, type JSX } from "react";
import { SHIRO_HEAD } from "./phenixField";
import type { TraitColors } from "./phenixRaster";

export interface PhenixBox { left: number; top: number; size: number; }

const COPY = {
  fr: { title: "Le Trait renaît de ses cendres", note: "redessiné à la main, Shiro d’OpenUI approuve" },
  en: { title: "Trait rises from its ashes", note: "redrawn by hand, OpenUI’s Shiro approves" },
} as const;

const EAR_L = "M-23 -15 C-34 -9 -37 7 -29 18 C-26 22 -21 21 -22 15";
const EAR_R = "M23 -15 C34 -9 37 7 29 18 C26 22 21 21 22 15";
const NOSE = "M-5 5 Q0 2.5 5 5 Q4.2 9.6 0 10.6 Q-4.2 9.6 -5 5 Z";

function Pencil({ id, seed, freq }: { id: string; seed: number; freq: number }): JSX.Element {
  return (
    <filter id={id} x="-25%" y="-25%" width="150%" height="150%">
      <feTurbulence type="fractalNoise" baseFrequency={freq} numOctaves={2} seed={seed} result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale={1.9} />
    </filter>
  );
}

/** Mini Shiro for the toast: OpenUI's dog mascot, sketched in Forma's pencil. */
function ShiroMark(): JSX.Element {
  return (
    <svg viewBox="-42 -34 84 66" aria-hidden="true" focusable="false">
      <path className="phx-ink phx-fill" strokeWidth={3.4} d={SHIRO_HEAD} />
      <path className="phx-ink" strokeWidth={3.4} d={EAR_L} /><path className="phx-ink" strokeWidth={3.4} d={EAR_R} />
      <ellipse className="phx-inkf" cx={-10} cy={-3} rx={3} ry={3.6} /><ellipse className="phx-inkf" cx={10} cy={-3} rx={3} ry={3.6} />
      <path className="phx-inkf" d={NOSE} />
    </svg>
  );
}

/**
 * The Phénix stage: a copy of the Trait over the real one (redrawn stroke by stroke),
 * the WebGL burn canvas, a full-screen particle canvas, Shiro and the drawing hand.
 */
export const PhenixLayer = forwardRef<HTMLDivElement, { box: PhenixBox; colors: TraitColors; uid: string; lang: "fr" | "en" }>(
  function PhenixLayer({ box, colors, uid, lang }, ref): JSX.Element {
    const pencil = `phx-pencil-${uid}`, hand = `phx-hand-${uid}`, wouf = `phx-wouf-${uid}`, ground = `phx-ground-${uid}`;
    const vars = { "--phx-fg": colors.fg, "--phx-surface": colors.surface, "--phx-amber": colors.amber } as CSSProperties;
    const copy = COPY[lang];
    return (
      <div ref={ref} className="phx" style={vars} data-testid="phenix-egg">
        <div className="phx-dim" data-phx="dim" />
        <div className="phx-warm" data-phx="warm" />
        <div className="phx-box" style={{ left: box.left, top: box.top, width: box.size, height: box.size }}>
          <canvas className="phx-gl" data-phx="gl" />
          <svg data-phx="av" className="phx-av" viewBox="-70 -70 240 240" aria-hidden="true" focusable="false">
            <defs>
              <Pencil id={pencil} seed={1} freq={0.045} />
              <clipPath id={wouf}><rect data-phx="wouf-rect" x={26} y={-58} width={0} height={30} /></clipPath>
            </defs>
            <g data-phx="avatar" filter={`url(#${pencil})`}>
              <circle data-phx="fill" className="phx-fill" cx={50} cy={50} r={43} />
              <path data-phx="cons" className="phx-ink" strokeWidth={1.5} style={{ opacity: 0 }} d="M51 6.2 A44.6 44.6 0 1 1 48.6 95.3 A44.2 44.2 0 1 1 55.5 7.1" />
              <path data-phx="ring" className="phx-ink" strokeWidth={3.2} d="M50 7 A43 43 0 1 1 50 93 A43 43 0 1 1 50 7" />
              <g data-phx="eyes">
                <path data-phx="eye-l" className="phx-ink" strokeWidth={5.4} d="M41 39 v13" />
                <path data-phx="eye-r" className="phx-ink" strokeWidth={5.4} d="M59 39 v13" />
                <path data-phx="eye-wink" className="phx-ink" strokeWidth={3.8} style={{ opacity: 0 }} d="M53 48 q6 -9 12 0" />
                <circle data-phx="eye-lw" className="phx-ink" strokeWidth={3.2} style={{ opacity: 0 }} cx={41} cy={45} r={4.6} />
                <circle data-phx="eye-rw" className="phx-ink" strokeWidth={3.2} style={{ opacity: 0 }} cx={59} cy={45} r={4.6} />
              </g>
              <circle data-phx="mouth-o" className="phx-ink" strokeWidth={3.2} style={{ opacity: 0 }} cx={50} cy={64} r={5.8} />
              <path data-phx="sweat" className="phx-ink phx-fill" strokeWidth={2.4} style={{ opacity: 0 }} d="M90 14 q6 8 0 12 q-6 -4 0 -12 z" />
              <circle data-phx="nib" className="phx-amberf" cx={50} cy={7} r={3.3} />
              <g data-phx="burst" className="phx-amber" style={{ opacity: 0 }}>
                <path d="M50 -3 V-10" /><path d="M58 0 L63 -5" /><path d="M42 0 L37 -5" /><path d="M61 8 H68" /><path d="M39 8 H32" />
              </g>
            </g>
            <g data-phx="shiro" transform="translate(174 74) scale(.82)" style={{ opacity: 0 }}>
              <g filter={`url(#${pencil})`}>
                <path data-phx="s-head" className="phx-ink phx-fill" strokeWidth={2.8} d={SHIRO_HEAD} />
                <path data-phx="s-ear-l" className="phx-ink" strokeWidth={3} d={EAR_L} />
                <path data-phx="s-ear-r" className="phx-ink" strokeWidth={3} d={EAR_R} />
                <g data-phx="s-eyes">
                  <ellipse data-phx="s-eye-l" className="phx-inkf" cx={-10} cy={-3} rx={2.4} ry={3} />
                  <ellipse data-phx="s-eye-r" className="phx-inkf" cx={10} cy={-3} rx={2.4} ry={3} />
                </g>
                <path data-phx="s-nose" className="phx-ink" strokeWidth={2.4} d={NOSE} />
                <path data-phx="s-mouth" className="phx-ink" strokeWidth={2.6} d="M0 10.6 V14.5 M-8 13.5 Q-4 19.5 0 14.5 Q4 19.5 8 13.5" />
                <path data-phx="s-tongue" className="phx-tongue" d="M-3.2 16.6 Q0 25 3.2 16.6" />
              </g>
              <text className="phx-wouf" x={28} y={-36} clipPath={`url(#${wouf})`}>{lang === "fr" ? "wouf !" : "woof!"}</text>
            </g>
          </svg>
        </div>
        <canvas className="phx-fx" data-phx="fx" />
        <svg className="phx-hands" aria-hidden="true" focusable="false">
          <defs>
            <Pencil id={hand} seed={3} freq={0.05} />
            <clipPath id={ground}><rect data-phx="ground-rect" x={-9999} y={-9999} width={99999} height={99999} /></clipPath>
          </defs>
          <g clipPath={`url(#${ground})`}>
            <g data-phx="hand" className="phx-hand" style={{ opacity: 0 }}>
              <g filter={`url(#${hand})`}>
                <path className="phx-hs phx-wood" d="M3.4 -1.4 L15 -4.6 L15 4.6 L3.4 1.4 Z" />
                <path className="phx-inkf" d="M0 0 L3.8 -1.5 L3.8 1.5 Z" />
                <path className="phx-hs phx-body" d="M15 -4.6 H62 V4.6 H15 Z" />
                <path className="phx-line" d="M17 -1.5 H60" />
                <path className="phx-hs phx-ferrule" d="M62 -4.9 H68 V4.9 H62 Z" />
                <path className="phx-hs phx-eraser" d="M68 -4.6 H73 Q75.5 -4.6 75.5 -2 V2 Q75.5 4.6 73 4.6 H68 Z" />
                <path className="phx-palm" d="M19 -3 C17 -15 26 -25 38 -24 C49 -23 55 -13 52 -3 C50 4 43 8.5 34 7.5 C27 6.8 20.5 3 19 -3 Z" />
                <path className="phx-hs" fill="none" d="M24 3.5 C25 9.5 31 11.5 35.5 8.5" />
                <path className="phx-hs" fill="none" d="M17.5 -2.5 C20.5 -6 25 -6 27.5 -3.4" />
                <path className="phx-hs" fill="none" d="M37 -21.5 q3.5 3 1.2 7.5" /><path className="phx-hs" fill="none" d="M45 -19 q3.2 3 1.2 7" />
              </g>
            </g>
          </g>
        </svg>
        <div className="phx-toast" data-phx="toast" role="status" hidden>
          <ShiroMark />
          <span>{copy.title} <small>· {copy.note}</small></span>
        </div>
      </div>
    );
  },
);

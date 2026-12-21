// Playful "Tung Tung Tung Sahur" viral internet meme easter egg homage (visual animation only; see CREDITS.md).
import { useLayoutEffect, useRef, type JSX } from "react";
import { clamp, lerp, type MemeStageBox } from "./memeMath";
import { applyTungFrame, TUNG_CALLOUT_POS } from "./tungFrame";
import { INITIAL_TUNG_CIRCLE_D, TUNG_DUR, TUNG_REDUCED_MS, TUNG_REDUCED_T } from "./tungGeometry";
import { TUNG_LIMB_PATHS, TUNG_RAYS, TUNG_SPARK_SLOTS, TUNG_WOOD_SHADE } from "./tungPaths";

export interface TungStageProps {
  readonly box: MemeStageBox;
  readonly uid: string;
  readonly reduced: boolean;
  readonly onComplete: () => void;
}

const CRACK_PATHS = [
  "M260 268 L234 272 L214 267",
  "M340 268 L368 272 L390 265",
  "M280 274 L266 284 L249 287",
  "M320 274 L336 284 L356 286",
  "M240 271 L226 279",
  "M362 271 L376 280",
] as const;

export function TungStage({ box, uid, reduced, onComplete }: TungStageProps): JSX.Element {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const initBoxRef = useRef(box);
  const boxRef = useRef(box);
  boxRef.current = box;
  const doneRef = useRef(onComplete);
  doneRef.current = onComplete;

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const els = new Map<string, SVGElement>();
    svg.querySelectorAll<SVGElement>("[data-t]").forEach((el) => { const k = el.getAttribute("data-t"); if (k) els.set(k, el); });
    const sparks = Array.from(svg.querySelectorAll<SVGElement>("[data-tspark]"));
    if (reduced) {
      applyTungFrame(els, sparks, TUNG_REDUCED_T, boxRef.current, true, 0, 0);
      const timer = window.setTimeout(() => doneRef.current(), TUNG_REDUCED_MS);
      return () => window.clearTimeout(timer);
    }
    let gx = 0, gy = 0, tgx = 0, tgy = 0;
    const onMove = (e: PointerEvent): void => {
      const r = svg.getBoundingClientRect();
      if (!r.width || !r.height) return;
      tgx = clamp((e.clientX - (r.left + r.width * 0.5)) / (r.width * 0.45), -1, 1);
      tgy = clamp((e.clientY - (r.top + r.height * 0.38)) / (r.height * 0.45), -1, 1);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    let raf = 0, start = 0, prev = 0, finished = false;
    applyTungFrame(els, sparks, 0, boxRef.current, false, 0, 0);
    const tick = (now: number): void => {
      if (!start) { start = now; prev = now; }
      const dt = Math.min((now - prev) / 1000, 0.05);
      prev = now;
      const a = 1 - Math.exp(-dt * 15);
      gx = lerp(gx, tgx, a); gy = lerp(gy, tgy, a);
      const t = Math.min(TUNG_DUR, (now - start) / 1000);
      applyTungFrame(els, sparks, t, boxRef.current, false, gx, gy);
      if (t >= TUNG_DUR) { if (!finished) { finished = true; doneRef.current(); } return; }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => { window.cancelAnimationFrame(raf); window.removeEventListener("pointermove", onMove); };
  }, [reduced]);

  const penId = `${uid}-pen-tung`, vigId = `${uid}-vig-tung`, woodId = `${uid}-wood-tung`;
  const batId = `${uid}-bat-tung`, maskId = `${uid}-rmask-tung`, mGradId = `${uid}-rmg-tung`;
  const initBox = initBoxRef.current;
  const initScale = reduced ? 0.94 : initBox.startScale;
  const initHero = `translate(${(initBox.heroOriginX + (reduced ? 0 : initBox.shiftX)).toFixed(2)} ${(reduced ? 152 : initBox.heroOriginY + initBox.shiftY).toFixed(2)}) scale(${initScale.toFixed(4)}) translate(-50 -50)`;

  return (
    <div className="tm-stage" data-testid="trait-meme-tung" data-hero-diameter={Math.round(box.heroDiameterPx * box.startScale)}
      data-stage-width={Math.round(box.width)} data-stage-height={Math.round(box.height)}
      style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }}>
      <svg ref={svgRef} className="tm-stage-svg" viewBox="0 0 600 375" role="img" aria-label="Trait se sculpte en Tung Tung Tung Sahur">
        <defs>
          <filter id={penId} x="-25%" y="-25%" width="150%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.042" numOctaves={2} seed={1} result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale={1.7} /></filter>
          <radialGradient id={vigId} cx="50%" cy="46%" r="48%"><stop offset="0%" stopColor="var(--tm-chad-vignette)" /><stop offset="68%" stopColor="var(--tm-chad-vignette)" stopOpacity="0.32" /><stop offset="100%" stopColor="transparent" stopOpacity="0" /></radialGradient>
          <radialGradient id={mGradId} cx="50%" cy="46%" r="46%"><stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" /><stop offset="76%" stopColor="#FFFFFF" stopOpacity="0.85" /><stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" /></radialGradient>
          <mask id={maskId}><rect x="0" y="0" width="600" height="375" fill={`url(#${mGradId})`} /></mask>
          <linearGradient id={woodId} x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stopColor="#D9C19E" /><stop offset="22%" stopColor="#F1E2C6" /><stop offset="56%" stopColor="#FBF3E4" /><stop offset="84%" stopColor="#EBDBBC" /><stop offset="100%" stopColor="#CFB58E" /></linearGradient>
          <linearGradient id={batId} x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#FBF3E3" /><stop offset="55%" stopColor="#ECDBBC" /><stop offset="100%" stopColor="#C9AC83" /></linearGradient>
        </defs>
        <rect data-t="vignette" x="0" y="0" width="600" height="375" fill={`url(#${vigId})`} opacity="0" />
        <g data-t="cam">
          <g mask={`url(#${maskId})`}><g data-t="rays" filter={`url(#${penId})`} opacity="0">{TUNG_RAYS.map((r, i) => <path key={i} d={r.d} className={r.cls} strokeWidth={r.sw} opacity={r.op} />)}</g></g>
          <g filter={`url(#${penId})`}>
            <g data-t="castShadow" opacity="0"><ellipse cx="300" cy="268" rx="58" ry="8.5" fill="var(--tm-tung-shadow)" /><path className="tm-ink" strokeWidth="1.3" opacity="0.34" d="M256 270 l12 -3 M274 272 l16 -4 M294 273 l18 -4 M316 272 l16 -4 M336 270 l12 -3" /></g>
            <g data-t="floorCracks" className="tm-ink" strokeWidth="1.9" opacity="0">{CRACK_PATHS.map((d, i) => <path key={i} data-t={`cr${i}`} pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={d} />)}</g>
          </g>
          <g filter={`url(#${penId})`}>
            <g data-t="wavesL" opacity="0"><path className="tm-amber" strokeWidth="3.0" d="M224 138 Q204 176 224 214" /><path className="tm-ink" strokeWidth="2.3" d="M204 122 Q178 176 204 230" /><path className="tm-amber" strokeWidth="1.8" d="M184 108 Q152 176 184 244" /></g>
            <g data-t="wavesR" opacity="0"><path className="tm-amber" strokeWidth="3.0" d="M384 138 Q404 176 384 214" /><path className="tm-ink" strokeWidth="2.3" d="M404 122 Q430 176 404 230" /><path className="tm-amber" strokeWidth="1.8" d="M424 108 Q456 176 424 244" /></g>
          </g>
          <g data-t="hero" transform={initHero}>
            <path data-t="echo1" className="tm-steel" d="" strokeWidth="2.3" opacity="0" />
            <path data-t="echo2" className="tm-amber" d="" strokeWidth="1.7" opacity="0" />
            <g filter={`url(#${penId})`}>
              <path data-t="legLFill" fill="var(--tm-wood-limb)" opacity="0" d={TUNG_LIMB_PATHS.legLFill} /><path data-t="footLFill" fill="var(--tm-wood-limb)" opacity="0" d={TUNG_LIMB_PATHS.footLFill} />
              <path data-t="legLS" className="tm-trait-ink" strokeWidth="2.8" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={TUNG_LIMB_PATHS.legLS} />
              <path data-t="legLH" className="tm-wood" strokeWidth="1.2" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M31 124 l5 2 M31 131 l5 2 M31 146 l5 1 M15 168 l12 0" />
              <path data-t="legRFill" fill="var(--tm-wood-limb)" opacity="0" d={TUNG_LIMB_PATHS.legRFill} /><path data-t="footRFill" fill="var(--tm-wood-limb)" opacity="0" d={TUNG_LIMB_PATHS.footRFill} />
              <path data-t="legRS" className="tm-trait-ink" strokeWidth="2.8" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={TUNG_LIMB_PATHS.legRS} />
              <path data-t="legRH" className="tm-wood" strokeWidth="1.2" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M69 124 l-5 2 M69 131 l-5 2 M69 146 l-5 1 M85 168 l-12 0" />
            </g>
            <g data-t="armLeft" filter={`url(#${penId})`}>
              <path data-t="armLFill" fill="var(--tm-wood-limb)" opacity="0" d={TUNG_LIMB_PATHS.armLFill} /><path data-t="handLFill" fill="var(--tm-wood-limb)" opacity="0" d={TUNG_LIMB_PATHS.handLFill} />
              <path data-t="armLS" className="tm-trait-ink" strokeWidth="2.7" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={TUNG_LIMB_PATHS.armLS} />
              <path data-t="handLS" className="tm-trait-ink" strokeWidth="2.5" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={TUNG_LIMB_PATHS.handLS} />
              <path data-t="armLH" className="tm-wood" strokeWidth="1.2" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M11 45 l4 4 M6 53 l4 3 M1 64 l5 2" />
            </g>
            <g filter={`url(#${penId})`}>
              <path data-t="bodyWhite" className="tm-trait-fill" d={INITIAL_TUNG_CIRCLE_D} /><path data-t="bodyWood" fill={`url(#${woodId})`} opacity="0" d={INITIAL_TUNG_CIRCLE_D} />
              <path data-t="shadeL" fill="var(--tm-wood-shade)" opacity="0" d={TUNG_WOOD_SHADE.shadeL} /><path data-t="shadeR" fill="var(--tm-wood-shade)" opacity="0" d={TUNG_WOOD_SHADE.shadeR} />
              <path data-t="shadeRimUnder" fill="var(--tm-wood-shade-deep)" opacity="0" d={TUNG_WOOD_SHADE.shadeRimUnder} /><path data-t="shadeBase" fill="var(--tm-wood-shade-deep)" opacity="0" d={TUNG_WOOD_SHADE.shadeBase} />
              <path data-t="woodHi" fill="var(--tm-wood-hi)" opacity="0" d={TUNG_WOOD_SHADE.woodHi} /><path data-t="topRimFill" fill="var(--tm-wood-rim)" opacity="0" d={TUNG_WOOD_SHADE.topRimFill} />
              <path data-t="rimTop" className="tm-trait-ink" strokeWidth="2.4" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M20 -46 Q50 -31 80 -46" />
              <path data-t="rimRing1" className="tm-wood" strokeWidth="1.3" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M28 -47 Q50 -38 72 -47 M32 -50 Q50 -56 68 -50" />
              <path data-t="rimRing2" className="tm-wood" strokeWidth="1.2" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M39 -48 Q50 -43 61 -48 M44 -50 Q50 -52 56 -50" />
              <path data-t="rimBot" className="tm-wood" strokeWidth="1.5" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M23 106 Q50 117 77 106" />
              <path data-t="slitFill" fill="var(--tm-wood-shade-deep)" opacity="0" d={TUNG_WOOD_SHADE.slit} />
              <path data-t="slitOut" className="tm-trait-ink" strokeWidth="2.4" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={TUNG_WOOD_SHADE.slit} />
              <path data-t="slitBev" className="tm-wood" strokeWidth="1.3" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M49.5 63 L49.5 97 M47.2 67 l4.6 1 M47.2 93 l4.6 1" />
              <path data-t="grainL1" className="tm-wood" strokeWidth="1.4" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M28 -34 C25 4, 30 48, 27 103" />
              <path data-t="grainL2" className="tm-wood" strokeWidth="1.2" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M35 -32 C34 -16, 36 -8, 34 2 M35 65 C33 81, 36 93, 34 107" />
              <path data-t="grainR1" className="tm-wood" strokeWidth="1.4" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M72 -34 C75 0, 68 38, 73 71 C74 85, 71 95, 70 105" />
              <path data-t="grainKnot" className="tm-wood" strokeWidth="1.3" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M65 75 C67 70, 73 73, 69 79 C66 82, 63 78, 65 75" />
              <path data-t="grainR2" className="tm-wood" strokeWidth="1.2" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M64 -32 C66 -18, 63 -8, 65 3 M63 87 C62 95, 64 101, 62 109" />
              <g data-t="woodHatch" className="tm-trait-ink" strokeWidth="1.15" opacity="0"><path opacity="0.44" d="M20 -24 l8 3 M20 -16 l9 3 M19 -8 l8 3 M19 63 l9 3 M19 71 l10 3 M20 79 l9 3 M20 87 l9 3 M21 95 l8 3 M80 -20 l-7 3 M81 67 l-7 3 M80 76 l-7 3 M80 85 l-7 3 M27 109 l5 5 M35 112 l5 5 M64 112 l-5 5 M72 109 l-5 5" /></g>
              <path data-t="bodyStroke" className="tm-trait-ink" strokeWidth="3.2" d={INITIAL_TUNG_CIRCLE_D} />
            </g>
            <g filter={`url(#${penId})`}>
              <g data-t="eyesNeutral"><path className="tm-trait-ink" d="M41 39 v13 M59 39 v13" strokeWidth="5.4" /></g>
              <g data-t="eyesWide" opacity="0"><circle className="tm-trait-ink" cx="41" cy="45" r="4.8" strokeWidth="3.0" /><circle className="tm-trait-ink" cx="59" cy="45" r="4.8" strokeWidth="3.0" /></g>
              <path data-t="browRaise" className="tm-trait-ink" d="M54 30 q6 -5 12 -1" strokeWidth="2.8" opacity="0" />
              <circle data-t="mouthO" className="tm-trait-ink" cx="50" cy="63" r="3.4" strokeWidth="2.6" opacity="0" />
              <path data-t="smile" className="tm-trait-ink" d="M43 62 q7 6 14 0" strokeWidth="3.0" pathLength={1} strokeDasharray="1" strokeDashoffset="1" opacity="0" />
              <g data-t="sahurFace" opacity="0">
                <path data-t="sBrowL" className="tm-trait-ink" strokeWidth="3.3" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M27 -17 Q37 -20 46 -16.5" />
                <path data-t="sBrowR" className="tm-trait-ink" strokeWidth="3.3" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M54 -16.5 Q63 -20 73 -17" />
                <g data-t="sEyesOpen">
                  <ellipse cx="37" cy="-2" rx="9.3" ry="10.6" fill="#FFFFFF" stroke="var(--tm-trait-ink)" strokeWidth="2.8" /><ellipse cx="63" cy="-2" rx="9.3" ry="10.6" fill="#FFFFFF" stroke="var(--tm-trait-ink)" strokeWidth="2.8" />
                  <g data-t="sIrises"><circle cx="37" cy="-2" r="3.5" fill="var(--tm-trait-ink)" /><circle cx="63" cy="-2" r="3.5" fill="var(--tm-trait-ink)" /><circle cx="38.2" cy="-3.2" r="1.1" fill="#FFFFFF" /><circle cx="64.2" cy="-3.2" r="1.1" fill="#FFFFFF" /></g>
                  <path className="tm-trait-ink" strokeWidth="1.45" opacity="0.6" d="M28.5 10.5 Q37 14 45.5 10.5 M54.5 10.5 Q63 14 71.5 10.5" />
                  <path className="tm-wood" strokeWidth="1.0" opacity="0.58" d="M32 12.5 l1.5 2.4 M37 13.5 v2.6 M42 12.5 l-1.5 2.4 M58 12.5 l1.5 2.4 M63 13.5 v2.6 M68 12.5 l-1.5 2.4" />
                </g>
                <g data-t="sEyesImp" opacity="0"><path className="tm-trait-ink" strokeWidth="3.2" d="M28 -7 L45 -2 L28 4 M72 -7 L55 -2 L72 4" /></g>
                <path fill="var(--tm-wood-shade)" opacity="0.7" d="M50 5 L46.5 26 Q50 29 53.5 26 L52 11 Z" />
                <path data-t="sNose" className="tm-trait-ink" strokeWidth="2.4" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M50 5 L47 25 C46.8 28.2, 53.8 28.8, 54.8 25.2" />
                <path data-t="sNostril" className="tm-trait-ink" strokeWidth="1.6" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M48.2 26.6 q1.4 1.2 2.8 0.4" />
                <g data-t="sMouthCalm">
                  <path data-t="sMouthLine" className="tm-trait-ink" strokeWidth="2.8" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M38.5 39.5 Q50 37.6 61.5 39.5" />
                  <path data-t="sMouthLip" className="tm-trait-ink" strokeWidth="1.7" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M44 43.8 Q50 45.4 56 43.8" />
                </g>
                <g data-t="sMouthShout" opacity="0"><path fill="var(--tm-trait-ink)" fillOpacity="0.88" stroke="var(--tm-trait-ink)" strokeWidth="2.4" d="M40 36.5 Q50 34.5 60 36.5 C61.5 42, 58 49, 50 49 C42 49, 38.5 42, 40 36.5 Z" /><path d="M43 37.6 H57" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" /></g>
              </g>
            </g>
            <g data-t="batSmear" filter={`url(#${penId})`} opacity="0">
              <path fill="var(--tm-tung-smear)" d="M96 62 C138 22, 162 -36, 136 -86 C118 -96, 86 -78, 70 -44 C84 -10, 88 26, 96 62 Z" />
              <path className="tm-amber" strokeWidth="3.0" d="M142 -78 C154 -34, 136 16, 98 48" /><path className="tm-ink" strokeWidth="2.3" d="M122 -74 C134 -34, 118 8, 86 38" />
            </g>
            <g data-t="armRight" filter={`url(#${penId})`}>
              <path data-t="armRFill" fill="var(--tm-wood-limb)" opacity="0" d={TUNG_LIMB_PATHS.armRFill} />
              <path data-t="armRS" className="tm-trait-ink" strokeWidth="2.7" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={TUNG_LIMB_PATHS.armRS} />
              <path data-t="armRH" className="tm-wood" strokeWidth="1.2" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M86 40 l-2 6 M93 44 l-3 6 M100 50 l-3 5" />
              <g data-t="batPivot">
                <path data-t="batFill" fill={`url(#${batId})`} opacity="0" d={TUNG_LIMB_PATHS.batBody} /><path data-t="batShade" fill="var(--tm-wood-shade)" opacity="0" d={TUNG_LIMB_PATHS.batShade} />
                <path data-t="batOut" className="tm-trait-ink" strokeWidth="2.9" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={TUNG_LIMB_PATHS.batBody} />
                <path data-t="batGrain" className="tm-wood" strokeWidth="1.3" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M123 -24 C120 -6, 116 14, 113 38 M117 -14 C115 2, 113 18, 111 34" />
                <path data-t="batHatch" className="tm-trait-ink" strokeWidth="1.1" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M131 -16 l-6 2 M130 -8 l-6 2 M128 0 l-6 2 M125 8 l-5 2" />
                <path data-t="batGrip" className="tm-amber" strokeWidth="1.7" opacity="0" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M105 69 L113 71 M106 54 L115 56 M107 48 L116 50" />
                <path data-t="handRFill" fill="var(--tm-wood-limb)" opacity="0" d={TUNG_LIMB_PATHS.handRFill} />
                <path data-t="handRS" className="tm-trait-ink" strokeWidth="2.6" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={TUNG_LIMB_PATHS.handRS} />
              </g>
            </g>
            <g>{TUNG_SPARK_SLOTS.map((i) => <path key={i} data-tspark={i} className={i % 3 === 0 ? "tm-amber" : i % 3 === 1 ? "tm-wood" : "tm-ink"} strokeWidth="2.0" opacity="0" />)}</g>
            <g data-t="nib" opacity="0"><circle cx="0" cy="0" r="6.4" fill="none" stroke="var(--ink-amber)" strokeWidth="1.7" opacity="0.48" /><circle className="tm-amber-fill" cx="0" cy="0" r="3.4" /></g>
          </g>
          <g data-t="impactBurst" filter={`url(#${penId})`} opacity="0" transform="translate(338 172)">
            <path className="tm-amber" strokeWidth="2.8" d="M8 -10 L24 -22 M8 10 L25 22 M-2 15 L6 30" /><path className="tm-ink" strokeWidth="2.3" d="M12 0 L32 -2 M-2 -15 L5 -30" />
          </g>
          {TUNG_CALLOUT_POS.map((c, idx) => (
            <g key={c.id} data-t={c.id} opacity="0" transform={`translate(${c.x} ${c.y}) rotate(${c.rot})`}>
              <text textAnchor="middle" x="0" y="0" fill="var(--fg)" fontFamily="var(--font-editorial)" fontStyle="italic" fontWeight="700" fontSize={idx === 2 ? "42" : "34"} letterSpacing="0.04em">{idx === 2 ? "TUNG !" : "TUNG"}</text>
              <path data-t={c.ul} className="tm-amber" filter={`url(#${penId})`} strokeWidth="2.5" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d={idx === 2 ? "M-62 11 Q0 17 62 9" : "M-44 9 Q0 14 44 8"} />
            </g>
          ))}
        </g>
        <g data-t="stamp" opacity="0">
          <text x="300" y="336" textAnchor="middle" fill="var(--fg)" fontFamily="var(--font-editorial)" fontSize="20" fontWeight="600" letterSpacing="0.16em">TUNG TUNG TUNG SAHUR</text>
          <path data-t="stampLine" className="tm-amber" filter={`url(#${penId})`} strokeWidth="2.3" pathLength={1} strokeDasharray="1.02" strokeDashoffset="1.02" d="M174 345 Q300 349 426 344" />
        </g>
      </svg>
    </div>
  );
}

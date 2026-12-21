// Playful "Bye bye" / Mogged internet meme easter egg homage; all rights to the short 4.9 s audio clip belong to its respective owners (see CREDITS.md).
import { useLayoutEffect, useRef, type JSX } from "react";
import { createMemeAudioCue } from "./memeAudio";
import {
  clamp, easeInCubic, easeInOutCubic, easeOutBack, easeOutCubic, invLerp, smooth, type MemeStageBox,
} from "./memeMath";
import {
  CHISEL_HITS, computeMogKinematics, INITIAL_CIRCLE_D, MOG_DUR, MOG_HAIR_STROKES,
  MOG_NECK_STROKES, MOG_RAYS, MOG_REDUCED_MS, MOG_REDUCED_T, mogWin,
} from "./mogGeometry";

export interface MogStageProps {
  readonly box: MemeStageBox; readonly uid: string; readonly reduced: boolean; readonly onComplete: () => void;
}

const FACE_LINES: ReadonlyArray<readonly [string, string, string]> = [
  ["nose", "2.2", "M50 42 L48.2 58.5 L53.2 59.5"],
  ["cheekL", "2.0", "M23 56 Q27 66 24 75"], ["cheekR", "2.0", "M77 56 Q73 66 76 75"],
];
const SPARK_SLOTS = Array.from({ length: 12 }, (_, i) => i);

function applyStar(el: SVGElement | undefined, t: number, t0: number, dur: number, x: number, y: number, spin: number): void {
  if (!el) return;
  if (t < t0 || t > t0 + dur) { el.setAttribute("opacity", "0"); return; }
  const u = (t - t0) / dur;
  const sc = u < 0.26 ? easeOutBack(u / 0.26, 2.2) : 1 - easeInCubic((u - 0.26) / 0.74);
  el.setAttribute("opacity", clamp(sc * 1.2, 0, 1).toFixed(3));
  el.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(u * spin).toFixed(1)}) scale(${Math.max(0.01, sc).toFixed(3)})`);
}

function applyMogFrame(
  els: Map<string, SVGElement>, sparks: readonly SVGElement[], t: number, box: MemeStageBox, reduced: boolean,
): void {
  const k = computeMogKinematics(t, box, reduced);
  const set = (id: string, attr: string, val: string): void => { els.get(id)?.setAttribute(attr, val); };

  set("cam", "transform", `translate(${(300 + k.shakeX).toFixed(2)} ${(174 + k.shakeY).toFixed(2)}) scale(${k.camScale.toFixed(4)}) translate(-300 -174)`);
  set("hero", "transform", `translate(${k.heroX.toFixed(2)} ${k.heroY.toFixed(2)}) rotate(${k.rot.toFixed(2)}) scale(${(k.baseScale * k.sx).toFixed(4)} ${(k.baseScale * k.sy).toFixed(4)}) translate(-50 -50)`);
  set("bodyFill", "d", k.bodyD); set("bodyStroke", "d", k.bodyD);

  if (!reduced && t >= 1.88 && t < 2.26) {
    const u1 = clamp((t - 1.88) / 0.34, 0, 1), u2 = clamp((t - 1.93) / 0.33, 0, 1);
    set("echoSil1", "d", k.bodyD); set("echoSil1", "opacity", ((1 - u1) * 0.56).toFixed(3));
    set("echoSil1", "transform", `translate(50 50) scale(${(1 + easeOutCubic(u1) * 0.24).toFixed(3)}) translate(-50 -50)`);
    set("echoSil2", "d", k.bodyD); set("echoSil2", "opacity", (u2 > 0 ? (1 - u2) * 0.42 : 0).toFixed(3));
    set("echoSil2", "transform", `translate(50 50) scale(${(1 + easeOutCubic(u2) * 0.34).toFixed(3)}) translate(-50 -50)`);
  } else { set("echoSil1", "opacity", "0"); set("echoSil2", "opacity", "0"); }

  const aura = mogWin(t, 1.84, 2.05, 3.82, 4.18);
  set("ground", "opacity", (0.42 * mogWin(t, 0.08, 0.32, 4.58, 4.86) * (1 - aura * 0.85)).toFixed(3));
  set("vignette", "opacity", (aura * 0.72).toFixed(3)); set("rays", "opacity", (aura * 0.92).toFixed(3));
  if (aura > 0.01 && !reduced) set("rays", "transform", `translate(300 174) rotate(${((t - 1.88) * 4.2).toFixed(2)}) scale(${(1 + Math.sin(t * 9) * 0.024).toFixed(4)}) translate(-300 -174)`);
  const hairProg = t < 3.92 ? easeOutBack(invLerp(1.48, 1.94, t), 1.3) : Math.max(0, 1 - easeInCubic(invLerp(3.92, 4.28, t)));
  set("hairGroup", "opacity", clamp(hairProg * 1.4, 0, 1).toFixed(3));
  set("hairFill", "opacity", (t < 3.92 ? smooth(invLerp(1.78, 1.98, t)) : Math.max(0, 1 - smooth(invLerp(3.92, 4.14, t)))).toFixed(3));
  set("hairGroup", "transform", `translate(${(50 + k.turn34 * 3.4).toFixed(2)} 10) rotate(${(-k.rot * 0.32).toFixed(2)}) scale(${(0.9 + 0.1 * clamp(hairProg, 0, 1.06)).toFixed(3)}) translate(-50 -10)`);
  const hairDash = (t > 3.92 ? invLerp(3.92, 4.26, t) : clamp(1 - invLerp(1.48, 1.84, t), 0, 1)).toFixed(3);
  for (const [id] of MOG_HAIR_STROKES) set(id, "stroke-dashoffset", hairDash);

  const chadFeat = mogWin(t, 1.56, 1.95, 3.90, 4.24);
  set("neckGroup", "opacity", chadFeat.toFixed(3));
  const neckOff = (t > 3.90 ? smooth(invLerp(3.90, 4.18, t)) : 1 - smooth(invLerp(1.56, 1.92, t))).toFixed(3);
  for (const [id] of MOG_NECK_STROKES) set(id, "stroke-dashoffset", neckOff);
  set("shadeL", "opacity", mogWin(t, 1.05, 1.32, 3.90, 4.24).toFixed(3));
  set("shadeR", "opacity", mogWin(t, 1.36, 1.64, 3.90, 4.24).toFixed(3));
  set("shadeChin", "opacity", chadFeat.toFixed(3)); set("hatch", "opacity", (chadFeat * 0.95).toFixed(3));
  const lineOff = (t > 3.90 ? smooth(invLerp(3.90, 4.22, t)) : 1 - smooth(invLerp(1.58, 1.94, t))).toFixed(3);
  for (const [id] of FACE_LINES) { set(id, "opacity", chadFeat.toFixed(3)); set(id, "stroke-dashoffset", lineOff); }

  const faceDx = k.turn34 * 6.2, faceDy = -k.turn34 * 1.6;
  set("face", "transform", `translate(${faceDx.toFixed(2)} ${faceDy.toFixed(2)})`);
  set("nose", "transform", `translate(${(k.turn34 * 1.8).toFixed(2)} 0)`);
  const hunterBlend = mogWin(t, 1.62, 1.94, 3.94, 4.22);
  set("eyesNeutral", "opacity", (1 - hunterBlend).toFixed(3)); set("eyesHunter", "opacity", hunterBlend.toFixed(3));
  const blinkY =
    t >= 4.38 && t <= 4.54 ? 1 - 0.9 * Math.sin(((t - 4.38) / 0.16) * Math.PI)
    : t >= 4.62 && t <= 4.76 ? 1 - 0.9 * Math.sin(((t - 4.62) / 0.14) * Math.PI) : 1;
  set("eyesNeutral", "transform", `translate(50 45.5) scale(1 ${blinkY.toFixed(3)}) translate(-50 -45.5)`);
  set("irisL", "cx", (37.5 - k.turn34 * 1.45).toFixed(2)); set("irisR", "cx", (62.5 - k.turn34 * 1.45).toFixed(2));
  set("browRaise", "opacity", mogWin(t, 0.18, 0.36, 1.30, 1.56).toFixed(3));
  set("browsChad", "opacity", hunterBlend.toFixed(3));
  const browCock = t >= 3.10 && t <= 3.72 ? Math.sin(invLerp(3.10, 3.72, t) * Math.PI * 2) * -2.1 - 1.2 : -k.turn34;
  set("chadBrowR", "transform", `translate(0 ${browCock.toFixed(2)})`);
  set("shhhO", "opacity", mogWin(t, 0.24, 0.40, 0.76, 0.92).toFixed(3));
  set("mouthChad", "opacity", hunterBlend.toFixed(3));
  const smileShow = t >= 4.26 ? smooth(invLerp(4.26, 4.50, t)) : 0;
  set("smile", "opacity", smileShow.toFixed(3)); set("smile", "stroke-dashoffset", (1 - smileShow).toFixed(3));

  set("nib", "opacity", k.nibVisible ? "1" : "0");
  if (k.nibVisible) set("nib", "transform", `translate(${k.nibX.toFixed(1)} ${k.nibY.toFixed(1)})`);

  for (let h = 0; h < CHISEL_HITS.length; h += 1) {
    const ch = CHISEL_HITS[h];
    if (!ch) continue;
    const u = (t - ch.t0) / 0.24, active = u >= 0 && u < 1 && !reduced;
    for (let s = 0; s < 4; s += 1) {
      const sp = sparks[h * 4 + s];
      if (!sp) continue;
      if (!active) { sp.setAttribute("opacity", "0"); continue; }
      const a = (ch.dir === -1 ? Math.PI : ch.dir === 1 ? 0 : Math.PI * 0.5) + (s - 1.5) * 0.42;
      const r0 = 3 + easeOutCubic(u) * 8, r1 = r0 + (1 - u) * 9;
      sp.setAttribute("d", `M ${(ch.x + Math.cos(a) * r0).toFixed(1)} ${(ch.y + Math.sin(a) * r0).toFixed(1)} L ${(ch.x + Math.cos(a) * r1).toFixed(1)} ${(ch.y + Math.sin(a) * r1).toFixed(1)}`);
      sp.setAttribute("opacity", (1 - u).toFixed(3));
    }
  }

  if (k.handMode !== "none") {
    set("hand", "opacity", k.handOp.toFixed(3));
    set("hand", "transform", `translate(${k.handX.toFixed(2)} ${k.handY.toFixed(2)}) rotate(${k.handRot.toFixed(2)}) scale(${k.handScale})`);
    set("handShhh", "opacity", k.handMode === "shhh" ? "1" : "0");
    set("handTrace", "opacity", k.handMode === "trace" ? "1" : "0");
  } else set("hand", "opacity", "0");

  const shhhOp = mogWin(t, 0.32, 0.50, 0.76, 0.92);
  set("shhhText", "opacity", shhhOp.toFixed(3)); set("shhhText", "transform", `translate(${((1 - shhhOp) * -8).toFixed(1)} 0)`);

  if (t >= 2.20 && t <= 3.18) {
    const u = easeInOutCubic(invLerp(2.20, 3.02, t));
    set("jawGlow", "opacity", (0.94 * (1 - smooth(invLerp(2.92, 3.18, t)))).toFixed(3));
    set("jawGlow", "stroke-dasharray", "0.34 1"); set("jawGlow", "stroke-dashoffset", (0.34 - u * 1.18).toFixed(3));
    set("jawGlow", "transform", `translate(${(k.turn34 * 2.4).toFixed(2)} 0)`);
  } else set("jawGlow", "opacity", "0");

  applyStar(els.get("jawStar"), t, 2.60, 0.94, 90 + k.turn34 * 2.4, 81, 95);
  applyStar(els.get("cheekStar"), t, 2.84, 0.62, 95 + k.turn34 * 2.4, 48, -80);
  applyStar(els.get("eyeStar"), t, 3.06, 0.68, 63 + faceDx, 43 + faceDy, 75);

  set("angleCallout", "opacity", mogWin(t, 2.58, 2.78, 3.82, 4.02).toFixed(3));
  set("angleCallout", "transform", `translate(${(k.turn34 * 2.4).toFixed(2)} 0)`);
  set("squareMark", "stroke-dashoffset", (1 - smooth(invLerp(2.60, 2.88, t))).toFixed(3));

  const stampIn = smooth(invLerp(2.24, 2.52, t));
  set("stamp", "opacity", (stampIn * (1 - smooth(invLerp(3.84, 4.08, t)))).toFixed(3));
  set("stamp", "transform", `translate(0 ${((1 - stampIn) * 8).toFixed(1)})`);
  set("stampLine", "stroke-dashoffset", (1 - smooth(invLerp(2.36, 2.74, t))).toFixed(3));
}

export function MogStage({ box, uid, reduced, onComplete }: MogStageProps): JSX.Element {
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
    svg.querySelectorAll<SVGElement>("[data-m]").forEach((el) => { const k = el.getAttribute("data-m"); if (k) els.set(k, el); });
    const sparks = Array.from(svg.querySelectorAll<SVGElement>("[data-spark]"));
    const audio = createMemeAudioCue("mog");
    if (reduced) {
      applyMogFrame(els, sparks, MOG_REDUCED_T, boxRef.current, true);
      audio.playReduced();
      const timer = window.setTimeout(() => doneRef.current(), MOG_REDUCED_MS);
      return () => { window.clearTimeout(timer); audio.stop(80); };
    }
    let raf = 0, start = 0, finished = false;
    applyMogFrame(els, sparks, 0, boxRef.current, false);
    audio.sync(0);
    const tick = (now: number): void => {
      if (!start) start = now;
      const t = Math.min(MOG_DUR, (now - start) / 1000);
      applyMogFrame(els, sparks, t, boxRef.current, false);
      audio.sync(t);
      if (t >= MOG_DUR) { if (!finished) { finished = true; doneRef.current(); } return; }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => { window.cancelAnimationFrame(raf); audio.stop(80); };
  }, [reduced]);

  const penId = `${uid}-pencil-mog`, vigId = `${uid}-mog-vig`, glintId = `${uid}-mog-glint`;
  const initBox = initBoxRef.current;
  const initScale = reduced ? 1.32 : initBox.startScale;
  const initHero = `translate(${(initBox.heroOriginX + (reduced ? 0 : initBox.shiftX)).toFixed(2)} ${(initBox.heroOriginY + (reduced ? 0 : initBox.shiftY)).toFixed(2)}) scale(${initScale.toFixed(4)}) translate(-50 -50)`;

  return (
    <div className="tm-stage" data-testid="trait-meme-mog" data-hero-diameter={Math.round(box.heroDiameterPx * box.startScale)}
      data-stage-width={Math.round(box.width)} data-stage-height={Math.round(box.height)}
      style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }}>
      <svg ref={svgRef} className="tm-stage-svg" viewBox="0 0 600 375" role="img" aria-label="Trait se sculpte en Chad et mog">
        <defs>
          <filter id={penId} x="-25%" y="-25%" width="150%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.042" numOctaves="2" seed="1" result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale="1.7" /></filter>
          <radialGradient id={vigId} cx="50%" cy="48%" r="48%"><stop offset="0%" stopColor="var(--tm-chad-vignette)" /><stop offset="72%" stopColor="var(--tm-chad-vignette)" stopOpacity="0.35" /><stop offset="100%" stopColor="transparent" stopOpacity="0" /></radialGradient>
          <linearGradient id={glintId} x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="var(--ink-amber)" stopOpacity="0" /><stop offset="48%" stopColor="var(--ink-amber)" stopOpacity="0.98" /><stop offset="100%" stopColor="var(--ink-steel)" stopOpacity="0" /></linearGradient>
        </defs>
        <rect data-m="vignette" x="0" y="0" width="600" height="375" fill={`url(#${vigId})`} opacity="0" />
        <g data-m="cam">
          <g data-m="rays" filter={`url(#${penId})`} opacity="0">{MOG_RAYS.map((r, i) => <path key={i} d={r.d} className={r.cls} strokeWidth={r.sw} opacity={r.op} />)}</g>
          <path data-m="ground" className="tm-ink" filter={`url(#${penId})`} d="M180 284 H420" strokeWidth="2.4" opacity="0" />
          <g data-m="hero" transform={initHero}>
            <path data-m="echoSil1" className="tm-steel" d="" strokeWidth="2.2" opacity="0" />
            <path data-m="echoSil2" className="tm-amber" d="" strokeWidth="1.6" opacity="0" />
            <g data-m="neckGroup" filter={`url(#${penId})`} opacity="0">
              <path className="tm-trait-fill" d="M31 94 L27 115 Q50 119 73 115 L69 94 Z" />
              {MOG_NECK_STROKES.map(([k, sw, d, cls]) => <path key={k} data-m={k} className={cls} d={d} strokeWidth={sw} pathLength={1} strokeDasharray="1" strokeDashoffset="1" />)}
              <path className="tm-trait-ink" d="M38 102 L46 115 M62 102 L54 115" strokeWidth="1.5" opacity="0.55" />
            </g>
            <g filter={`url(#${penId})`}>
              <path data-m="bodyFill" className="tm-trait-fill" d={INITIAL_CIRCLE_D} />
              <path data-m="shadeL" d="M7 48 L22 55 L24 77 L11 81 Z" fill="var(--tm-chad-shade)" opacity="0" />
              <path data-m="shadeR" d="M93 48 L78 55 L76 77 L89 81 Z" fill="var(--tm-chad-shade)" opacity="0" />
              <path data-m="shadeChin" d="M12 81 L26 99 L74 99 L88 81 L78 90 L22 90 Z" fill="var(--tm-chad-shade)" opacity="0" />
              <g data-m="hatch" className="tm-trait-ink" strokeWidth="1.35" opacity="0">
                <path d="M12 58 l8 -4 M13 64 l8 -4 M14 70 l8 -4 M88 58 l-8 -4 M87 64 l-8 -4 M86 70 l-8 -4" opacity="0.72" />
                <path d="M16 83 l5 4 M22 89 l5 4 M29 94 l5 3 M66 97 l5 -3 M73 93 l5 -4 M79 87 l5 -4" opacity="0.55" />
              </g>
              <path data-m="bodyStroke" className="tm-trait-ink" d={INITIAL_CIRCLE_D} strokeWidth="3.2" />
              <path data-m="jawGlow" d="M48 101 L76 100 L90 81 L96 46" fill="none" stroke={`url(#${glintId})`} strokeWidth="4.6" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" opacity="0" />
            </g>
            <g data-m="hairGroup" filter={`url(#${penId})`} opacity="0">
              <path data-m="hairFill" fill="var(--tm-chad-hair-fill)" opacity="0" d="M11 30 C6 16, 7 -3, 18 -13 C28 -22, 46 -26, 65 -21 C74 -19, 81 -14, 87 -18 C88 -9, 93 -4, 95 6 C96 14, 93 23, 89 31 L86 21 C79 13, 68 10, 56 12 L50 17 L44 12 C31 10, 20 14, 14 22 Z" />
              {MOG_HAIR_STROKES.map(([k, sw, d]) => <path key={k} data-m={k} className="tm-trait-ink" strokeWidth={sw} pathLength={1} strokeDasharray="1" strokeDashoffset="1" d={d} />)}
            </g>
            <g data-m="face" filter={`url(#${penId})`}>
              <g data-m="eyesNeutral"><path className="tm-trait-ink" d="M41 39 v13 M59 39 v13" strokeWidth="5.4" /></g>
              <g data-m="eyesHunter" opacity="0">
                <path className="tm-trait-ink" d="M26 39 L45 42.5 M74 39 L55 42.5" strokeWidth="3.6" />
                <path className="tm-trait-ink" d="M29 45.8 Q37 47.4 44.5 45.2 M71 45.8 Q63 47.4 55.5 45.2" strokeWidth="2.1" />
                <circle data-m="irisL" cx="37.5" cy="43.8" r="2.3" fill="var(--tm-trait-ink)" /><circle data-m="irisR" cx="62.5" cy="43.8" r="2.3" fill="var(--tm-trait-ink)" />
                <circle cx="38.5" cy="42.9" r="0.9" fill="var(--tm-trait-fill)" /><circle cx="63.5" cy="42.9" r="0.9" fill="var(--tm-trait-fill)" />
              </g>
              <path data-m="browRaise" className="tm-trait-ink" d="M54 31 q6 -5 12 -1" strokeWidth="3" opacity="0" />
              <g data-m="browsChad" opacity="0"><path className="tm-trait-ink" d="M23 34.5 L45 36.8" strokeWidth="4.2" /><path data-m="chadBrowR" className="tm-trait-ink" d="M55 36.8 Q65 32 77 34.2" strokeWidth="4.2" /></g>
              {FACE_LINES.map(([k, sw, d]) => <path key={k} data-m={k} className="tm-trait-ink" d={d} strokeWidth={sw} pathLength={1} strokeDasharray="1" strokeDashoffset="1" opacity="0" />)}
              <circle data-m="shhhO" className="tm-trait-ink" cx="50" cy="64" r="2.6" strokeWidth="2.5" opacity="0" />
              <path data-m="smile" className="tm-trait-ink" d="M43 62 q7 6 14 0" strokeWidth="3.2" pathLength={1} strokeDasharray="1" strokeDashoffset="1" opacity="0" />
              <g data-m="mouthChad" opacity="0"><path className="tm-trait-ink" d="M36 73.5 Q50 75.6 65 71" strokeWidth="3.0" /><path className="tm-trait-ink" d="M44 78.2 Q50 79.8 56 77.8" strokeWidth="2.0" opacity="0.72" /><path className="tm-trait-ink" d="M50 93.5 v6" strokeWidth="2.3" /></g>
            </g>
            <g>{SPARK_SLOTS.map((i) => <path key={i} data-spark={i} className={i % 2 === 0 ? "tm-amber" : "tm-ink"} strokeWidth="2.0" opacity="0" />)}</g>
            <g data-m="angleCallout" opacity="0">
              <path className="tm-steel" d="M90 81 H118 M90 81 V108" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.62" />
              <path data-m="squareMark" className="tm-steel" d="M99 81 V90 H90" strokeWidth="2.3" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
              <text x="105" y="103" fill="var(--ink-steel)" fontFamily="var(--font-sans)" fontSize="18" fontWeight="700" letterSpacing="-0.03em">90°</text>
            </g>
            <g data-m="nib" opacity="0"><circle cx="0" cy="0" r="6.4" fill="none" stroke="var(--ink-amber)" strokeWidth="1.7" opacity="0.48" /><circle className="tm-amber-fill" cx="0" cy="0" r="3.4" /></g>
            <g data-m="hand" filter={`url(#${penId})`} opacity="0">
              <g data-m="handShhh"><path className="tm-trait-fill tm-trait-ink" strokeWidth="2.6" d="M-8 6 C-12 2, -12 -4, -6 -5 L8 -5 C13 -4, 14 2, 11 8 C8 13, -4 13, -8 6 Z" /><path className="tm-trait-fill tm-trait-ink" strokeWidth="2.6" d="M-3 -3 L-3 -21 C-3 -25, 3 -25, 3 -21 L3 -3" /><path className="tm-trait-ink" strokeWidth="2.1" d="M3 -2 q4 -1 5 3 M3 3 q4 -1 5 3" /></g>
              <g data-m="handTrace" opacity="0"><path className="tm-trait-fill tm-trait-ink" strokeWidth="2.6" d="M-8 5 C-11 0, -10 -5, -4 -6 L8 -5 C13 -4, 14 3, 10 8 C6 12, -4 11, -8 5 Z" /><path className="tm-trait-fill tm-trait-ink" strokeWidth="2.6" d="M-2 -4 L-13 -16 C-16 -19, -11 -23, -8 -20 L3 -7" /><path className="tm-trait-ink" strokeWidth="2.1" d="M2 -3 q4 0 5 4" /></g>
            </g>
            <g data-m="jawStar" opacity="0"><path className="tm-amber-fill" d="M0 -13 L2.6 -2.6 L13 0 L2.6 2.6 L0 13 L-2.6 2.6 L-13 0 L-2.6 -2.6 Z" /><circle cx="0" cy="0" r="2.2" fill="var(--tm-trait-fill)" /></g>
            <g data-m="cheekStar" opacity="0"><path className="tm-amber-fill" d="M0 -8 L1.6 -1.6 L8 0 L1.6 1.6 L0 8 L-1.6 1.6 L-8 0 L-1.6 -1.6 Z" /></g>
            <g data-m="eyeStar" opacity="0"><path className="tm-steel-fill" d="M0 -9.5 L1.9 -1.9 L9.5 0 L1.9 1.9 L0 9.5 L-1.9 1.9 L-9.5 0 L-1.9 -1.9 Z" /></g>
          </g>
          <g data-m="shhhText" opacity="0"><text x="364" y="176" fill="var(--fg-muted)" fontFamily="var(--font-editorial)" fontStyle="italic" fontSize="22" fontWeight="500" letterSpacing="-0.02em">shhh…</text></g>
        </g>
        <g data-m="stamp" opacity="0">
          <text x="300" y="346" textAnchor="middle" fill="var(--fg)" fontFamily="var(--font-editorial)" fontSize="23" fontWeight="500" letterSpacing="0.18em">MOGGED</text>
          <path data-m="stampLine" className="tm-amber" d="M238 354 H362" strokeWidth="2.2" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
        </g>
      </svg>
    </div>
  );
}

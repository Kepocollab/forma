// Playful "Swarm It" easter egg homage featuring a short 2.9 s xQc voice clip; all rights belong to their respective owners (see CREDITS.md).
import { useEffect, useLayoutEffect, useRef, type JSX } from "react";
import { createMemeAudioCue } from "./memeAudio";
import { BrandBadgeIcon, renderBrandSpriteCanvas, type MemeBrand } from "./memeBrands";
import { clamp, easeInCubic, easeOutBack, easeOutCubic, invLerp, lerp, smooth, type MemeStageBox } from "./memeMath";
import { drawMiniSwarmCanvas, readSwarmCanvasPalette, ropePathD } from "./swarmCanvas";
import { getSwarmFrames, ROPE_NODES, SIM_FPS, SIM_FRAMES, SWARM_DUR, type SwarmFrame } from "./swarmSim";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface SwarmStageProps {
  readonly box: MemeStageBox; readonly brand: MemeBrand; readonly uid: string;
  readonly reduced: boolean; readonly onComplete: () => void;
}

const CRACK_TIMES = [2.09, 2.91, 3.79, 4.10] as const, HERO_SCALE = 1.0;
const IMPACT_RAYS = Array.from({ length: 8 }, (_, k) => {
  const a = (k / 8) * Math.PI * 2 + 0.25;
  return { cos: Math.cos(a), sin: Math.sin(a), major: k % 2 === 0 };
});

function collectDom(root: HTMLDivElement) {
  const q = <T extends Element>(k: string): T | null => root.querySelector<T>(`[data-el="${k}"]`);
  return {
    root, canvas: q<HTMLCanvasElement>("canvas"), counter: q<HTMLDivElement>("counter"), counterVal: q<HTMLSpanElement>("counterVal"),
    cam: q("cam"), fxCam: q("fxCam"), whirlArcs: q("whirlArcs"), hero: q("hero"),
    hairBack: q("hairBack"), hairFront: q("hairFront"), nib: q("nib"), face: q("face"),
    eyesPill: q("eyesPill"), eyesSqueeze: q("eyesSqueeze"), eyesRec: q("eyesRec"), brows: q("brows"),
    mouthCalm: q("mouthCalm"), mouthFocus: q("mouthFocus"), mouthPhew: q("mouthPhew"), mouthShout: q("mouthShout"),
    vein: q("vein"), shoutWaves: q("shoutWaves"), sweat: q("sweat"), hand: q("hand"),
    lassoGroup: q("lassoGroup"), lassoTrail: q("lassoTrail"), lassoOuter: q("lassoOuter"),
    lassoInner: q("lassoInner"), lassoLoop: q("lassoLoop"), impacts: q("impacts"),
    shout1: q("shout1"), shout2: q("shout2"), shout3: q("shout3"),
  };
}
type SwarmDom = ReturnType<typeof collectDom>;

function setPose(el: Element | null, op?: number | string, tr?: string): void {
  if (!el) return;
  if (op !== undefined) el.setAttribute("opacity", typeof op === "number" ? op.toFixed(3) : op);
  if (tr !== undefined) el.setAttribute("transform", tr);
}

function setShout(el: Element | null, t: number, t0: number, t1: number, x: number, y: number, rot: number, reduced: boolean): void {
  if (!el) return;
  if (t < t0 || t > t1) { el.setAttribute("opacity", "0"); return; }
  const inU = invLerp(t0, t0 + 0.14, t), outU = invLerp(t1 - 0.16, t1, t);
  const sc = outU > 0 ? lerp(1, 0.86, easeInCubic(outU)) : easeOutBack(inU, 2.2);
  const vx = reduced ? 0 : Math.sin(t * 78) * 1.8, vy = reduced ? 0 : Math.cos(t * 64) * 1.4;
  setPose(el, clamp(inU * 2.2, 0, 1) * (1 - smooth(outU)),
    `translate(${(x + vx).toFixed(1)} ${(y + vy - outU * 10).toFixed(1)}) rotate(${rot}) scale(${Math.max(0.05, sc).toFixed(3)})`);
}

function applyFrame(
  dom: SwarmDom, frames: readonly SwarmFrame[], t: number, box: MemeStageBox, reduced: boolean,
  ctx: CanvasRenderingContext2D | null, pal: ReturnType<typeof readSwarmCanvasPalette>, sprite: HTMLCanvasElement | null,
  lastCount: { value: number },
): void {
  const fi = clamp(Math.round(t * SIM_FPS), 0, SIM_FRAMES - 1), frame = frames[fi];
  if (!frame) return;
  const h = frame.hero, cx = reduced ? 0 : frame.camX, cy = reduced ? 0 : frame.camY;
  const camTr = `translate(${cx.toFixed(2)} ${cy.toFixed(2)})`;
  dom.cam?.setAttribute("transform", camTr); dom.fxCam?.setAttribute("transform", camTr);

  const cnt = frame.liveCount;
  if (cnt !== lastCount.value) { lastCount.value = cnt; dom.root.dataset.liveCount = String(cnt); }
  if (dom.counter && dom.counterVal) {
    if (cnt > 0) {
      dom.counterVal.textContent = `×${cnt}`; dom.counter.dataset.hot = String(cnt >= 64);
      let pop = 1;
      for (const ct of CRACK_TIMES) { const dtc = t - ct; if (dtc >= 0 && dtc < 0.28) pop = Math.max(pop, 1 + Math.sin((dtc / 0.28) * Math.PI) * 0.28); }
      dom.counter.style.opacity = "1"; dom.counter.style.transform = `translate3d(0, 0, 0) scale(${pop.toFixed(3)})`;
    } else {
      dom.counter.style.opacity = "0"; dom.counter.style.transform = "translate3d(0, -4px, 0) scale(0.86)";
    }
  }

  const whirlOp = smooth(invLerp(1.34, 1.54, t)) * (1 - smooth(invLerp(1.86, 1.98, t)));
  setPose(dom.whirlArcs, whirlOp);
  if (whirlOp > 0.01 && !reduced) dom.whirlArcs?.setAttribute("stroke-dashoffset", (-t * 220).toFixed(1));

  const edgeReturn = 1 - smooth(invLerp(0, 0.35, t)) * (1 - smooth(invLerp(5.30, 5.80, t)));
  const edgeScale = lerp(1, box.startScale, edgeReturn);
  const heroX = h.hx + box.shiftX * edgeReturn, heroY = h.hy + box.shiftY * edgeReturn;
  dom.hero?.setAttribute("transform", `translate(${heroX.toFixed(2)} ${heroY.toFixed(2)}) rotate(${h.hRot.toFixed(2)}) scale(${(HERO_SCALE * edgeScale * h.sx).toFixed(4)} ${(HERO_SCALE * edgeScale * h.sy).toFixed(4)}) translate(-50 -50)`);

  const hairIn = t < 5.05 ? easeOutBack(invLerp(0.14, 0.44, t), 1.9) : Math.max(0, 1 - easeInCubic(invLerp(5.05, 5.36, t)));
  const hairOp = clamp(hairIn * 1.4, 0, 1), hairScale = 0.78 + 0.22 * clamp(hairIn, 0, 1.08);
  const hairDropY = t < 0.44 ? (1 - clamp(hairIn, 0, 1)) * -30 : t >= 5.05 ? (1 - hairIn) * -28 : 0;
  setPose(dom.hairFront, hairOp, `translate(50 18) translate(0 ${hairDropY.toFixed(2)}) rotate(${frame.hairAngle.toFixed(2)}) scale(${hairScale.toFixed(3)}) translate(-50 -18)`);
  setPose(dom.hairBack, hairOp, `translate(50 24) translate(0 ${(hairDropY * 0.85).toFixed(2)}) rotate(${frame.backHairAngle.toFixed(2)}) scale(${hairScale.toFixed(3)}) translate(-50 -24)`);
  setPose(dom.nib, hairOp < 0.01 || t < 0.04 || t > SWARM_DUR - 0.04 ? 0 : 1 - hairOp);

  const activeMode = smooth(invLerp(0.28, 0.44, t)) * (1 - smooth(invLerp(5.02, 5.20, t)));
  const recovering = smooth(invLerp(5.18, 5.36, t)) * (1 - smooth(invLerp(5.58, 5.72, t)));
  const tip: readonly [number, number] = frame.rope[ROPE_NODES - 1] ?? [h.hx, h.hy];
  dom.face?.setAttribute("transform", `translate(${(activeMode * clamp((tip[0] - h.hx) / 145, -1, 1) * 4.5).toFixed(2)} ${(activeMode * clamp((tip[1] - h.hy) / 160, -1, 1) * 2.8).toFixed(2)})`);

  const showSqueeze = h.squeeze && activeMode > 0.5;
  const eyeScaleY = t >= 5.62 && t <= 5.75 ? 1 - 0.9 * Math.sin(((t - 5.62) / 0.13) * Math.PI) : h.shout > 0 ? 1.12 : 1;
  setPose(dom.eyesPill, showSqueeze ? 0 : clamp(1 - recovering, 0, 1), `translate(50 45.5) scale(1 ${eyeScaleY.toFixed(3)}) translate(-50 -45.5)`);
  setPose(dom.eyesSqueeze, showSqueeze ? "1" : "0"); setPose(dom.eyesRec, recovering); setPose(dom.brows, activeMode);

  const shouting = (h.shout > 0 || (t >= 0.52 && t < 1.14)) && activeMode > 0.3;
  const sPulse = shouting && !reduced ? 0.88 + Math.abs(Math.sin(t * 34)) * 0.28 : 0.85;
  setPose(dom.mouthShout, shouting ? "1" : "0", `translate(50 66) scale(${(1 / Math.sqrt(sPulse)).toFixed(3)} ${sPulse.toFixed(3)}) translate(-50 -66)`);
  setPose(dom.mouthFocus, activeMode > 0.3 && !shouting ? "1" : "0");
  setPose(dom.mouthPhew, recovering); setPose(dom.mouthCalm, t >= 5.58 ? smooth(invLerp(5.58, 5.75, t)) : 0);

  setPose(dom.vein, smooth(invLerp(1.68, 1.94, t)) * (1 - smooth(invLerp(4.68, 4.92, t))), `translate(80 22) scale(${(1 + Math.sin(t * 22) * 0.14).toFixed(3)}) translate(-80 -22)`);
  const wp = 0.92 + Math.abs(Math.sin(t * 32)) * 0.16;
  setPose(dom.shoutWaves, h.shout > 0 ? "0.78" : "0", h.shout > 0 ? `translate(50 54) scale(${((h.shout === 2 ? -1 : 1) * wp).toFixed(3)} ${wp.toFixed(3)}) translate(-50 -54)` : undefined);
  setPose(dom.sweat, recovering, `translate(0 ${(recovering * 4.5).toFixed(1)})`);
  setPose(dom.hand, h.lassoActive ? "1" : "0", h.lassoActive ? `translate(${h.handX.toFixed(1)} ${h.handY.toFixed(1)})` : undefined);
  if (ctx && sprite) drawMiniSwarmCanvas(ctx, frame, cx, cy, pal, sprite);

  const lassoFade = smooth(invLerp(1.30, 1.44, t)) * (1 - smooth(invLerp(4.56, 4.74, t)));
  setPose(dom.lassoGroup, lassoFade);
  if (lassoFade > 0.01) {
    const d = ropePathD(frame.rope), prevF = frames[Math.max(0, fi - 3)] ?? frame, tipPrev = prevF.rope[ROPE_NODES - 1] ?? tip;
    const tipSpd = Math.hypot(tip[0] - tipPrev[0], tip[1] - tipPrev[1]);
    dom.lassoOuter?.setAttribute("d", d); dom.lassoInner?.setAttribute("d", d);
    if (tipSpd > 18 && !reduced) { dom.lassoTrail?.setAttribute("d", ropePathD(prevF.rope)); setPose(dom.lassoTrail, clamp((tipSpd - 18) / 85, 0, 0.36)); }
    else setPose(dom.lassoTrail, "0");
    const pPrev = frame.rope[ROPE_NODES - 2] ?? tip, ang = Math.atan2(tip[1] - pPrev[1], tip[0] - pPrev[0]) * (180 / Math.PI), ls = 1 + clamp(tipSpd / 90, 0, 0.45);
    dom.lassoLoop?.setAttribute("transform", `translate(${tip[0].toFixed(1)} ${tip[1].toFixed(1)}) rotate(${ang.toFixed(1)}) scale(${ls.toFixed(3)} ${(1 / Math.sqrt(ls)).toFixed(3)}) translate(19 0)`);
  }

  const slots = dom.impacts?.children;
  if (slots) for (let s = 0; s < slots.length; s++) {
    const g = slots[s], im = frame.impacts[s];
    if (!g) continue;
    if (!im) { g.setAttribute("opacity", "0"); continue; }
    setPose(g, 1 - easeInCubic(im.u), `translate(${im.x.toFixed(1)} ${im.y.toFixed(1)})`);
    const ell = g.children[0], bSc = 0.4 + easeOutBack(Math.min(1, im.u * 2.8), 1.6) * 0.96;
    if (ell) { ell.setAttribute("rx", (16 + easeOutCubic(im.u) * 62).toFixed(1)); ell.setAttribute("ry", (7 + easeOutCubic(im.u) * 22).toFixed(1)); ell.setAttribute("stroke-width", (2.6 * (1 - im.u * 0.6)).toFixed(2)); }
    for (let k = 0; k < IMPACT_RAYS.length; k++) {
      const ray = IMPACT_RAYS[k], p = g.children[k + 1]; if (!ray || !p) continue;
      const r0 = 8 * bSc, r1 = (ray.major ? 38 : 22) * bSc;
      p.setAttribute("d", `M ${(ray.cos * r0).toFixed(1)} ${(ray.sin * r0).toFixed(1)} L ${(ray.cos * r1).toFixed(1)} ${(ray.sin * r1).toFixed(1)}`);
    }
  }
  setShout(dom.shout1, t, 2.00, 2.70, 434, 68, -7, reduced);
  setShout(dom.shout2, t, 2.84, 3.58, 166, 68, 6, reduced);
  setShout(dom.shout3, t, 3.68, 4.66, 300, 52, -2, reduced);
}

export function SwarmStage({ box, brand, uid, reduced, onComplete }: SwarmStageProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const initBoxRef = useRef(box);
  const boxRef = useRef(box);
  boxRef.current = box;
  const doneRef = useRef(onComplete);
  doneRef.current = onComplete;

  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const dom = collectDom(root), frames = getSwarmFrames(), pal = readSwarmCanvasPalette(root);
    const ctx = dom.canvas?.getContext("2d") ?? null;
    const sprite = ctx ? renderBrandSpriteCanvas(brand, pal) : null;
    const lastCount = { value: -1 };
    const audio = createMemeAudioCue("swarm");
    if (reduced) {
      applyFrame(dom, frames, 4.25, boxRef.current, true, ctx, pal, sprite, lastCount);
      audio.playReduced();
      const timer = window.setTimeout(() => { doneRef.current(); }, 1200);
      return () => { window.clearTimeout(timer); audio.stop(80); };
    }
    applyFrame(dom, frames, 0, boxRef.current, false, ctx, pal, sprite, lastCount);
    audio.sync(0);
    let raf = 0, startTs: number | null = null, stopped = false;
    const step = (now: number): void => {
      if (stopped) return;
      if (startTs === null) startTs = now;
      const t = Math.min(SWARM_DUR, (now - startTs) / 1000);
      applyFrame(dom, frames, t, boxRef.current, false, ctx, pal, sprite, lastCount);
      audio.sync(t);
      if (t >= SWARM_DUR) { stopped = true; doneRef.current(); return; }
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => { stopped = true; window.cancelAnimationFrame(raf); audio.stop(80); };
  }, [brand, reduced]);

  const fHero = `pencil-swarm-${uid}`, fFx = `pencil-swarm-fx-${uid}`;
  const initBox = initBoxRef.current;
  const initX = (initBox.heroOriginX + initBox.shiftX).toFixed(2), initY = (initBox.heroOriginY + initBox.shiftY).toFixed(2);
  const initScale = (HERO_SCALE * initBox.startScale).toFixed(4);

  return (
    <div ref={rootRef} className="tm-stage" data-testid="trait-meme-swarm" data-brand={brand.id}
      data-hero-diameter={Math.round(box.heroDiameterPx * box.startScale)} data-stage-width={Math.round(box.width)}
      data-stage-height={Math.round(box.height)} data-live-count="0"
      style={{ position: "fixed", left: box.left, top: box.top, width: box.width, height: box.height, pointerEvents: "none" }}>
      <svg className="tm-stage-svg" viewBox="0 0 600 375" role="img" aria-label="Animation Trait Mega Swarm">
        <defs><filter id={fHero} x="-25%" y="-25%" width="150%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.044" numOctaves={2} seed={2} result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale={1.6} /></filter></defs>
        <g data-el="cam">
          <g data-el="whirlArcs" filter={`url(#${fHero})`} opacity={0}>
            <ellipse cx="300" cy="94" rx="92" ry="17" className="tm-amber" strokeWidth={1.9} strokeDasharray="28 18" opacity={0.65} />
            <ellipse cx="300" cy="94" rx="68" ry="11" className="tm-ink" strokeWidth={1.4} strokeDasharray="16 20" opacity={0.35} />
          </g>
          <g data-el="hero" transform={`translate(${initX} ${initY}) scale(${initScale} ${initScale}) translate(-50 -50)`}>
            <g data-el="hairBack" filter={`url(#${fHero})`} opacity={0}>
              <path fill="var(--xqc-blonde-sh, #E4C572)" stroke="var(--tm-trait-ink, #181613)" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" d="M11 26 C4 36, 1 52, 4 64 C9 60, 12 52, 14 40 Z" />
              <path fill="var(--xqc-blonde-sh, #E4C572)" stroke="var(--tm-trait-ink, #181613)" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" d="M89 26 C96 36, 99 52, 96 64 C91 60, 88 52, 86 40 Z" />
            </g>
            <g filter={`url(#${fHero})`}>
              <circle className="tm-trait-fill" cx="50" cy="50" r="43" />
              <circle className="tm-trait-ink" cx="50" cy="50" r="43" strokeWidth={3.2} />
              <circle data-el="nib" className="tm-amber-fill" cx="50" cy="7" r="3.3" opacity={0} />
            </g>
            <g data-el="face" filter={`url(#${fHero})`}>
              <g data-el="eyesPill"><path className="tm-trait-ink" d="M40 39 v13" strokeWidth={5.4} /><path className="tm-trait-ink" d="M60 39 v13" strokeWidth={5.4} /></g>
              <g data-el="eyesSqueeze" opacity={0}><path className="tm-trait-ink" d="M35 40 l8 5 l-8 5" strokeWidth={3.7} /><path className="tm-trait-ink" d="M65 40 l-8 5 l8 5" strokeWidth={3.7} /></g>
              <g data-el="eyesRec" opacity={0}><path className="tm-trait-ink" d="M35 46 q6 -6 12 0" strokeWidth={3.4} /><path className="tm-trait-ink" d="M53 46 q6 -6 12 0" strokeWidth={3.4} /></g>
              <g data-el="brows" opacity={0}><path className="tm-trait-ink" d="M32 33 l11 3.5" strokeWidth={3.2} /><path className="tm-trait-ink" d="M68 33 l-11 3.5" strokeWidth={3.2} /></g>
              <path data-el="mouthCalm" className="tm-trait-ink" d="M43 63 q7 5.5 14 0" strokeWidth={3.1} opacity={0} />
              <path data-el="mouthFocus" className="tm-trait-ink" d="M45 64 h10" strokeWidth={3.1} opacity={0} />
              <path data-el="mouthPhew" className="tm-trait-ink" d="M41 65 q4.5 -3 9 0 t9 0" strokeWidth={2.9} opacity={0} />
              <g data-el="mouthShout" opacity={0}>
                <ellipse cx="50" cy="66" rx="6.4" ry="8.0" fill="var(--mouth-inside, rgba(24, 22, 19, 0.11))" stroke="var(--tm-trait-ink, #181613)" strokeWidth={3.2} />
                <path className="tm-vermilion" d="M47 71 q3 -2.2 6 0" strokeWidth={2.0} opacity={0.85} />
              </g>
            </g>
            <g data-el="hairFront" filter={`url(#${fHero})`} opacity={0}>
              <path fill="var(--xqc-blonde, #F5E2A6)" stroke="var(--tm-trait-ink, #181613)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" d="M3 57 C-2 37, 1 11, 16 -5 C27 -16, 40 -22, 53 -20 C62 -24, 72 -20, 77 -12 C90 -7, 99 10, 100 32 C100 43, 99 52, 95 59 C91 49, 89 37, 84 26 C85 35, 84 42, 79 47 C78 33, 73 19, 61 9 C59 17, 56 23, 49 27 C49 16, 46 10, 41 4 C38 14, 33 21, 25 27 C26 19, 27 14, 29 9 C20 17, 15 30, 14 46 C9 40, 6 48, 3 57 Z" />
              <path fill="var(--xqc-blonde-hi, #FFF7DA)" stroke="none" opacity={0.82} d="M21 -4 C31 -14, 44 -18, 54 -15 C45 -6, 35 1, 22 10 C19 4, 19 -1, 21 -4 Z" />
              <path fill="var(--xqc-blonde-hi, #FFF7DA)" stroke="none" opacity={0.72} d="M59 -13 C71 -10, 82 0, 88 15 C79 7, 69 0, 57 -5 Z" />
              <path className="tm-trait-ink" strokeWidth={2.1} d="M51 -20 C48 -29, 59 -31, 65 -24" />
              <path className="tm-trait-ink" strokeWidth={1.8} d="M41 4 C54 4, 70 11, 83 25" />
              <path className="tm-trait-ink" strokeWidth={1.8} d="M40 4 C28 7, 17 17, 9 35" />
              <path className="tm-amber" strokeWidth={1.5} opacity={0.58} d="M32 -10 C45 -15, 61 -12, 76 -2" />
            </g>
            <g data-el="vein" opacity={0} filter={`url(#${fHero})`}><path className="tm-vermilion" strokeWidth={2.3} d="M78 16 q3 4 7 3 M86 21 q-3 4 -1 8 M78 27 q3 -3 1 -7 M72 20 q4 2 5 -3" /></g>
            <g data-el="shoutWaves" opacity={0} filter={`url(#${fHero})`}><path className="tm-vermilion" strokeWidth={2.1} d="M98 48 q6 6 0 12 M105 44 q9 10 0 20" /></g>
            <path data-el="sweat" className="tm-trait-fill tm-trait-ink" d="M88 22 q5 7 0 11 q-5 -4 0 -11 z" strokeWidth={2.2} opacity={0} />
          </g>
        </g>
      </svg>
      <canvas data-el="canvas" className="tm-stage-layer" width={1200} height={750} aria-hidden="true" />
      <svg className="tm-stage-layer" viewBox="0 0 600 375" aria-hidden="true">
        <defs><filter id={fFx} x="-25%" y="-25%" width="150%" height="150%"><feTurbulence type="fractalNoise" baseFrequency="0.044" numOctaves={2} seed={3} result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale={1.5} /></filter></defs>
        <g data-el="fxCam">
          <g data-el="lassoGroup" filter={`url(#${fFx})`} opacity={0}>
            <path data-el="lassoTrail" className="tm-amber" strokeWidth={5.6} opacity={0} />
            <path data-el="lassoOuter" className="tm-ink" strokeWidth={4.4} />
            <path data-el="lassoInner" className="tm-amber" strokeWidth={2.4} />
            <g data-el="lassoLoop">
              <ellipse cx="0" cy="0" rx="22" ry="10.5" className="tm-ink" strokeWidth={4.2} />
              <ellipse cx="0" cy="0" rx="22" ry="10.5" className="tm-amber" strokeWidth={2.2} />
              <circle cx="-21" cy="0" r="3.4" fill="var(--surface, #FFFFFF)" stroke="var(--fg, #181613)" strokeWidth={2.2} />
            </g>
          </g>
          <g data-el="hand" filter={`url(#${fFx})`} opacity={0}>
            <circle className="tm-trait-fill tm-ink" style={{ fill: "var(--tm-trait-fill, #FFFFFF)" }} cx="0" cy="0" r="6.2" strokeWidth={2.6} />
            <circle className="tm-trait-ink" cx="0" cy="0" r="4.8" strokeWidth={1.4} opacity={0.72} />
          </g>
          <g data-el="impacts" filter={`url(#${fFx})`}>
            {[0, 1].map((slot) => (
              <g key={slot} opacity={0}><ellipse cx="0" cy="0" rx="16" ry="7" className="tm-amber" />{IMPACT_RAYS.map((ray, k) => <path key={k} className={ray.major ? "tm-vermilion" : "tm-amber"} strokeWidth={ray.major ? 2.8 : 2.1} />)}</g>
            ))}
          </g>
          <g data-el="shout1" opacity={0}><path className="tm-vermilion" strokeWidth={2.4} d="M-76 -16 l-10 -6 M-78 0 h-11 M76 -14 l10 -7 M78 2 h11" /><text x="0" y="0" textAnchor="middle" fill="var(--fg, #181613)" fontFamily="var(--font-sans)" fontSize="25" fontWeight="800" letterSpacing="-0.03em">SWARM IT<tspan fill="var(--ink-vermilion, var(--ink-coral, #B8333A))">!</tspan></text></g>
          <g data-el="shout2" opacity={0}><path className="tm-amber" strokeWidth={2.5} d="M-84 -15 l-12 -8 M-86 2 h-12 M84 -15 l12 -8 M86 2 h12" /><text x="0" y="0" textAnchor="middle" fill="var(--fg, #181613)" fontFamily="var(--font-sans)" fontSize="28" fontWeight="850" letterSpacing="-0.035em">SWARM IT<tspan fill="var(--ink-vermilion, var(--ink-coral, #B8333A))">!!</tspan></text></g>
          <g data-el="shout3" opacity={0}><path className="tm-vermilion" strokeWidth={2.6} d="M-112 -18 l-14 -9 M-116 0 h-14 M112 -18 l14 -9 M116 0 h14 M0 -30 v-11" /><text x="0" y="0" textAnchor="middle" fill="var(--fg, #181613)" fontFamily="var(--font-sans)" fontSize="31" fontWeight="900" letterSpacing="-0.035em">MEGA <tspan fill="var(--ink-vermilion, var(--ink-coral, #B8333A))">SWARM!</tspan></text></g>
        </g>
      </svg>
      <div data-el="counter" className="tm-counter" data-hot="false">
        <span className="tm-counter-icon"><BrandBadgeIcon brand={brand} size={12} /></span>
        <span className="tm-counter-val" data-el="counterVal">×0</span>
      </div>
    </div>
  );
}

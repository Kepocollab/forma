import { useEffect, useId, useRef, useState, type JSX, type RefObject } from "react";
import { TraitFigure } from "@/components/companion/trait/TraitFigure";
import { hydrateActorOutfit } from "@/openui/components/outils/cadre/traitHandoff";
import { getDrawStats, subscribeDrawEngine } from "@/openui/components/outils/cadre/traitDrawEngine";
import "@/styles/trait.css";

export interface NotebookDrawStageProps {
  boxRef: RefObject<HTMLDivElement | null>;
  shellRef: RefObject<HTMLDivElement | null>;
  paperRef: RefObject<HTMLDivElement | null>;
  wiresRef: RefObject<(HTMLDivElement | null)[]>;
  active: boolean;
  reduced: boolean;
  onComplete: () => void;
}

const TOTAL_S = 2.45;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOut = (t: number) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const seg = (t: number, t0: number, t1: number) => clamp((t - t0) / (t1 - t0), 0, 1);

/**
 * 120 Hz synchronized Trait avatar drawing choreography for NotebookBoard.
 * Traces the outline -> sweeps UP the 11 spirals -> reveals paper & rows -> perches at top-right (0px occlusion).
 */
export function NotebookDrawStage({ boxRef, shellRef, paperRef, wiresRef, active, reduced, onComplete }: NotebookDrawStageProps): JSX.Element {
  const uid = useId().replace(/:/g, "");
  const sketchRef = useRef<SVGSVGElement | null>(null);
  const outlineRef = useRef<SVGPathElement | null>(null);
  const marginRef = useRef<SVGPathElement | null>(null);
  const carrierRef = useRef<HTMLDivElement | null>(null);
  const doneRef = useRef(onComplete);
  doneRef.current = onComplete;
  const [queueReady, setQueueReady] = useState(() => !active || reduced);

  useEffect(() => {
    if (!active || reduced) { setQueueReady(true); return; }
    const shell = shellRef.current, sk = sketchRef.current, car = carrierRef.current;
    if (shell) shell.style.opacity = "0";
    if (sk) sk.style.opacity = "0";
    if (car) car.style.opacity = "0";
    const isIdle = () => { const s = getDrawStats(); return !s.active && s.queueLength === 0 && !document.querySelector('.outil-frame[data-draw-state="pending"], .outil-frame[data-draw-state="drawing"]'); };
    let cancelled = false, raf1 = 0, raf2 = 0, poll = 0;
    let unsub: (() => void) | undefined;
    const stop = () => { if (poll) { clearInterval(poll); poll = 0; } unsub?.(); unsub = undefined; };
    const ready = () => { if (cancelled) return; stop(); setQueueReady(true); };
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (cancelled) return;
        if (isIdle()) { ready(); return; }
        unsub = subscribeDrawEngine(() => { if (!cancelled && isIdle()) ready(); });
        poll = window.setInterval(() => { if (!cancelled && isIdle()) ready(); }, 120);
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); if (poll) clearInterval(poll); unsub?.(); };
  }, [active, reduced, shellRef]);

  useEffect(() => {
    const sk = sketchRef.current, out = outlineRef.current, marg = marginRef.current, carrier = carrierRef.current;
    const shell = shellRef.current, paper = paperRef.current, box = boxRef.current;
    if (!sk || !out || !marg || !carrier || !shell || !paper || !box) return;
    if (active && !reduced && !queueReady) {
      shell.style.opacity = "0";
      sk.style.opacity = "0";
      carrier.style.opacity = "0";
      return;
    }

    const stage = carrier.querySelector<HTMLElement>(".trait-stage");
    const rootLayer = carrier.querySelector<HTMLElement>(".trait-root-layer");
    const faceLayer = carrier.querySelector<HTMLElement>(".trait-face-layer");
    const eyesLayer = carrier.querySelector<HTMLElement>(".trait-eyes-layer");
    const nib = carrier.querySelector<SVGGElement>(".trait-nib");

    const setSettled = () => {
      if (!getDrawStats().active) delete document.documentElement.dataset.formaNotebookDrawing;
      sk.style.opacity = "0";
      shell.style.opacity = "1"; shell.style.transform = "";
      paper.style.opacity = "1"; paper.style.clipPath = "none";
      wiresRef.current.forEach((w) => { if (w) { w.style.opacity = "1"; w.style.transform = ""; } });
      // Hide temporary drawing carrier so only the single DesktopCompanion stays visible (0 doubling).
      carrier.style.opacity = "0";
      carrier.style.pointerEvents = "none";
      if (stage) {
        stage.classList.remove("s-work");
        stage.dataset.eyes = "neutral"; stage.dataset.mouth = "smile"; stage.dataset.brows = "none";
      }
      if (rootLayer) rootLayer.style.transform = "";
    };

    if (!active || reduced) { setSettled(); return; }

    document.documentElement.dataset.formaNotebookDrawing = "true";
    hydrateActorOutfit(carrier);
    carrier.style.opacity = "1";
    const outLen = out.getTotalLength();
    const margLen = marg.getTotalLength();
    out.style.strokeDasharray = String(outLen);
    marg.style.strokeDasharray = String(margLen);

    // Measure box & companion home spot ONCE before rAF loop (zero layout thrashing, zero teleport).
    const initRect = box.getBoundingClientRect();
    const sxScale = (initRect.width || 468) / 468;
    const syScale = (initRect.height || 472) / 472;
    const compRect = document.querySelector<HTMLElement>('[data-testid="desktop-companion-orb"] .trait-body')?.getBoundingClientRect();
    const homeX = compRect ? (compRect.left + compRect.width / 2 - initRect.left) / sxScale : 482;
    const homeY = compRect ? (compRect.top + compRect.height / 2 - initRect.top) / syScale : -10;
    const LUT_N = 96;
    const lutX = new Float32Array(LUT_N + 1);
    const lutY = new Float32Array(LUT_N + 1);
    for (let i = 0; i <= LUT_N; i += 1) {
      const pt = out.getPointAtLength((outLen * i) / LUT_N);
      lutX[i] = pt.x;
      lutY[i] = pt.y;
    }
    const sampleOut = (u: number): [number, number] => {
      const f = clamp(u, 0, 1) * LUT_N;
      const i0 = Math.min(LUT_N - 1, Math.floor(f));
      const frac = f - i0;
      return [lutX[i0]! + (lutX[i0 + 1]! - lutX[i0]!) * frac, lutY[i0]! + (lutY[i0 + 1]! - lutY[i0]!) * frac];
    };

    let t = 0, lastNow = performance.now(), raf = 0, doneFired = false;
    let smoothX = homeX * sxScale, smoothY = homeY * syScale, velX = 0, velY = 0, smoothTilt = 0, smoothGx = 0, smoothGy = 0.25;

    const onVis = () => { if (!document.hidden) lastNow = performance.now(); };
    document.addEventListener("visibilitychange", onVis);

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      t = Math.min(TOTAL_S, t + dt);

      const pOut = easeInOut(seg(t, 0.06, 0.90));
      out.style.strokeDashoffset = (outLen * (1 - pOut)).toFixed(2);
      marg.style.strokeDashoffset = (margLen * (1 - easeOut(seg(t, 0.98, 1.44)))).toFixed(2);

      const pMat = easeOut(seg(t, 0.92, 1.50));
      shell.style.opacity = pMat.toFixed(3);
      shell.style.transform = `scale(${lerp(0.988, 1, pMat).toFixed(4)})`;
      const clipTop = (1 - easeOut(seg(t, 0.96, 1.54))) * 100;
      paper.style.clipPath = clipTop > 0.2 ? `inset(${clipTop.toFixed(1)}% 0 0 0 round 4px 12px 12px 4px)` : "none";
      paper.style.opacity = easeOut(seg(t, 0.92, 1.24)).toFixed(3);

      const pSpine = seg(t, 0.90, 1.46);
      wiresRef.current.forEach((w, i) => {
        if (!w) return;
        const rev = 10 - i;
        const wp = easeOut(seg(pSpine, (rev / 11) * 0.78, (rev / 11) * 0.78 + 0.22));
        w.style.opacity = wp.toFixed(3);
        w.style.transform = `translate3d(${lerp(-8, 0, wp).toFixed(1)}px, 0, 0) scale(${lerp(0.8, 1, wp).toFixed(3)})`;
      });

      sk.style.opacity = (1 - easeOut(seg(t, 1.55, 2.02))).toFixed(3);

      let ax = homeX, ay = homeY, working = true;
      if (t < 0.10) {
        const p = easeOut(seg(t, 0, 0.10)); ax = lerp(homeX, 14, p); ay = lerp(homeY, 2, p);
      } else if (t <= 0.90) {
        [ax, ay] = sampleOut(pOut * 0.76);
      } else if (t <= 1.46) {
        const p = easeInOut(seg(t, 0.90, 1.46));
        const [px] = sampleOut(0.76 + p * 0.24);
        ax = px + 12 + Math.sin(p * Math.PI * 11) * 4; ay = lerp(446, 28, p);
      } else if (t <= 2.10) {
        const p = seg(t, 1.46, 2.10), rf = p * 4, idx = Math.min(3, Math.floor(rf)), rp = rf - idx;
        const ys = [32, 74, 114, 154];
        const even = idx % 2 === 0;
        ax = lerp(even ? 56 : 332, even ? 332 : 56, easeInOut(rp));
        ay = lerp(ys[idx]!, ys[Math.min(3, idx + 1)]!, easeInOut(seg(rp, 0.72, 1)));
      } else {
        const p = easeInOut(seg(t, 2.10, 2.42));
        ax = lerp(56, homeX, p); ay = lerp(154, homeY, p) - Math.sin(p * Math.PI) * 26;
        working = false;
      }

      const tx = (ax + (working ? 16 : 0)) * sxScale;
      const ty = (ay + (working ? -18 : 0)) * syScale;
      const follow = 1 - Math.exp(-dt * 24);
      const nx = smoothX + (tx - smoothX) * follow, ny = smoothY + (ty - smoothY) * follow;
      velX += ((nx - smoothX) / Math.max(0.004, dt) - velX) * (1 - Math.exp(-dt * 14));
      velY += ((ny - smoothY) / Math.max(0.004, dt) - velY) * (1 - Math.exp(-dt * 14));
      smoothX = nx; smoothY = ny;

      const ds = 1 - Math.exp(-dt * 14);
      smoothTilt += ((working ? clamp(velX * 0.014, -11, 11) : 0) - smoothTilt) * ds;
      smoothGx += ((working ? clamp(velX * 0.0018, -0.85, 0.85) : -0.35) - smoothGx) * ds;
      smoothGy += ((working ? clamp(velY * 0.0018 + 0.35, -0.85, 0.85) : 0.25) - smoothGy) * ds;

      carrier.style.transform = `translate3d(${smoothX.toFixed(1)}px, ${smoothY.toFixed(1)}px, 0)`;
      if (rootLayer) rootLayer.style.transform = `rotate(${smoothTilt.toFixed(2)}deg)`;
      if (faceLayer) faceLayer.style.transform = `translate3d(${(smoothGx * 2.2).toFixed(2)}px, ${(smoothGy * 1.8).toFixed(2)}px, 0)`;
      if (eyesLayer) eyesLayer.style.transform = `translate3d(${(smoothGx * 3.4).toFixed(2)}px, ${(smoothGy * 2.6).toFixed(2)}px, 0)`;
      if (nib && working) nib.style.transform = `rotate(${(215 + Math.sin(t * 20) * 9).toFixed(1)}deg)`;

      if (stage) {
        if (working) {
          stage.classList.add("s-work");
          stage.dataset.eyes = "neutral"; stage.dataset.mouth = "tongue"; stage.dataset.brows = "focus";
        } else {
          stage.classList.remove("s-work");
          stage.dataset.eyes = "happy"; stage.dataset.mouth = "grin"; stage.dataset.brows = "none";
          if (!doneFired && t >= 2.34) {
            doneFired = true;
            stage.classList.add("f-done");
            window.setTimeout(() => {
              stage.classList.remove("f-done");
              stage.dataset.eyes = "neutral"; stage.dataset.mouth = "smile";
            }, 1200);
          }
        }
      }

      const arrived = Math.hypot(smoothX - homeX * sxScale, smoothY - homeY * syScale) < 2.5;
      if (t >= TOTAL_S && (arrived || Math.hypot(velX, velY) < 4)) {
        setSettled();
        doneRef.current();
        return;
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      if (!getDrawStats().active) delete document.documentElement.dataset.formaNotebookDrawing;
    };
  }, [active, reduced, queueReady, boxRef, shellRef, paperRef, wiresRef]);

  return (
    <>
      <svg ref={sketchRef} className="nb-board-sketch" viewBox="-16 -16 500 504" preserveAspectRatio="none" aria-hidden="true">
        <g>
          <path ref={outlineRef} className="nb-board-sketch-line" vectorEffect="non-scaling-stroke" d="M 14 2 L 452 2 Q 466 2 466 18 L 466 454 Q 466 470 450 470 L 14 470 Q 2 470 2 456 L 2 16 Q 2 2 14 2 Z" />
          <path ref={marginRef} className="nb-board-sketch-margin" vectorEffect="non-scaling-stroke" d="M 52 56 L 52 430" />
        </g>
      </svg>
      <div ref={carrierRef} className="nb-avatar-carrier" style={active && !reduced && !queueReady ? { opacity: 0 } : undefined} aria-hidden="true">
        <span className="trait-slot" data-ready="true">
          <span className="trait-body"><TraitFigure uid={`nb-${uid}`} /></span>
        </span>
      </div>
    </>
  );
}

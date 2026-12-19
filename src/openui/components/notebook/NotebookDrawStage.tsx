import { useEffect, useLayoutEffect, useRef, useState, type JSX, type RefObject } from "react";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import {
  applyDrawSize, computeActorSafeMargins, computeOutsideCardSpot, createDrawActor,
  findLiveCompanionSlot, hydrateActorOutfit, readCompanionSpot, setDrawingActorLock,
} from "@/openui/components/outils/cadre/traitHandoff";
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

const TOTAL_S = 2.62;
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOut = (t: number) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const seg = (t: number, t0: number, t1: number) => clamp((t - t0) / (t1 - t0), 0, 1);

function readBoxMetrics(box: HTMLElement) {
  const rect = box.getBoundingClientRect();
  return { rect, sx: (rect.width || 468) / 468, sy: (rect.height || 472) / 472 };
}

function isEngineIdle(): boolean {
  const s = getDrawStats();
  return !s.active && s.queueLength === 0
    && document.documentElement.dataset.formaOutilDrawing !== "true"
    && !document.querySelector('.outil-frame[data-draw-state="pending"], .outil-frame[data-draw-state="drawing"]');
}

/**
 * 120 Hz synchronized Trait avatar drawing choreography for NotebookBoard.
 * Reuses the singleton fixed-position draw actor (z:330) so Trait never traps inside z:72 overlays.
 */
export function NotebookDrawStage({ boxRef, shellRef, paperRef, wiresRef, active, reduced, onComplete }: NotebookDrawStageProps): JSX.Element {
  const sketchRef = useRef<SVGSVGElement | null>(null);
  const outlineRef = useRef<SVGPathElement | null>(null);
  const marginRef = useRef<SVGPathElement | null>(null);
  const doneRef = useRef(onComplete);
  doneRef.current = onComplete;
  const [queueReady, setQueueReady] = useState(() => !active || reduced);

  useIsoLayoutEffect(() => {
    const shell = shellRef.current, sk = sketchRef.current, box = boxRef.current;
    if (!active || reduced) {
      if (box) delete box.dataset.drawing;
      setQueueReady(true);
      return;
    }
    if (box) box.dataset.drawing = "true";
    if (shell) shell.style.opacity = "0";
    if (sk) sk.style.opacity = "0";
    let cancelled = false, raf1 = 0, raf2 = 0, poll = 0;
    let unsub: (() => void) | undefined;
    const stop = () => { if (poll) { clearInterval(poll); poll = 0; } unsub?.(); unsub = undefined; };
    const ready = () => { if (cancelled) return; stop(); setQueueReady(true); };
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (cancelled) return;
        if (isEngineIdle()) { ready(); return; }
        unsub = subscribeDrawEngine(() => { if (!cancelled && isEngineIdle()) ready(); });
        poll = window.setInterval(() => { if (!cancelled && isEngineIdle()) ready(); }, 120);
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); stop(); };
  }, [active, reduced, boxRef, shellRef]);

  useEffect(() => {
    const sk = sketchRef.current, out = outlineRef.current, marg = marginRef.current;
    const shell = shellRef.current, paper = paperRef.current, box = boxRef.current;
    if (!sk || !out || !marg || !shell || !paper || !box) return;
    if (active && !reduced && !queueReady) {
      shell.style.opacity = "0";
      sk.style.opacity = "0";
      return;
    }

    let owned = false;
    let rig: ReturnType<typeof createDrawActor> | null = null;
    const setSettled = () => {
      delete box.dataset.drawing;
      sk.style.opacity = "0";
      shell.style.opacity = "1"; shell.style.transform = "";
      paper.style.opacity = "1"; paper.style.clipPath = "none";
      wiresRef.current.forEach((w) => { if (w) { w.style.opacity = "1"; w.style.transform = ""; } });
      if (owned) {
        owned = false;
        rig?.hide(true);
        setDrawingActorLock("notebook", false);
      }
    };

    if (!active || reduced) { setSettled(); return; }

    rig = createDrawActor();
    const outLen = out.getTotalLength();
    const margLen = marg.getTotalLength();
    out.style.strokeDasharray = String(outLen);
    marg.style.strokeDasharray = String(margLen);

    let curBox = readBoxMetrics(box), rectDirty = false;
    const markDirty = () => { rectDirty = true; };
    const boxMo = new MutationObserver(markDirty);
    boxMo.observe(box, { attributes: true, attributeFilter: ["style", "data-dragging"] });
    window.addEventListener("resize", markDirty);
    window.addEventListener("scroll", markDirty, { capture: true, passive: true });

    const initSpot = readCompanionSpot();
    hydrateActorOutfit(rig.wrap);
    applyDrawSize(rig.wrap, initSpot);
    let actorRadius = initSpot ? (initSpot.size * initSpot.zoom) / 2 : 30;
    let homeX = initSpot ? initSpot.x : curBox.rect.right + 14;
    let homeY = initSpot ? initSpot.y : Math.max(actorRadius + 16, curBox.rect.top - 10);
    let restRot = initSpot?.rot ?? 0;
    let restFace = initSpot?.face ?? { eyes: "neutral", mouth: "smile", brows: "none" };
    let refreshedReturn = false, doneFired = false, settledFace = false, workPose = false, outfitSynced = rig.isMounted();
    let returnFrom: readonly [number, number] | null = null;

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

    // Place singleton actor at DesktopCompanion's exact center/pose BEFORE hiding the orb (0 blank/jump frames).
    rig.place(homeX, homeY, { instant: true, rot: restRot, face: restFace, radius: actorRadius });
    owned = true;
    box.dataset.drawing = "true";
    setDrawingActorLock("notebook", true);

    let t = 0, lastNow = performance.now(), raf = 0;
    const onVis = () => { if (!document.hidden) lastNow = performance.now(); };
    document.addEventListener("visibilitychange", onVis);

    const frame = (now: number) => {
      if (!rig || !box.isConnected) { setSettled(); return; }
      if (!outfitSynced && rig.isMounted()) { outfitSynced = true; hydrateActorOutfit(rig.wrap); }
      if (rectDirty) { curBox = readBoxMetrics(box); rectDirty = false; }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      t = Math.min(TOTAL_S + 0.4, t + dt);

      const pOut = easeInOut(seg(t, 0.22, 1.04));
      out.style.strokeDashoffset = (outLen * (1 - pOut)).toFixed(2);
      marg.style.strokeDashoffset = (margLen * (1 - easeOut(seg(t, 1.12, 1.56)))).toFixed(2);

      const pMat = easeOut(seg(t, 1.06, 1.62));
      shell.style.opacity = pMat.toFixed(3);
      shell.style.transform = `scale(${lerp(0.988, 1, pMat).toFixed(4)})`;
      const clipTop = (1 - easeOut(seg(t, 1.10, 1.66))) * 100;
      paper.style.clipPath = clipTop > 0.2 ? `inset(${clipTop.toFixed(1)}% 0 0 0 round 4px 12px 12px 4px)` : "none";
      paper.style.opacity = easeOut(seg(t, 1.06, 1.38)).toFixed(3);

      const pSpine = seg(t, 1.04, 1.58);
      wiresRef.current.forEach((w, i) => {
        if (!w) return;
        const rev = 10 - i;
        const wp = easeOut(seg(pSpine, (rev / 11) * 0.78, (rev / 11) * 0.78 + 0.22));
        w.style.opacity = wp.toFixed(3);
        w.style.transform = `translate3d(${lerp(-8, 0, wp).toFixed(1)}px, 0, 0) scale(${lerp(0.8, 1, wp).toFixed(3)})`;
      });

      sk.style.opacity = (1 - easeOut(seg(t, 1.68, 2.14))).toFixed(3);
      if (!workPose && t >= 0.06 && t <= 2.22) { workPose = true; rig.setWork(true); }

      if (t < 0.24) {
        const p = easeInOut(seg(t, 0, 0.24)), m = computeActorSafeMargins(actorRadius);
        const t0x = clamp(curBox.rect.left + 14 * curBox.sx + actorRadius * 0.58, m.side, Math.max(m.side, window.innerWidth - m.side));
        const t0y = clamp(curBox.rect.top + 2 * curBox.sy - actorRadius * 0.82, m.top, Math.max(m.top, window.innerHeight - m.bottom));
        rig.go(lerp(homeX, t0x, p), lerp(homeY, t0y, p));
      } else if (t <= 2.22) {
        let ax = 14, ay = 2;
        if (t <= 1.04) {
          [ax, ay] = sampleOut(pOut * 0.76);
        } else if (t <= 1.58) {
          const p = easeInOut(seg(t, 1.04, 1.58));
          const [px] = sampleOut(0.76 + p * 0.24);
          ax = px + 12 + Math.sin(p * Math.PI * 11) * 4; ay = lerp(446, 28, p);
        } else {
          const p = seg(t, 1.58, 2.22), rf = p * 4, idx = Math.min(3, Math.floor(rf)), rp = rf - idx;
          const ys = [32, 74, 114, 154];
          const even = idx % 2 === 0;
          ax = lerp(even ? 56 : 332, even ? 332 : 56, easeInOut(rp));
          ay = lerp(ys[idx]!, ys[Math.min(3, idx + 1)]!, easeInOut(seg(rp, 0.72, 1)));
        }
        rig.pen(curBox.rect.left + ax * curBox.sx, curBox.rect.top + ay * curBox.sy);
      } else {
        if (!refreshedReturn) {
          refreshedReturn = true;
          curBox = readBoxMetrics(box);
          returnFrom = rig.pos();
          rig.setWork(false);
          const liveSpot = readCompanionSpot();
          if (liveSpot) {
            applyDrawSize(rig.wrap, liveSpot);
            actorRadius = (liveSpot.size * liveSpot.zoom) / 2;
            rig.setRadius(actorRadius);
            restRot = liveSpot.rot; rig.targetRot(restRot); restFace = liveSpot.face;
            const linked = document.documentElement.dataset.linkActive === "true";
            const safe = computeOutsideCardSpot(curBox.rect, liveSpot, { width: window.innerWidth, height: window.innerHeight }, linked);
            if (safe.moved && !linked) traitActorOf(findLiveCompanionSlot())?.snapTo(safe.x, safe.y);
            homeX = safe.x; homeY = safe.y;
          }
        }
        const returnP = easeInOut(seg(t, 2.22, 2.58));
        const [rx, ry] = returnFrom ?? rig.pos();
        rig.go(lerp(rx, homeX, returnP), lerp(ry, homeY, returnP) - Math.sin(returnP * Math.PI) * 24);
        if (!doneFired && t >= 2.26) { doneFired = true; rig.cue("done"); }
        if (!settledFace && returnP >= 0.84) { settledFace = true; rig.setFace(restFace.eyes, restFace.mouth, restFace.brows); }
      }

      rig.step(dt);
      const [ax, ay] = rig.pos();
      const arrived = Math.hypot(ax - homeX, ay - homeY) < 2.2 && Math.abs(rig.tilt() - restRot) < 2.5;
      if (t >= TOTAL_S && (arrived || t >= TOTAL_S + 0.34)) {
        setSettled();
        window.dispatchEvent(new CustomEvent("forma:draw-handoff-done"));
        doneRef.current();
        return;
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      boxMo.disconnect();
      window.removeEventListener("resize", markDirty);
      window.removeEventListener("scroll", markDirty, { capture: true });
      document.removeEventListener("visibilitychange", onVis);
      delete box.dataset.drawing;
      if (owned) {
        owned = false;
        rig?.hide(true);
        setDrawingActorLock("notebook", false);
      }
    };
  }, [active, reduced, queueReady, boxRef, shellRef, paperRef, wiresRef]);

  return (
    <svg ref={sketchRef} className="nb-board-sketch" viewBox="-16 -16 500 504" preserveAspectRatio="none" aria-hidden="true">
      <g>
        <path ref={outlineRef} className="nb-board-sketch-line" vectorEffect="non-scaling-stroke" d="M 14 2 L 452 2 Q 466 2 466 18 L 466 454 Q 466 470 450 470 L 14 470 Q 2 470 2 456 L 2 16 Q 2 2 14 2 Z" />
        <path ref={marginRef} className="nb-board-sketch-margin" vectorEffect="non-scaling-stroke" d="M 52 56 L 52 430" />
      </g>
    </svg>
  );
}

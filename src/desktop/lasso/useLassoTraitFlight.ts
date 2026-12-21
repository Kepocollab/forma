/**
 * Singleton 120 Hz Trait flight controller for Forma "Tracé" (Ink Lasso).
 * Reuses `traitHandoff.ts` (`createDrawActor` + `setDrawingActorLock("lasso")`) for `activeTraits <= 1`,
 * zero `getBoundingClientRect()` in `rAF`/`pointermove`, `>= 108px` right perch, and reduced-motion parity.
 */
import { useEffect, useMemo, useRef } from "react";
import { detectWebTaskbarBottom } from "@/components/companion/trait/traitBounds";
import { clamp, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import {
  applyDrawSize, computeActorSafeMargins, computeOutsideCardSpot, createDrawActor,
  hydrateActorOutfit, readCompanionSpot, setDrawingActorLock, type CompanionSpot,
} from "@/openui/components/outils/cadre/traitHandoff";
import type { LassoPoint, LassoRect } from "./lassoTypes";

export type LassoTraitStreamPhase = "think" | "work" | "done" | "error" | "idle";
type FlightStage = "idle" | "follow" | "absorb" | "stream" | "perch" | "empty";
type DrawActor = ReturnType<typeof createDrawActor>;

export interface LassoTraitFlightController {
  readonly startFollow: (pt?: Pick<LassoPoint, "x" | "y">) => void;
  readonly updatePointer: (pt: Pick<LassoPoint, "x" | "y">, vx?: number) => void;
  readonly playAbsorb: (rect: LassoRect, onDone?: () => void) => void;
  readonly playEmptyScribble: () => void;
  readonly setStreamingPhase: (phase: LassoTraitStreamPhase) => void;
  readonly perchNearRect: (rect: LassoRect, avoidRect?: LassoRect | null) => void;
  readonly release: (instant?: boolean) => void;
}

const RIGHT_PERCH_CLEAR_PX = 108;
const ACTOR_HALF_PX = 36;
interface FlightState {
  actor: DrawActor | null; stageEl: HTMLElement | null; rootEl: HTMLElement | null;
  faceEl: HTMLElement | null; eyesEl: HTMLElement | null; nibEl: HTMLElement | SVGElement | null;
  locked: boolean; stage: FlightStage; raf: number; lastT: number; timers: number[];
  absorbing: boolean;
  pendingStreamPhase: LassoTraitStreamPhase | null;
  pendingPerch: { readonly rect: LassoRect; readonly avoidRect?: LassoRect | null } | null;
  x: number; y: number; tx: number; ty: number; tilt: number; ttilt: number; gx: number; gy: number;
  radius: number; zoom: number; size: number; halfW: number; halfH: number; homeX: number; homeY: number;
  vpW: number; vpH: number; taskbarH: number; lastPtrX: number | null;
}

const makeInitialState = (): FlightState => ({
  actor: null, stageEl: null, rootEl: null, faceEl: null, eyesEl: null, nibEl: null,
  locked: false, stage: "idle", raf: 0, lastT: 0, timers: [],
  absorbing: false, pendingStreamPhase: null, pendingPerch: null,
  x: -200, y: -200, tx: -200, ty: -200, tilt: 0, ttilt: 0, gx: 0, gy: 0,
  radius: 28, zoom: 1, size: 56, halfW: ACTOR_HALF_PX, halfH: ACTOR_HALF_PX, homeX: 120, homeY: 80, vpW: 1440, vpH: 900, taskbarH: 0, lastPtrX: null,
});

const readVp = (st: FlightState): void => {
  if (typeof window === "undefined") return;
  st.vpW = Math.max(320, window.innerWidth || 1440);
  st.vpH = Math.max(240, window.innerHeight || 900);
  st.taskbarH = detectWebTaskbarBottom();
};
const clearTimers = (st: FlightState): void => { if (typeof window !== "undefined") for (const id of st.timers) window.clearTimeout(id); st.timers.length = 0; };
const schedule = (st: FlightState, fn: () => void, ms: number): void => {
  if (typeof window === "undefined") return;
  const id = window.setTimeout(() => { st.timers = st.timers.filter((t) => t !== id); fn(); }, ms);
  st.timers.push(id);
};
const stopRaf = (st: FlightState): void => { if (st.raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(st.raf); st.raf = 0; };

function resolveParts(st: FlightState): HTMLElement | null {
  const wrap = st.actor?.wrap;
  if (!wrap) return null;
  if (st.stageEl && st.stageEl.isConnected && wrap.contains(st.stageEl)) return st.stageEl;
  st.stageEl = wrap.querySelector<HTMLElement>(".trait-stage");
  st.rootEl = st.stageEl?.querySelector<HTMLElement>(".trait-root-layer") ?? null;
  st.faceEl = st.stageEl?.querySelector<HTMLElement>(".trait-face-layer") ?? null;
  st.eyesEl = st.stageEl?.querySelector<HTMLElement>(".trait-eyes-layer") ?? null;
  st.nibEl = st.stageEl?.querySelector<HTMLElement | SVGElement>(".trait-nib") ?? null;
  return st.stageEl;
}

const clampTarget = (st: FlightState, rx: number, ry: number, minRight = 0): { x: number; y: number } => {
  const m = computeActorSafeMargins(st.radius), bottom = Math.max(m.bottom + st.taskbarH, st.vpW <= 639 ? 82 : 0);
  return { x: clamp(rx, m.left, Math.max(m.left, st.vpW - Math.max(m.right, minRight))), y: clamp(ry, m.top, Math.max(m.top, st.vpH - bottom)) };
};

function writeTransform(st: FlightState): void {
  const wrap = st.actor?.wrap;
  if (!wrap) return;
  wrap.style.transform = `translate3d(${(st.x - st.halfW).toFixed(1)}px, ${(st.y - st.halfH).toFixed(1)}px, 0)`;
  if (!resolveParts(st)) return;
  if (st.rootEl) st.rootEl.style.transform = Math.abs(st.tilt) > 0.05 ? `rotate(${st.tilt.toFixed(1)}deg)` : "";
  const u = (st.radius * 2 * 2.79) / 240;
  const gx = clamp(st.gx, -0.85, 0.85), gy = clamp(st.gy, -0.85, 0.85);
  if (st.faceEl) st.faceEl.style.transform = `translate3d(${(gx * 2.6 * u).toFixed(2)}px, ${(gy * 2 * u).toFixed(2)}px, 0)`;
  if (st.eyesEl) st.eyesEl.style.transform = `translate3d(${(gx * 4.2 * u).toFixed(2)}px, ${(gy * 3.4 * u).toFixed(2)}px, 0)`;
  if (st.nibEl) {
    if (st.stageEl?.classList.contains("s-think")) st.nibEl.style.transform = "";
    else if (st.stageEl?.classList.contains("s-work") || st.nibEl.style.transform) st.nibEl.style.transform = "rotate(215deg)";
  }
}

const setFace = (st: FlightState, eyes: string, mouth: string, brows: string): void => {
  const s = resolveParts(st);
  if (s) { s.dataset.eyes = eyes; s.dataset.mouth = mouth; s.dataset.brows = brows; }
};
const clearStage = (st: FlightState): void => {
  resolveParts(st)?.classList.remove("s-work", "s-think", "f-done", "f-spark", "f-wink", "s-sweat", "f-stopped");
  st.rootEl?.classList.remove("is-gulp", "is-hmm-shake");
};

function stepFlight(st: FlightState, now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - st.lastT) / 1000)); st.lastT = now;
  const reduced = prefersReduced(), goalTilt = reduced ? 0 : st.ttilt;
  const k = reduced ? 1 : 1 - Math.exp(-dt * 22), kt = reduced ? 1 : 1 - Math.exp(-dt * 14);
  st.x += (st.tx - st.x) * k; st.y += (st.ty - st.y) * k; st.tilt += (goalTilt - st.tilt) * kt;
  writeTransform(st);
  if (Math.hypot(st.tx - st.x, st.ty - st.y) + Math.abs(goalTilt - st.tilt) > 0.25 && !reduced && typeof requestAnimationFrame === "function") {
    st.raf = requestAnimationFrame((t) => stepFlight(st, t));
  } else { st.x = st.tx; st.y = st.ty; st.tilt = goalTilt; writeTransform(st); st.raf = 0; }
}

function driveTo(st: FlightState, x: number, y: number, tiltDeg = 0, minRight = 0): void {
  const pt = clampTarget(st, x, y, minRight), reduced = prefersReduced();
  st.tx = pt.x; st.ty = pt.y; st.ttilt = reduced ? 0 : clamp(tiltDeg, -18, 18);
  if (reduced || typeof requestAnimationFrame !== "function") { stopRaf(st); st.x = st.tx; st.y = st.ty; st.tilt = 0; writeTransform(st); return; }
  if (!st.raf) { st.lastT = typeof performance !== "undefined" ? performance.now() : Date.now(); st.raf = requestAnimationFrame((t) => stepFlight(st, t)); }
}

function acquireActor(st: FlightState, fallbackPt?: Pick<LassoPoint, "x" | "y">): DrawActor | null {
  if (typeof document === "undefined") return null;
  readVp(st);
  if (!st.locked) {
    const spot: CompanionSpot | null = readCompanionSpot(), actor = st.actor ?? createDrawActor();
    st.actor = actor; actor.wrap.style.pointerEvents = "none";
    if (spot) {
      applyDrawSize(actor.wrap, spot);
      st.size = spot.size; st.zoom = spot.zoom; st.radius = Math.max(20, (spot.size * spot.zoom) / 2); st.homeX = spot.x; st.homeY = spot.y;
    } else {
      st.size = 56; st.zoom = 1; st.radius = 28;
      const d = clampTarget(st, fallbackPt ? fallbackPt.x + 22 : st.vpW - RIGHT_PERCH_CLEAR_PX, fallbackPt ? fallbackPt.y - 22 : 68, RIGHT_PERCH_CLEAR_PX);
      st.homeX = d.x; st.homeY = d.y;
    }
    hydrateActorOutfit(actor.wrap); setDrawingActorLock("lasso", true); st.locked = true;
    st.halfW = ACTOR_HALF_PX; st.halfH = ACTOR_HALF_PX;
    const start = clampTarget(st, st.homeX, st.homeY);
    st.x = st.tx = start.x; st.y = st.ty = start.y; st.tilt = st.ttilt = 0;
    actor.place(start.x, start.y, { instant: true, rot: 0, radius: st.radius, face: spot?.face });
    resolveParts(st); writeTransform(st);
  }
  return st.actor;
}

function triggerWink(st: FlightState): void {
  if (prefersReduced()) return;
  schedule(st, () => {
    const s = resolveParts(st);
    if (!s || !st.locked || st.stage !== "perch") return;
    setFace(st, "neutral", "smile", "none"); s.classList.add("f-wink");
    schedule(st, () => { s.classList.remove("f-wink"); if (st.locked && st.stage === "perch") setFace(st, "happy", "smile", "none"); }, 440);
  }, 420);
}

/** Singleton Trait flight hook driving 120 Hz follow, gulp absorption, streaming, perching & guaranteed release. */
export function useLassoTraitFlight(active: boolean): LassoTraitFlightController {
  const stateRef = useRef<FlightState | null>(null);
  if (!stateRef.current) stateRef.current = makeInitialState();
  const prevActiveRef = useRef(active);

  const controller = useMemo<LassoTraitFlightController>(() => {
    const get = () => stateRef.current!;
    const release = (instant?: boolean): void => {
      const st = get(); stopRaf(st); clearTimers(st); clearStage(st);
      st.stage = "idle"; st.absorbing = false; st.pendingStreamPhase = null; st.pendingPerch = null;
      st.lastPtrX = null; st.gx = 0; st.gy = 0; st.tilt = 0; st.ttilt = 0;
      if (st.nibEl) st.nibEl.style.transform = "";
      st.actor?.hide(instant ?? prefersReduced());
      if (st.locked) { st.locked = false; setDrawingActorLock("lasso", false); }
    };
    const startFollow = (pt?: Pick<LassoPoint, "x" | "y">): void => {
      const st = get(); clearTimers(st); st.absorbing = false; st.pendingStreamPhase = null; st.pendingPerch = null;
      if (!acquireActor(st, pt)) return;
      clearStage(st); st.stage = "follow"; resolveParts(st)?.classList.add("s-work");
      setFace(st, "neutral", "flat", "focus"); st.gx = -0.55; st.gy = 0.5; st.lastPtrX = pt ? pt.x : null;
      if (pt) driveTo(st, pt.x + 22, pt.y - 22, 0); else writeTransform(st);
    };
    const updatePointer = (pt: Pick<LassoPoint, "x" | "y">, vx?: number): void => {
      const st = get();
      if (!st.locked) { startFollow(pt); return; }
      const dx = vx ?? (st.lastPtrX !== null ? pt.x - st.lastPtrX : 0);
      st.lastPtrX = pt.x; st.gx = -0.55; st.gy = 0.5;
      driveTo(st, pt.x + 22, pt.y - 22, clamp(dx * 0.8, -18, 18));
    };
    const flushAfterAbsorb = (): void => {
      const st = get();
      const perch = st.pendingPerch; st.pendingPerch = null;
      const stream = st.pendingStreamPhase; st.pendingStreamPhase = null;
      if (!st.locked) return;
      if (perch) {
        if (stream === "think" || stream === "work") { applyPerch(perch.rect, perch.avoidRect, false); applyStream(stream); }
        else { applyPerch(perch.rect, perch.avoidRect, true); if (stream === "done" || stream === "error") applyStream(stream); }
      } else if (stream) applyStream(stream);
    };
    const playAbsorb = (rect: LassoRect, onDone?: () => void): void => {
      const st = get(); clearTimers(st); st.pendingStreamPhase = null; st.pendingPerch = null;
      const cx = rect.x + rect.w * 0.5, cy = rect.y + rect.h * 0.5;
      if (!acquireActor(st, { x: cx, y: cy })) { st.absorbing = false; onDone?.(); return; }
      clearStage(st); st.stage = "absorb"; st.gx = 0; st.gy = 0; setFace(st, "wide", "bigo", "none"); driveTo(st, cx, cy, 0);
      if (prefersReduced()) { st.absorbing = false; setFace(st, "happy", "smile", "none"); onDone?.(); return; }
      st.absorbing = true;
      schedule(st, () => {
        if (!st.locked) return;
        const s = resolveParts(st); setFace(st, "happy", "smile", "none");
        st.rootEl?.classList.add("is-gulp"); s?.classList.add("f-spark");
        schedule(st, () => st.rootEl?.classList.remove("is-gulp"), 390);
        schedule(st, () => { s?.classList.remove("f-spark"); st.absorbing = false; flushAfterAbsorb(); }, 430);
        onDone?.();
      }, 160);
    };
    const playEmptyScribble = (): void => {
      const st = get(); clearTimers(st); st.absorbing = false; st.pendingStreamPhase = null; st.pendingPerch = null;
      if (!acquireActor(st)) return;
      clearStage(st); st.stage = "empty"; st.gx = 0; st.gy = 0; setFace(st, "neutral", "hmm", "worried");
      if (prefersReduced()) { setFace(st, "neutral", "smile", "none"); driveTo(st, st.homeX, st.homeY, 0, RIGHT_PERCH_CLEAR_PX); release(true); return; }
      st.rootEl?.classList.add("is-hmm-shake");
      schedule(st, () => {
        st.rootEl?.classList.remove("is-hmm-shake");
        if (!st.locked || st.stage !== "empty") return;
        setFace(st, "neutral", "smile", "none"); driveTo(st, st.homeX, st.homeY, 0, RIGHT_PERCH_CLEAR_PX);
        schedule(st, () => { if (st.locked && st.stage === "empty") release(); }, 360);
      }, 380);
    };
    const applyStream = (phase: LassoTraitStreamPhase): void => {
      const st = get();
      if (phase === "think" || phase === "work") {
        if (!acquireActor(st)) return;
        clearTimers(st); clearStage(st); st.stage = "stream"; st.gx = 0; st.gy = phase === "work" ? 0.35 : 0;
        resolveParts(st)?.classList.add(phase === "think" ? "s-think" : "s-work");
        setFace(st, "neutral", phase === "think" ? "hmm" : "tongue", phase === "work" ? "focus" : "none"); writeTransform(st); return;
      }
      if (!st.locked) return;
      clearTimers(st); clearStage(st); st.gx = 0; st.gy = 0;
      if (phase === "done") {
        st.stage = "perch"; setFace(st, "happy", "smile", "none");
        if (!prefersReduced()) {
          const s = resolveParts(st); s?.classList.add("f-done");
          schedule(st, () => s?.classList.remove("f-done"), 900);
        }
        triggerWink(st);
      } else { st.stage = "perch"; setFace(st, "neutral", "hmm", "worried"); }
      writeTransform(st);
    };
    const setStreamingPhase = (phase: LassoTraitStreamPhase): void => {
      const st = get();
      if (phase === "idle") { st.absorbing = false; st.pendingStreamPhase = null; st.pendingPerch = null; release(); return; }
      if (phase === "error" && st.absorbing) {
        clearTimers(st); st.absorbing = false; st.pendingStreamPhase = null; st.pendingPerch = null;
        applyStream("error"); return;
      }
      if (st.absorbing) { st.pendingStreamPhase = phase; return; }
      applyStream(phase);
    };
    const applyPerch = (rect: LassoRect, avoidRect?: LassoRect | null, withWink = true): void => {
      const st = get(); clearTimers(st);
      if (!acquireActor(st, { x: rect.x + rect.w, y: rect.y })) return;
      clearStage(st); st.stage = "perch"; st.gx = 0; st.gy = 0;
      let target = clampTarget(st, rect.x + rect.w - 22, rect.y - st.radius - 10, RIGHT_PERCH_CLEAR_PX);
      if (avoidRect) {
        const home: CompanionSpot = { x: target.x, y: target.y, zoom: st.zoom, size: st.size, rot: 0, face: { eyes: "happy", mouth: "smile", brows: "none" } };
        const out = computeOutsideCardSpot({ left: avoidRect.x, top: avoidRect.y, right: avoidRect.x + avoidRect.w, bottom: avoidRect.y + avoidRect.h }, home, { width: st.vpW, height: st.vpH });
        target = clampTarget(st, out.x, out.y, RIGHT_PERCH_CLEAR_PX);
      }
      setFace(st, "happy", "smile", "none"); driveTo(st, target.x, target.y, 0, RIGHT_PERCH_CLEAR_PX);
      if (withWink) triggerWink(st);
    };
    const perchNearRect = (rect: LassoRect, avoidRect?: LassoRect | null): void => {
      const st = get();
      if (st.absorbing) { st.pendingPerch = { rect, avoidRect }; return; }
      applyPerch(rect, avoidRect, true);
    };
    return { startFollow, updatePointer, playAbsorb, playEmptyScribble, setStreamingPhase, perchNearRect, release };
  }, []);

  useEffect(() => {
    const was = prevActiveRef.current; prevActiveRef.current = active;
    if (active) readVp(stateRef.current!);
    else if (was && stateRef.current!.stage !== "absorb" && stateRef.current!.stage !== "stream") controller.release();
  }, [active, controller]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => readVp(stateRef.current!);
    const onBlur = () => {
      const cur = stateRef.current;
      if (cur?.locked && (cur.stage === "follow" || cur.stage === "empty" || cur.stage === "idle")) controller.release(true);
    };
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("blur", onBlur);
    return () => { window.removeEventListener("resize", onResize); window.removeEventListener("blur", onBlur); controller.release(true); };
  }, [controller]);

  return controller;
}

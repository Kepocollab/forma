/* Moteur singleton de tracé par Trait : 6 actes, suivi amorti, file ordonnée, résilience & garde Escape. */
import { clamp, emitOutilToast, lerp, prefersReduced } from "./outilKit";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import { applyLayerBox, applySketchFrame, computeSafeTraitPerch, evaluateDrawPen, isElementAnimating, isFinitePoint, measureLiveDrawGeometry, mountSketchBundle, runGlideAndHide, shouldIgnoreDrawEscape, waitNotebookIdle, type DrawEnginePhase, type InkCursor, type PerchRect } from "./traitDrawPerch";
import { clearDrawArtifacts, mountRecoverCard, setDrawNote } from "./traitDrawRecover";
import { applyDrawSize, computeActorSafeMargins, computeOutsideCardSpot, createDrawActor, findLiveCompanionSlot, hydrateActorOutfit, isNotebookDrawingActive, readCompanionSpot, setDrawingActorLock, type CompanionSpot } from "./traitHandoff";

export { computeSafeTraitPerch, type PerchRect };
export type DrawScenario = "normal" | "rafale" | "lent" | "coupure" | "error_before";
export type DrawState = "pending" | "drawing" | "drawn" | "failed";
export interface DrawRequest {
  readonly toolId: string; readonly frameEl: HTMLElement; readonly stageEl: HTMLElement; readonly objEl: HTMLElement;
  readonly perchEl?: HTMLElement | null; readonly onSignature?: () => void;
  readonly onStateChange?: (state: DrawState, drawMs?: number) => void; readonly force?: boolean; readonly scenario?: DrawScenario;
}
export interface DrawStats {
  readonly lastMs: Readonly<Record<string, number>>; readonly queueLength: number;
  readonly currentId: string | null; readonly scenario: DrawScenario; readonly active: boolean;
}
export interface FormaTraitDrawController {
  setScenario: (s: DrawScenario) => void; getScenario: () => DrawScenario; getStats: () => DrawStats;
  stopCurrent: () => void; redraw: (toolId: string) => void; cancel: (toolId?: string) => void;
}
declare global { interface Window { __FORMA_TRAIT_DRAW__?: FormaTraitDrawController; } }

const listeners = new Set<() => void>(), registry = new Map<string, DrawRequest>();
const ENG = { queue: [] as DrawRequest[], current: null as DrawRequest | null, scenario: "normal" as DrawScenario, phase: "idle" as DrawEnginePhase, stopReq: false, cancelToken: 0, lastMs: {} as Record<string, number>, pumping: false, abortCurrent: null as (() => void) | null };
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeIO = (t: number) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const seg = (t: number, a: number, b: number) => (b <= a ? 1 : clamp((t - a) / (b - a), 0, 1));
const notify = () => listeners.forEach((fn) => fn());
const isEn = () => typeof document !== "undefined" && (document.documentElement.lang ?? "").toLowerCase().startsWith("en");
const isLinked = () => typeof document !== "undefined" && document.documentElement.dataset.linkActive === "true";
const emitHandoffDone = () => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("forma:draw-handoff-done")); };

let actor: ReturnType<typeof createDrawActor> | null = null;
const ensureActor = () => (typeof document === "undefined" ? null : actor && actor.wrap.isConnected ? actor : (actor = createDrawActor()));

function settleRequest(req: DrawRequest, withSig: boolean, drawMs?: number, hardClear = false): void {
  clearDrawArtifacts(req, hardClear); req.frameEl.dataset.drawState = "drawn";
  if (typeof drawMs === "number") { const ms = Math.round(drawMs); req.frameEl.dataset.drawMs = String(ms); ENG.lastMs[req.toolId] = ms; }
  req.onStateChange?.("drawn", drawMs);
  if (withSig && !prefersReduced()) req.onSignature?.();
  notify();
}

function showRecover(req: DrawRequest): void {
  mountRecoverCard(req, {
    onFailedState: () => { req.onStateChange?.("failed"); notify(); },
    onRetry: () => { if (req.frameEl.isConnected) { req.frameEl.dataset.drawState = "pending"; req.onStateChange?.("pending"); enqueueOutilDraw({ ...req, force: true, scenario: "normal" }, true); } },
    onLocal: () => { if (req.frameEl.isConnected) settleRequest(req, true, 0, true); },
  });
}

function glideAndHide(rig: NonNullable<typeof actor>, px: number, py: number, ms: number, token: number, handoffLinked: boolean, done: () => void): void {
  ENG.phase = "gliding";
  runGlideAndHide({
    rig, px, py, ms, isCancelled: () => token !== ENG.cancelToken,
    handoffLinked: () => handoffLinked && ENG.queue.length === 0,
    onRegisterAbort: (fn) => { ENG.abortCurrent = fn; },
    onDone: (didHandoff) => {
      if (token === ENG.cancelToken) {
        ENG.phase = "idle"; ENG.abortCurrent = null;
        setDrawingActorLock("outil", ENG.queue.length > 0);
        if (didHandoff) emitHandoffDone();
      }
      done();
    },
  });
}

function runDraw(req: DrawRequest): Promise<void> {
  return new Promise((rawResolve) => {
    let settled = false;
    const resolve = () => { if (!settled) { settled = true; ENG.abortCurrent = null; rawResolve(); } };
    const scenario = req.scenario ?? ENG.scenario;
    if (prefersReduced()) {
      if (scenario === "error_before" || scenario === "coupure") showRecover(req);
      else { settleRequest(req, false, 0, true); if (isLinked() && ENG.queue.length === 0) emitHandoffDone(); }
      resolve(); return;
    }
    const rig = ensureActor();
    if (!rig || !req.frameEl.isConnected) { settleRequest(req, false, 0, true); resolve(); return; }
    const token = ENG.cancelToken;
    const blockEl = typeof req.frameEl.closest === "function" ? req.frameEl.closest<HTMLElement>(".forma-tool-block") : null;
    const waitDeadline = performance.now() + 450;
    const launch = () => {
      if (token !== ENG.cancelToken || !req.frameEl.isConnected) { resolve(); return; }
      const waitingPlace = Boolean(blockEl && blockEl.dataset.deskPlaced !== "1");
      const waitingAnim = isElementAnimating(req.frameEl) || isElementAnimating(req.objEl) || isElementAnimating(blockEl);
      if ((waitingPlace || waitingAnim) && performance.now() < waitDeadline) {
        const r = requestAnimationFrame(launch);
        ENG.abortCurrent = () => { cancelAnimationFrame(r); resolve(); };
        return;
      }
      const homeSpot = readCompanionSpot(), radius = homeSpot ? (homeSpot.size * homeSpot.zoom) / 2 : 30, t0 = performance.now();
      hydrateActorOutfit(rig.wrap); applyDrawSize(rig.wrap, homeSpot);
      let geom = measureLiveDrawGeometry(req.objEl, req.stageEl, req.perchEl), ox = geom.objRect.left, oy = geom.objRect.top;
      const launchW = Math.max(1, geom.objRect.width), launchH = Math.max(1, geom.objRect.height);
      let penScaleX = 1, penScaleY = 1;
      let perch = computeSafeTraitPerch(geom.perchRect, geom.vp, null, radius);
      if (scenario === "error_before") {
        setDrawingActorLock("outil", true);
        rig.place(clamp(ox + geom.objRect.width / 2, 44, geom.vp.width - 44), clamp(oy + geom.objRect.height / 2, 44, geom.vp.height - 44), { radius });
        rig.cue("oops"); showRecover(req);
        const linked0 = isLinked(), dest = linked0 && homeSpot ? homeSpot : perch;
        glideAndHide(rig, dest.x, dest.y, 560, token, linked0 && Boolean(homeSpot), resolve); return;
      }
      const speed = (scenario === "rafale" ? 3 : 1) * (1 + Math.min(1, ENG.queue.length * 0.35));
      req.frameEl.dataset.drawState = "drawing"; req.onStateChange?.("drawing");
      req.objEl.style.pointerEvents = "none"; req.objEl.style.opacity = "0";
      const bundle = mountSketchBundle(req.stageEl, req.objEl, geom), { Ts, Te, END, PRE } = bundle;
      const [cx, cy] = rig.pos(), outOfBounds = cy < -40 || cy > geom.vp.height + 40 || cx < -40 || cx > geom.vp.width + 40;
      const wasOn = rig.wrap.classList.contains("is-on") && !outOfBounds;
      const startSpot: readonly [number, number] = wasOn ? [cx, cy] : homeSpot ? [homeSpot.x, homeSpot.y] : [clamp(ox + geom.objRect.width / 2, 44, geom.vp.width - 44), clamp(oy - 36, computeActorSafeMargins(radius).top, geom.vp.height - 44)];
      if (!wasOn) rig.place(startSpot[0], startSpot[1], { instant: true, rot: homeSpot?.rot ?? 0, face: homeSpot?.face, radius });
      else { rig.setOpacity(1); rig.wrap.classList.remove("is-snap-hide"); rig.wrap.classList.add("is-snap-on", "is-on"); }
      setDrawingActorLock("outil", true); ENG.phase = "drawing"; ENG.stopReq = false;
      let clockT = -PRE, last = performance.now(), raf = 0, pausedUntil = 0, didPause = false, cuedDone = false, working = true, workPose = false, outfitSynced = false, settledFace = false;
      let dirty = false, landOvertime = 0; const inkCursor: InkCursor = { idx: -1, x: 0 };
      let returnFrom: readonly [number, number] | null = null, returnHome: CompanionSpot | null = homeSpot, returnDest: { readonly x: number; readonly y: number } | null = null;
      const markDirty = () => { dirty = true; };
      const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(markDirty) : null;
      if (mo) {
        const moOpts: MutationObserverInit = { attributes: true, attributeFilter: ["style", "class", "data-desk-placed", "data-scale"] };
        mo.observe(req.frameEl, moOpts);
        if (req.stageEl !== req.frameEl) mo.observe(req.stageEl, moOpts);
        const objWrap = req.objEl.parentElement;
        if (objWrap && objWrap !== req.frameEl && objWrap !== req.stageEl && objWrap !== blockEl) mo.observe(objWrap, moOpts);
        if (req.objEl !== req.frameEl && req.objEl !== req.stageEl) mo.observe(req.objEl, { attributes: true, attributeFilter: ["class"] });
        if (blockEl && blockEl !== req.frameEl) mo.observe(blockEl, moOpts);
      }
      const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(markDirty) : null;
      ro?.observe(req.objEl);
      if (req.stageEl !== req.objEl) ro?.observe(req.stageEl);
      const detach = () => {
        window.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("resize", markDirty);
        window.removeEventListener("scroll", markDirty, true);
        mo?.disconnect();
        ro?.disconnect();
      };
      ENG.abortCurrent = () => { cancelAnimationFrame(raf); detach(); resolve(); };
      const finish = (mode: "done" | "stop" | "fail") => {
        cancelAnimationFrame(raf); detach(); rig.setWork(false); rig.setThink(false); ENG.stopReq = false;
        if (mode === "done") {
          settleRequest(req, true, performance.now() - t0);
          if (ENG.queue.length === 0) { rig.hide(Boolean(returnHome)); ENG.phase = "idle"; setDrawingActorLock("outil", false); emitHandoffDone(); }
          resolve(); return;
        }
        const linkedNow = isLinked(), fallbackHome = readCompanionSpot() ?? returnHome ?? homeSpot, dest = linkedNow && fallbackHome ? fallbackHome : perch;
        if (mode === "stop") { setDrawNote(req.stageEl, ""); settleRequest(req, false); rig.setOpacity(1); rig.cue("stopped"); emitOutilToast(isEn() ? "Drawing stopped. The tool stays usable." : "Tracé arrêté. L’outil reste utilisable."); glideAndHide(rig, dest.x, dest.y, 360, token, linkedNow && Boolean(fallbackHome), resolve); return; }
        rig.setOpacity(1); rig.cue("oops"); showRecover(req); glideAndHide(rig, dest.x, dest.y, 480, token, linkedNow && Boolean(fallbackHome), resolve);
      };
      const onVis = () => { if (!document.hidden) { if (clockT >= Ts * 0.9 || clockT >= END) finish("done"); else { last = performance.now(); markDirty(); } } };
      window.addEventListener("visibilitychange", onVis); window.addEventListener("resize", markDirty); window.addEventListener("scroll", markDirty, true);
      const refreshDest = () => {
        const freshSpot = readCompanionSpot(); if (!freshSpot) return;
        returnHome = freshSpot; applyDrawSize(rig.wrap, freshSpot);
        const linkedNow = isLinked(); rig.setRadius((freshSpot.size * freshSpot.zoom) / 2); rig.targetRot(freshSpot.rot);
        const safe = computeOutsideCardSpot({ left: ox, top: oy, right: ox + geom.objRect.width, bottom: oy + geom.objRect.height }, freshSpot, geom.vp, linkedNow);
        returnDest = { x: safe.x, y: safe.y };
        if (safe.moved && !linkedNow) traitActorOf(findLiveCompanionSlot())?.snapTo(safe.x, safe.y);
      };
      const frame = () => {
        if (token !== ENG.cancelToken || !req.frameEl.isConnected) { cancelAnimationFrame(raf); detach(); resolve(); return; }
        if (!outfitSynced && rig.isMounted()) { outfitSynced = true; hydrateActorOutfit(rig.wrap); }
        const now = performance.now(), dt = clamp((now - last) / 1000, 0.001, 0.05); last = now;
        if (ENG.stopReq) { finish("stop"); return; }
        if (dirty) {
          dirty = false; geom = measureLiveDrawGeometry(req.objEl, req.stageEl, req.perchEl);
          ox = geom.objRect.left; oy = geom.objRect.top;
          applyLayerBox(bundle.layer, geom);
          perch = computeSafeTraitPerch(geom.perchRect, geom.vp, null, radius);
          const resized = Math.abs(geom.objRect.width - launchW) > 2 || Math.abs(geom.objRect.height - launchH) > 2;
          if (resized) {
            penScaleX = geom.objRect.width > 0 ? geom.objRect.width / launchW : 1;
            penScaleY = geom.objRect.height > 0 ? geom.objRect.height / launchH : 1;
            bundle.layer.setAttribute("preserveAspectRatio", "none");
          } else { penScaleX = 1; penScaleY = 1; }
          if (!working) refreshDest();
        }
        if (pausedUntil > 0) { rig.step(dt); if (now >= pausedUntil) { pausedUntil = 0; rig.setThink(false); setDrawNote(req.stageEl, ""); } else { raf = requestAnimationFrame(frame); return; } }
        clockT += dt * speed;
        if (!workPose && clockT > -PRE * 0.72) { workPose = true; rig.setWork(true); }
        if (scenario === "lent" && !didPause && clockT >= Ts * 0.45) { didPause = true; pausedUntil = now + 1800; rig.setThink(true); setDrawNote(req.stageEl, isEn() ? "Slow connection…" : "Connexion lente…"); }
        if (scenario === "coupure" && clockT >= Ts * 0.55) { finish("fail"); return; }
        const c = Math.max(0, clockT);
        applySketchFrame(c, bundle, req.objEl);
        const pen = evaluateDrawPen(clockT, c, bundle, launchW, 0, inkCursor);
        const penX = pen ? ox + pen[0] * penScaleX : 0, penY = pen ? oy + pen[1] * penScaleY : 0;
        if (clockT < 0 && pen) {
          const u = easeIO(seg(clockT, -PRE, 0)), m = computeActorSafeMargins(radius);
          const gx = lerp(startSpot[0], clamp(penX + radius * 0.58, m.side, Math.max(m.side, geom.vp.width - m.side)), u), gy = lerp(startSpot[1], clamp(penY - radius * 0.82, m.top, Math.max(m.top, geom.vp.height - m.bottom)), u);
          if (isFinitePoint(gx, gy)) rig.go(gx, gy);
        } else if (pen && isFinitePoint(penX, penY)) {
          const inkIdx = c >= bundle.Ti && bundle.inks.length > 0 ? clamp(Math.floor((c - bundle.Ti) / 0.11), 0, bundle.inks.length - 1) : -1;
          const onStroke = c <= Ts ? bundle.plan.some((q) => c >= q.a && c <= q.b) : inkIdx === 0 || (inkIdx > 0 && c - (bundle.Ti + inkIdx * 0.11) >= 0.045);
          rig.pen(penX, penY, geom.vp, onStroke);
        }
        else if (!pen) {
          if (working) { working = false; rig.setWork(false); returnFrom = rig.pos(); refreshDest(); }
          const goHome = Boolean(returnHome && ENG.queue.length === 0), p = easeIO(seg(c, Te, Math.max(Te + 0.3, END - 0.1))), [rx, ry] = returnFrom ?? rig.pos();
          const gx = lerp(rx, goHome ? (returnDest?.x ?? returnHome!.x) : perch.x, p), gy = lerp(ry, goHome ? (returnDest?.y ?? returnHome!.y) : perch.y, p) - Math.sin(p * Math.PI) * 14;
          if (isFinitePoint(gx, gy)) rig.go(gx, gy);
          if (!cuedDone && c >= Te + 0.06) { cuedDone = true; rig.cue("done"); }
          if (goHome && !settledFace && p >= 0.84) { settledFace = true; rig.setFace(returnHome!.face.eyes, returnHome!.face.mouth, returnHome!.face.brows); }
          if (!returnHome && c >= END - 0.22) rig.setOpacity(1 - easeOut(seg(c, END - 0.22, END)));
        }
        rig.step(dt);
        if (c >= END) {
          landOvertime += dt;
          const [ax, ay] = rig.pos(), tx = returnDest?.x ?? returnHome?.x ?? perch.x, ty = returnDest?.y ?? returnHome?.y ?? perch.y;
          if (!returnHome || ENG.queue.length > 0 || (Math.hypot(ax - tx, ay - ty) < 2.2 && Math.abs(rig.tilt() - returnHome.rot) < 2.5) || landOvertime >= 0.34) { finish("done"); return; }
        }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    };
    if (rig.isMounted()) launch(); else { const r = requestAnimationFrame(launch); ENG.abortCurrent = () => { cancelAnimationFrame(r); resolve(); }; }
  });
}

async function pumpQueue(): Promise<void> {
  if (ENG.pumping || ENG.current) return;
  ENG.pumping = true;
  try {
    while (ENG.queue.length > 0) {
      if (isNotebookDrawingActive() && !(await waitNotebookIdle(() => ENG.queue.length === 0))) break;
      const next = ENG.queue.shift(); if (!next || !next.frameEl.isConnected) continue;
      ENG.current = next; notify(); await runDraw(next); ENG.current = null; notify();
    }
  } finally { ENG.pumping = false; ENG.stopReq = false; if (ENG.phase !== "gliding") { ENG.phase = "idle"; setDrawingActorLock("outil", false); } notify(); }
}

export function enqueueOutilDraw(req: DrawRequest, front = false): void {
  registry.set(req.toolId, req);
  if (req.force) {
    ENG.queue = ENG.queue.filter((q) => q.toolId !== req.toolId);
    if (ENG.current?.toolId === req.toolId) { ENG.cancelToken += 1; clearDrawArtifacts(ENG.current, true); ENG.abortCurrent?.(); ENG.abortCurrent = null; ENG.phase = "idle"; }
  } else if (ENG.current?.toolId === req.toolId || ENG.queue.some((q) => q.toolId === req.toolId)) return;
  if (front) ENG.queue.unshift(req); else ENG.queue.push(req);
  notify(); void pumpQueue();
}

export const stopCurrentDraw = (): void => { if (ENG.current && ENG.phase === "drawing") ENG.stopReq = true; };
export function cancelOutilDraw(toolId?: string): void {
  if (!toolId) {
    ENG.queue.length = 0;
    if (ENG.current) { ENG.cancelToken += 1; settleRequest(ENG.current, false, undefined, true); ENG.abortCurrent?.(); ENG.abortCurrent = null; ENG.current = null; }
    ENG.phase = "idle"; if (typeof window !== "undefined") actor?.hide(); setDrawingActorLock("outil", false); notify(); return;
  }
  registry.delete(toolId); ENG.queue = ENG.queue.filter((q) => q.toolId !== toolId);
  if (ENG.current?.toolId === toolId) { ENG.cancelToken += 1; clearDrawArtifacts(ENG.current, true); ENG.abortCurrent?.(); ENG.abortCurrent = null; ENG.current = null; ENG.phase = "idle"; if (ENG.queue.length === 0) { if (typeof window !== "undefined") actor?.hide(); setDrawingActorLock("outil", false); } }
  notify();
}
export function redrawOutil(toolId: string): void {
  const req = registry.get(toolId);
  if (!req || !req.frameEl.isConnected || !req.objEl.isConnected) return;
  const fresh: DrawRequest = { toolId: req.toolId, frameEl: req.frameEl, stageEl: req.stageEl, objEl: req.objEl, perchEl: req.perchEl, onSignature: req.onSignature, onStateChange: req.onStateChange, force: true };
  clearDrawArtifacts(fresh, true); fresh.frameEl.dataset.drawState = "pending"; fresh.onStateChange?.("pending"); enqueueOutilDraw(fresh, true);
}
export function setDrawScenario(scenario: DrawScenario): void { ENG.scenario = scenario; notify(); }
export const getDrawScenario = (): DrawScenario => ENG.scenario, getDrawStats = (): DrawStats => ({ lastMs: { ...ENG.lastMs }, queueLength: ENG.queue.length, currentId: ENG.current?.toolId ?? null, scenario: ENG.scenario, active: ENG.current !== null && ENG.phase === "drawing" });
export function subscribeDrawEngine(listener: () => void): () => void { listeners.add(listener); return () => listeners.delete(listener); }

if (typeof window !== "undefined") {
  window.addEventListener("keydown", (event) => { if (!shouldIgnoreDrawEscape(event, ENG.phase) && ENG.current) { event.preventDefault(); event.stopPropagation(); stopCurrentDraw(); } });
  window.__FORMA_TRAIT_DRAW__ = { setScenario: setDrawScenario, getScenario: getDrawScenario, getStats: getDrawStats, stopCurrent: stopCurrentDraw, redraw: redrawOutil, cancel: cancelOutilDraw };
}

/* Moteur singleton de tracé par Trait : 6 actes, suivi exponentiel amorti, file ordonnée, résilience. */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { TraitFigure } from "@/components/companion/trait/TraitFigure";
import { anim, clamp, EASE, emitOutilToast, lerp, prefersReduced } from "./outilKit";
import { collectStrokes, computePenLead, sampleStrokeAt } from "./traitDrawPaths";
import { hydrateActorOutfit, readCompanionSpot } from "./traitHandoff";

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

const SVG_NS = "http://www.w3.org/2000/svg";
const listeners = new Set<() => void>(), registry = new Map<string, DrawRequest>();
const ENG = { queue: [] as DrawRequest[], current: null as DrawRequest | null, scenario: "normal" as DrawScenario, stopReq: false, cancelToken: 0, lastMs: {} as Record<string, number>, pumping: false };
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeIO = (t: number) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const seg = (t: number, a: number, b: number) => (b <= a ? 1 : clamp((t - a) / (b - a), 0, 1));
const notify = () => listeners.forEach((fn) => fn());
const setDrawingLock = (on: boolean) => { if (typeof document !== "undefined") { if (on) document.documentElement.dataset.formaNotebookDrawing = "true"; else delete document.documentElement.dataset.formaNotebookDrawing; } };

export interface PerchRect { readonly left: number; readonly top: number; readonly right: number; readonly width: number; }
export function computeSafeTraitPerch(frameRect: PerchRect, viewport: { readonly width: number; readonly height: number }, actionsRect?: { readonly left: number; readonly width?: number } | null): { readonly x: number; readonly y: number } {
  const maxRight = frameRect.right - 108, safeUpper = Math.min(maxRight, actionsRect && (actionsRect.width ?? 1) > 0 ? actionsRect.left - 44 : maxRight);
  const preferred = frameRect.left + clamp(frameRect.width * 0.42, 28, 180), minX = Math.max(36, frameRect.left + 24);
  return { x: clamp(Math.max(Math.min(minX, safeUpper), Math.min(preferred, safeUpper)), 36, Math.max(36, viewport.width - 40)), y: clamp(frameRect.top + 18, 36, Math.max(36, viewport.height - 40)) };
}

/* ── Singleton Trait DOM Actor ── */
function createActor() {
  const wrap = document.querySelector<HTMLDivElement>('[data-testid="forma-trait-draw-actor"]') ?? document.createElement("div");
  wrap.className = "trait-draw-actor"; wrap.dataset.testid = "forma-trait-draw-actor"; wrap.setAttribute("aria-hidden", "true"); wrap.style.pointerEvents = "none";
  if (!wrap.querySelector(".trait-body")) {
    wrap.replaceChildren();
    const slot = document.createElement("span"); slot.className = "trait-slot fm-companion-trait"; slot.dataset.ready = "true";
    const body = document.createElement("span"); body.className = "trait-body";
    slot.append(body); wrap.append(slot);
    try { createRoot(body).render(createElement(TraitFigure, { uid: "outil-draw" })); queueMicrotask(() => hydrateActorOutfit(wrap)); } catch { /* headless fallback */ }
  }
  if (!wrap.isConnected) document.body.append(wrap);

  let x = -200, y = -200, tx = -200, ty = -200, vx = 0, vy = 0, tilt = 0, gx = -0.3, gy = 0.2, work = false, clock = 0, cueTimer = 0;
  const stage = () => wrap.querySelector<HTMLElement>(".trait-stage");
  const setFace = (eyes: string, mouth: string, brows: string) => { const s = stage(); if (s) { s.dataset.eyes = eyes; s.dataset.mouth = mouth; s.dataset.brows = brows; } };
  const write = () => {
    wrap.style.transform = `translate3d(${(x - 36).toFixed(1)}px,${(y - 36).toFixed(1)}px,0)`;
    const s = stage(); if (!s) return;
    const setT = (sel: string, v: string) => { const n = s.querySelector<HTMLElement | SVGElement>(sel); if (n) n.style.transform = v; };
    setT(".trait-root-layer", `rotate(${tilt.toFixed(2)}deg)`);
    setT(".trait-face-layer", `translate3d(${(gx * 2.4).toFixed(2)}px,${(gy * 2).toFixed(2)}px,0)`);
    setT(".trait-eyes-layer", `translate3d(${(gx * 1.4).toFixed(2)}px,${(gy * 1.2).toFixed(2)}px,0)`);
    setT(".trait-nib", work ? `rotate(${(215 + Math.sin(clock * 20) * 9).toFixed(1)}deg)` : "");
  };
  return {
    wrap, pos: () => [x, y] as const,
    place(px: number, py: number) { x = tx = px; y = ty = py; vx = vy = 0; wrap.style.opacity = ""; wrap.classList.add("is-on"); write(); },
    setOpacity(a: number) { wrap.style.opacity = a >= 0.999 ? "" : clamp(a, 0, 1).toFixed(3); },
    pen(px: number, py: number) { tx = clamp(px + 14, 38, window.innerWidth - 38); ty = clamp(py - 20, 40, window.innerHeight - 38); },
    go(px: number, py: number) { tx = px; ty = py; },
    step(dt: number) {
      clock += dt;
      const pk = 1 - Math.exp(-dt * 24), dk = 1 - Math.exp(-dt * 14);
      const nx = x + (tx - x) * pk, ny = y + (ty - y) * pk;
      vx += ((nx - x) / dt - vx) * dk; vy += ((ny - y) / dt - vy) * dk; x = nx; y = ny;
      tilt += ((work ? clamp(vx * 0.014, -11, 11) : clamp(vx * 0.008, -7, 7)) - tilt) * dk;
      gx += ((work ? clamp(vx * 0.0018, -0.85, 0.85) : -0.35) - gx) * dk;
      gy += ((work ? clamp(vy * 0.0018 + 0.35, -0.85, 0.85) : 0.25) - gy) * dk;
      write();
    },
    setWork(on: boolean) { work = on; stage()?.classList.toggle("s-work", on); setFace("neutral", on ? "tongue" : "smile", on ? "focus" : "none"); },
    setThink(on: boolean) { const s = stage(); s?.classList.toggle("s-think", on); if (on) setFace("neutral", "hmm", "none"); else if (work) setFace("neutral", "tongue", "focus"); },
    cue(name: "done" | "oops" | "stopped") {
      window.clearTimeout(cueTimer); const s = stage(); if (!s) return;
      s.classList.remove("f-done", "s-sweat", "f-stopped");
      if (name === "done") { setFace("happy", "grin", "none"); s.classList.add("f-done"); }
      else if (name === "oops") { setFace("squeeze", "wavy", "worried"); s.classList.add("s-sweat"); anim(s, [0, -5, 5, -4, 3, 0].map((v) => ({ transform: `translateX(${v}px)` })), { duration: 480, easing: EASE.tactile }); }
      else { setFace("neutral", "flat", "none"); s.classList.add("f-stopped"); }
      cueTimer = window.setTimeout(() => { s.classList.remove("f-done", "s-sweat", "f-stopped"); setFace("neutral", "smile", "none"); }, 900);
    },
    hide() { wrap.classList.remove("is-on"); wrap.style.opacity = ""; stage()?.classList.remove("s-work", "s-think", "f-done", "s-sweat", "f-stopped"); setFace("neutral", "smile", "none"); },
  };
}

let actor: ReturnType<typeof createActor> | null = null;
const ensureActor = () => (typeof document === "undefined" ? null : actor && actor.wrap.isConnected ? actor : (actor = createActor()));

function setNote(stageEl: HTMLElement, text: string): void {
  let note = stageEl.querySelector<HTMLElement>(".sk-note");
  if (!text) { note?.remove(); return; }
  if (!note) { note = document.createElement("div"); note.className = "sk-note"; note.setAttribute("role", "status"); stageEl.append(note); }
  note.textContent = text;
}

function clearArtifacts(req: DrawRequest): void {
  req.stageEl.querySelectorAll(".sk-layer, .sk-recover, .sk-note").forEach((el) => el.remove());
  req.objEl.style.opacity = ""; req.objEl.style.clipPath = ""; req.objEl.style.pointerEvents = "";
  req.objEl.querySelectorAll<HTMLElement>("[data-ink]").forEach((el) => { el.style.clipPath = ""; });
}

function settleRequest(req: DrawRequest, withSig: boolean, drawMs?: number): void {
  clearArtifacts(req);
  req.frameEl.dataset.drawState = "drawn";
  if (typeof drawMs === "number") { const ms = Math.round(drawMs); req.frameEl.dataset.drawMs = String(ms); ENG.lastMs[req.toolId] = ms; }
  req.onStateChange?.("drawn", drawMs);
  if (withSig && !prefersReduced()) req.onSignature?.();
  notify();
}

function showRecoverCard(req: DrawRequest): void {
  clearArtifacts(req);
  req.frameEl.dataset.drawState = "failed"; req.onStateChange?.("failed");
  const box = document.createElement("div");
  box.className = "sk-recover"; box.setAttribute("role", "alert");
  box.innerHTML = '<b>Le tracé s’est interrompu.</b><span>La connexion a lâché à mi-chemin. Rien n’est perdu.</span><div><button type="button" class="btn-primary sk-retry">Réessayer</button><button type="button" class="chip sk-local">Compléter en local</button></div>';
  req.stageEl.append(box);
  anim(box, [{ opacity: 0, transform: "translateY(6px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE.settle });
  box.querySelector<HTMLButtonElement>(".sk-retry")?.addEventListener("click", () => {
    box.remove(); req.frameEl.dataset.drawState = "pending"; req.onStateChange?.("pending");
    enqueueOutilDraw({ ...req, force: true, scenario: "normal" }, true);
  });
  box.querySelector<HTMLButtonElement>(".sk-local")?.addEventListener("click", () => settleRequest(req, true, 0));
  notify();
}

function glideAndHide(rig: NonNullable<typeof actor>, px: number, py: number, ms: number, token: number, done: () => void): void {
  rig.go(px, py);
  const start = performance.now();
  let last = start;
  const tick = (nowMs: number) => {
    if (token !== ENG.cancelToken) { rig.hide(); setDrawingLock(false); done(); return; }
    rig.step(clamp((nowMs - last) / 1000, 0.001, 0.05)); last = nowMs;
    const elapsed = nowMs - start;
    if (elapsed < ms) { if (elapsed > ms * 0.65) rig.setOpacity(1 - easeOut((elapsed - ms * 0.65) / (ms * 0.35))); requestAnimationFrame(tick); return; }
    rig.hide(); setDrawingLock(ENG.queue.length > 0); done();
  };
  requestAnimationFrame(tick);
}

function runDraw(req: DrawRequest): Promise<void> {
  return new Promise((resolve) => {
    const scenario = req.scenario ?? ENG.scenario;
    if (prefersReduced()) { if (scenario === "error_before" || scenario === "coupure") showRecoverCard(req); else settleRequest(req, false, 0); resolve(); return; }
    const rig = ensureActor();
    if (!rig || !req.frameEl.isConnected) { settleRequest(req, false, 0); resolve(); return; }

    const homeSpot = readCompanionSpot();
    setDrawingLock(true);
    hydrateActorOutfit(rig.wrap);
    if (homeSpot) rig.wrap.style.setProperty("--draw-zoom", String(homeSpot.zoom));
    const token = ENG.cancelToken, t0 = performance.now(), vp = { width: window.innerWidth, height: window.innerHeight };
    const actionsRect = req.frameEl.querySelector<HTMLElement>(".outil-frame-actions, .outil-hd-actions")?.getBoundingClientRect();
    if (scenario === "error_before") {
      const r = req.stageEl.getBoundingClientRect(), perch = computeSafeTraitPerch(req.perchEl?.getBoundingClientRect() ?? r, vp, actionsRect);
      rig.place(clamp(r.left + r.width / 2, 44, vp.width - 44), clamp(r.top + r.height / 2, 44, vp.height - 44));
      rig.cue("oops"); showRecoverCard(req); glideAndHide(rig, perch.x, perch.y, 560, token, resolve); return;
    }

    const speed = (scenario === "rafale" ? 3 : 1) * (1 + Math.min(1, ENG.queue.length * 0.35));
    req.frameEl.dataset.drawState = "drawing"; req.onStateChange?.("drawing");
    req.objEl.style.pointerEvents = "none"; req.objEl.style.opacity = "0";

    // Single DOM read before rAF (zero reflow inside frame loop).
    const R = req.objEl.getBoundingClientRect(), S = req.stageEl.getBoundingClientRect(), P = req.perchEl?.getBoundingClientRect() ?? S;
    const baseSX = window.scrollX, baseSY = window.scrollY, ox = R.left, oy = R.top;
    const { x: px0, y: py0 } = computeSafeTraitPerch(P, vp, actionsRect);
    const strokes = collectStrokes(req.objEl, R);
    const layer = document.createElementNS(SVG_NS, "svg");
    layer.setAttribute("class", "sk-layer"); layer.setAttribute("aria-hidden", "true");
    layer.setAttribute("viewBox", `0 0 ${Math.max(1, R.width).toFixed(1)} ${Math.max(1, R.height).toFixed(1)}`);
    Object.assign(layer.style, { left: `${(R.left - S.left).toFixed(1)}px`, top: `${(R.top - S.top).toFixed(1)}px`, width: `${Math.max(1, R.width).toFixed(1)}px`, height: `${Math.max(1, R.height).toFixed(1)}px` });
    strokes.forEach((s) => {
      const p = document.createElementNS(SVG_NS, "path"); p.setAttribute("d", s.d); p.setAttribute("class", `sk-path sk-${s.kind}`);
      layer.append(p); s.el = p; s.L = p.getTotalLength?.() || s.len;
      p.style.strokeDasharray = `${s.L.toFixed(1)} ${(s.L + 2).toFixed(1)}`; p.style.strokeDashoffset = s.L.toFixed(1);
    });
    req.stageEl.append(layer);
    const inks = Array.from(req.objEl.querySelectorAll<HTMLElement>("[data-ink]")).filter((el) => el.getClientRects().length > 0).slice(0, 6).map((el) => {
      const r = el.getBoundingClientRect(); el.style.clipPath = "inset(0 100% -4px 0)";
      return { el, x0: r.left - R.left + 2, x1: Math.min(r.right, R.right) - R.left - 2, y: r.top - R.top + Math.min(r.height, 40) / 2 };
    });

    let rawT = 0;
    const plan = strokes.map((s, i) => { if (i) rawT += 0.07; const d = clamp(s.len / 520, 0.06, 0.56); const item = { s, a: rawT, b: rawT + d }; rawT += d; return item; });
    const kT = rawT > 0 ? clamp(rawT, 0.9, 1.35) / rawT : 1;
    plan.forEach((p) => { p.a *= kT; p.b *= kT; });
    const Ts = rawT > 0 ? rawT * kT : 0.9, Ti = Ts + 0.08, Te = inks.length ? Ti + (inks.length - 1) * 0.11 + 0.26 : Ti + 0.22;
    const END = clamp(Te + 0.54, 1.95, 2.7), PRE = 0.28;
    const [cx, cy] = rig.pos(), outOfBounds = cy < -40 || cy > vp.height + 40 || cx < -40 || cx > vp.width + 40;
    if (homeSpot && !rig.wrap.classList.contains("is-on")) rig.place(homeSpot.x, homeSpot.y);
    else if (outOfBounds) rig.place(clamp(ox + R.width / 2, 40, vp.width - 40), cy < 0 ? -60 : vp.height + 60);
    else { rig.setOpacity(1); rig.wrap.classList.add("is-on"); }
    rig.setWork(true); ENG.stopReq = false;
    let clockT = -PRE, last = performance.now(), raf = 0, pausedUntil = 0, didPause = false, cuedDone = false, working = true, outfitSynced = false;
    const onVis = () => { if (!document.hidden) last = performance.now(); };
    window.addEventListener("visibilitychange", onVis);
    const finish = (mode: "done" | "stop" | "fail") => {
      cancelAnimationFrame(raf); window.removeEventListener("visibilitychange", onVis);
      rig.setWork(false); rig.setThink(false); ENG.stopReq = false;
      if (mode === "done") { settleRequest(req, true, performance.now() - t0); rig.hide(); setDrawingLock(ENG.queue.length > 0); resolve(); return; }
      if (mode === "stop") { setNote(req.stageEl, ""); settleRequest(req, false); rig.setOpacity(1); rig.cue("stopped"); emitOutilToast("Tracé arrêté. L’outil reste utilisable."); glideAndHide(rig, px0, py0, 360, token, resolve); return; }
      rig.setOpacity(1); rig.cue("oops"); showRecoverCard(req); glideAndHide(rig, px0, py0, 480, token, resolve);
    };
    const frame = (nowMs: number) => {
      if (token !== ENG.cancelToken || !req.frameEl.isConnected) { cancelAnimationFrame(raf); window.removeEventListener("visibilitychange", onVis); rig.hide(); setDrawingLock(false); resolve(); return; }
      if (!outfitSynced && rig.wrap.querySelector(".trait-stage")) { outfitSynced = true; hydrateActorOutfit(rig.wrap); }
      const dt = clamp((nowMs - last) / 1000, 0.001, 0.05); last = nowMs;
      if (ENG.stopReq) { finish("stop"); return; }
      if (pausedUntil > 0) { rig.step(dt); if (nowMs >= pausedUntil) { pausedUntil = 0; rig.setThink(false); setNote(req.stageEl, ""); } else { raf = requestAnimationFrame(frame); return; } }
      clockT += dt * speed;
      if (scenario === "lent" && !didPause && clockT >= Ts * 0.45) { didPause = true; pausedUntil = nowMs + 1800; rig.setThink(true); setNote(req.stageEl, "Connexion lente…"); }
      if (scenario === "coupure" && clockT >= Ts * 0.55) { finish("fail"); return; }
      const c = Math.max(0, clockT), dxS = baseSX - window.scrollX, dyS = baseSY - window.scrollY;
      plan.forEach((p) => { if (p.s.el) p.s.el.style.strokeDashoffset = ((p.s.L ?? p.s.len) * (1 - easeIO(seg(c, p.a, p.b)))).toFixed(1); });
      const pm = easeOut(seg(c, Ts * 0.78, Ts * 0.78 + 0.48));
      req.objEl.style.opacity = pm.toFixed(3);
      req.objEl.style.clipPath = pm < 0.999 ? `inset(0 0 ${((1 - pm) * 100).toFixed(1)}% 0)` : "";
      layer.style.opacity = (1 - easeOut(seg(c, Ts + 0.05, Ts + 0.42))).toFixed(3);
      inks.forEach((n, idx) => { const u = easeIO(seg(c, Ti + idx * 0.11, Ti + idx * 0.11 + 0.26)); n.el.style.clipPath = u < 0.999 ? `inset(0 ${((1 - u) * 100).toFixed(1)}% -4px 0)` : ""; });
      const lead = computePenLead(speed); let pen: [number, number] | null = null;
      if (clockT < 0) pen = plan[0] ? sampleStrokeAt(plan[0].s, 0) : [R.width / 2, 0];
      else if (c <= Ts) { const st = plan.find((q) => c <= q.b) ?? plan[plan.length - 1]; if (st) pen = sampleStrokeAt(st.s, easeIO(seg(c + lead, st.a, st.b))); }
      else if (c <= Te && inks.length > 0) { const idx = clamp(Math.floor((c - Ti) / 0.11), 0, inks.length - 1); const it = inks[idx]; if (it) pen = [lerp(it.x0, it.x1, easeIO(seg(c + lead, Ti + idx * 0.11, Ti + idx * 0.11 + 0.26))), it.y]; }
      if (pen) rig.pen(ox + dxS + pen[0], oy + dyS + pen[1]);
      else {
        if (working) { working = false; rig.setWork(false); }
        const p = easeIO(seg(c, Te, Te + 0.34)), [rx, ry] = rig.pos(), goHome = Boolean(homeSpot && ENG.queue.length === 0);
        rig.go(lerp(rx, goHome ? homeSpot!.x : px0 + dxS, p), lerp(ry, goHome ? homeSpot!.y : py0 + dyS, p) - Math.sin(p * Math.PI) * 14);
        if (!cuedDone && c >= Te + 0.08) { cuedDone = true; rig.cue("done"); }
        if (!homeSpot && c >= END - 0.22) rig.setOpacity(1 - easeOut(seg(c, END - 0.22, END)));
      }
      rig.step(dt);
      if (c >= END) { finish("done"); return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}

async function pumpQueue(): Promise<void> {
  if (ENG.pumping || ENG.current) return;
  ENG.pumping = true;
  try {
    while (ENG.queue.length > 0) {
      const next = ENG.queue.shift(); if (!next || !next.frameEl.isConnected) continue;
      ENG.current = next; notify(); await runDraw(next); ENG.current = null; notify();
    }
  } finally { ENG.pumping = false; ENG.stopReq = false; setDrawingLock(false); notify(); }
}

export function enqueueOutilDraw(req: DrawRequest, front = false): void {
  registry.set(req.toolId, req);
  if (ENG.current?.toolId === req.toolId || ENG.queue.some((q) => q.toolId === req.toolId)) return;
  if (front) ENG.queue.unshift(req); else ENG.queue.push(req);
  notify(); void pumpQueue();
}

export const stopCurrentDraw = (): void => { if (ENG.current) ENG.stopReq = true; };

export function cancelOutilDraw(toolId?: string): void {
  if (!toolId) {
    ENG.queue.length = 0;
    if (ENG.current) { ENG.cancelToken += 1; settleRequest(ENG.current, false); ENG.current = null; }
    actor?.hide(); setDrawingLock(false); notify(); return;
  }
  registry.delete(toolId);
  ENG.queue = ENG.queue.filter((q) => q.toolId !== toolId);
  if (ENG.current?.toolId === toolId) { ENG.cancelToken += 1; clearArtifacts(ENG.current); ENG.current = null; actor?.hide(); setDrawingLock(ENG.queue.length > 0); }
  notify();
}

export function redrawOutil(toolId: string): void {
  const req = registry.get(toolId);
  if (!req) return;
  clearArtifacts(req); req.frameEl.dataset.drawState = "pending"; req.onStateChange?.("pending");
  enqueueOutilDraw({ ...req, force: true }, true);
}

export function setDrawScenario(scenario: DrawScenario): void { ENG.scenario = scenario; notify(); }
export const getDrawScenario = (): DrawScenario => ENG.scenario;
export const getDrawStats = (): DrawStats => ({ lastMs: { ...ENG.lastMs }, queueLength: ENG.queue.length, currentId: ENG.current?.toolId ?? null, scenario: ENG.scenario, active: ENG.current !== null });
export function subscribeDrawEngine(listener: () => void): () => void { listeners.add(listener); return () => listeners.delete(listener); }

if (typeof window !== "undefined") {
  window.addEventListener("keydown", (event) => { if (event.key === "Escape" && ENG.current) { event.preventDefault(); stopCurrentDraw(); } });
  window.__FORMA_TRAIT_DRAW__ = { setScenario: setDrawScenario, getScenario: getDrawScenario, getStats: getDrawStats, stopCurrent: stopCurrentDraw, redraw: redrawOutil, cancel: cancelOutilDraw };
}

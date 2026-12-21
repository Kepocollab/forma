import { areSpringsSettled, clamp, createSprings, rubberBand, snapSpringsToTargets, stepPendulum, type Pendulum } from "./traitPhysics";
import { bounceWallAxis, clampBodyToWall, computeSafeTraitBox, resolveStageBottomChrome, type TraitSafeBox } from "./traitBounds";
import { TraitTrail } from "./traitTrail";
import { SlotRect } from "./slotRect";
import { addFresh } from "./addFresh";
import type { TraitBase } from "./traitCues";

export type TraitMode = TraitBase | "enter" | "wink" | "done" | "oops" | "shrink" | "grow" | "hold" | "drag" | "land" | "home"
  | "spin" | "settle" | "fall" | "tumble" | "dizzy" | "getup" | "send";
export type Eyes = "neutral" | "wide" | "happy" | "squeeze" | "spiral";
export type Mouth = "none" | "smile" | "grin" | "o" | "bigo" | "hmm" | "flat" | "tongue" | "wavy" | "smirk";
export type Brows = "none" | "raise" | "focus" | "worried";
export interface TraitOptions { tether: "free" | "leash" | "stay"; bounds?: string }

const BASES: readonly TraitMode[] = ["idle", "listen", "think", "repair", "work"];
const QUIET_BASES: readonly TraitMode[] = ["idle", "listen"];
const BOBBING: readonly TraitMode[] = [...BASES, "settle"];
const DEG = 180 / Math.PI;
const POINTER_QUIET_MS = 1400;

const pointer = { x: -1e4, y: -1e4, t: -1e9 };
const rigs = new Set<TraitRig>();
const onPointerMove = (e: PointerEvent): void => {
  if (document.hidden) return;
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = performance.now();
  for (const rig of rigs) rig.wake();
};
const onPointerLeave = (): void => { pointer.t = -1e9; };
const onVisibility = (): void => { if (!document.hidden) for (const rig of rigs) rig.wake(); };
export const wait = (ms: number): Promise<void> => new Promise((resolve) => { window.setTimeout(resolve, ms); });
const must = <T extends Element>(root: Element, selector: string): T => { const el = root.querySelector<T>(selector); if (!el) throw new Error(`Trait rig is missing ${selector}`); return el; };

/** Physics, gaze and GPU-composited rendering of the Trait. Halts rAF cleanly when settled. */
export class TraitRig {
  protected readonly s = createSprings();
  private readonly springs = Object.values(this.s);
  protected mode: TraitMode = "idle"; protected base: TraitBase = "idle"; protected token = 0; protected omega = 0; protected combo = 0; protected fallBase = 0;
  protected look: { dx: number; dy: number } | null = null; protected readonly reduced: boolean; protected readonly stage: HTMLElement; protected readonly ground: SVGPathElement;
  protected readonly drag = { x: 0, y: 0, resX: 0, resY: 0, pend: { theta: 0, omega: 0 } as Pendulum, bounds: null as DOMRect | null, vpW: 0, vpH: 0, stageEl: null as HTMLElement | null };
  protected size = 56; protected zoom = 1; protected slotX = 0; protected slotY = 0; protected slotInit = false; protected ink = "#181613";
  private readonly body: HTMLElement; private readonly rootLayer: HTMLElement; private readonly propsLayer: HTMLElement;
  private readonly faceLayer: HTMLElement; private readonly eyesLayer: HTMLElement; private readonly arcs: SVGGElement;
  private readonly stars: SVGPathElement[]; private readonly trail: TraitTrail; private readonly slotRect: SlotRect;
  private readonly flashTimers = new Map<string, number>(); private readonly pending = new Map<number, () => void>();
  private readonly written = new Map<Element, string>(); private readonly seed = Math.random() * 10;
  private away = false; private animating = false; private arcsVisible = false; private starsVisible = false; private zeroSized = false;
  private prox: "over" | "close" | "far" | null = null;
  private raf = 0; private last = 0; private bobPhase = 0; private blinkTimer = 0; private blinkClearTimer = 0; private readonly wakeRo: ResizeObserver | null = null; protected dead = false;

  constructor(protected readonly slot: HTMLElement, protected readonly opts: TraitOptions) {
    this.slotRect = new SlotRect(slot); this.body = must<HTMLElement>(slot, ".trait-body"); this.stage = must<HTMLElement>(slot, ".trait-stage");
    this.rootLayer = must<HTMLElement>(slot, ".trait-root-layer"); this.propsLayer = must<HTMLElement>(slot, ".trait-props-layer");
    this.faceLayer = must<HTMLElement>(slot, ".trait-face-layer"); this.eyesLayer = must<HTMLElement>(slot, ".trait-eyes-layer");
    this.arcs = must<SVGGElement>(slot, ".p-arcs"); this.ground = must<SVGPathElement>(slot, ".trait-ground");
    this.stars = [...slot.querySelectorAll<SVGPathElement>(".p-star")]; this.trail = new TraitTrail(slot);
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (rigs.size === 0) { window.addEventListener("pointermove", onPointerMove, { passive: true }); document.documentElement.addEventListener("pointerleave", onPointerLeave); document.addEventListener("visibilitychange", onVisibility); }
    if (typeof ResizeObserver !== "undefined") { this.wakeRo = new ResizeObserver(() => { if (!this.dead && this.zeroSized && this.slotRect.refresh().width >= 1) { this.zeroSized = false; this.wake(); } }); this.wakeRo.observe(slot); }
    rigs.add(this);
  }

  start(): void { this.scheduleBlink(); this.wake(); }
  wake(): void { if (!this.dead && !this.raf && !document.hidden) { this.last = performance.now(); this.raf = window.requestAnimationFrame(this.tick); } }

  destroy(): void {
    this.dead = true; this.token += 1; window.cancelAnimationFrame(this.raf); this.raf = 0;
    window.clearTimeout(this.blinkTimer); window.clearTimeout(this.blinkClearTimer);
    for (const timer of this.flashTimers.values()) window.clearTimeout(timer);
    for (const [timer, done] of this.pending) { window.clearTimeout(timer); done(); } this.flashTimers.clear(); this.pending.clear();
    this.wakeRo?.disconnect(); this.trail.destroy(); this.slotRect.destroy(); rigs.delete(this);
    if (rigs.size === 0) { window.removeEventListener("pointermove", onPointerMove); document.documentElement.removeEventListener("pointerleave", onPointerLeave); document.removeEventListener("visibilitychange", onVisibility); }
  }

  refreshSlotRect(): DOMRect { return this.slotRect.refresh(); }
  protected applySlotRect(r: DOMRect, compensate = false): void {
    if (r.width < 1) return;
    const nx = r.left + r.width / 2, ny = r.top + r.height / 2;
    if (compensate && this.slotInit) { const dx = nx - this.slotX, dy = ny - this.slotY; if (dx || dy) { this.s.px.v -= dx; this.s.py.v -= dy; if (this.mode !== "home") { this.s.px.t -= dx; this.s.py.t -= dy; } } }
    this.size = r.width; this.slotX = nx; this.slotY = ny; this.slotInit = true;
  }
  protected syncSlot(): DOMRect { const r = this.slotRect.get(); this.applySlotRect(r, this.opts.tether === "stay" || this.mode === "hold" || this.mode === "drag"); return r; }
  protected safeBox(): TraitSafeBox | null {
    if (typeof window === "undefined") return null;
    const vw = window.innerWidth, vh = window.innerHeight;
    if (!this.drag.bounds || this.drag.vpW !== vw || this.drag.vpH !== vh) {
      const el = this.drag.stageEl?.isConnected ? this.drag.stageEl : (this.opts.bounds ? this.slot.closest<HTMLElement>(this.opts.bounds) : null);
      this.drag.stageEl = el; this.drag.bounds = el?.getBoundingClientRect() ?? new DOMRect(0, 0, vw, vh);
      this.drag.vpW = vw; this.drag.vpH = vh;
    }
    return computeSafeTraitBox(this.drag.bounds, this.size, Math.max(this.s.sz.v, this.zoom), undefined, resolveStageBottomChrome(this.drag.stageEl));
  }
  /** Live viewport center of the companion body without triggering DOM layout reflow. */
  liveCenter(): { x: number; y: number } | null {
    const r = this.slotRect.get();
    if (r.width < 1) return null;
    const [bx, by] = this.bodyOffset(this.mode === "hold" || this.mode === "drag", r.width * 0.52 * this.s.sz.v);
    return { x: r.left + r.width / 2 + bx, y: r.top + r.height / 2 + by };
  }

  protected face(eyes: Eyes, mouth: Mouth = "none", brows: Brows = "none"): void {
    const d = this.stage.dataset;
    if (d.eyes !== eyes) d.eyes = eyes; if (d.mouth !== mouth) d.mouth = mouth; if (d.brows !== brows) d.brows = brows;
  }

  protected state(name: "think" | "work" | "sweat" | "ground", on: boolean): void { this.stage.classList.toggle(`s-${name}`, on); }
  protected flash(name: string, ms: number): void { const cls = `f-${name}`; addFresh(this.stage, cls); window.clearTimeout(this.flashTimers.get(name)); this.flashTimers.set(name, window.setTimeout(() => { this.flashTimers.delete(name); this.stage.classList.remove(cls); }, ms)); }
  protected delay(ms: number): Promise<void> { return new Promise((resolve) => { const id = window.setTimeout(() => { this.pending.delete(id); resolve(); }, ms); this.pending.set(id, resolve); }); }
  protected blinkNow(): void {
    if (this.reduced || document.hidden) return;
    this.stage.classList.add("blink");
    if (this.isBase()) { this.s.sy.vel -= 0.28; this.s.sx.vel += 0.16; this.wake(); }
    window.clearTimeout(this.blinkClearTimer);
    this.blinkClearTimer = window.setTimeout(() => this.stage.classList.remove("blink"), 145);
  }
  private scheduleBlink(): void {
    if (this.dead || this.reduced) return;
    window.clearTimeout(this.blinkTimer);
    this.blinkTimer = window.setTimeout(() => {
      if (this.dead) return;
      const eyes = this.stage.dataset.eyes;
      if (eyes === "neutral" || eyes === "wide") { this.blinkNow(); if (Math.random() < 0.22) void this.delay(240).then(() => { if (!this.dead) this.blinkNow(); }); }
      this.scheduleBlink();
    }, 2300 + Math.random() * 4200);
  }

  protected normRot(): void { const n = Math.round(this.s.rot.v / 360) * 360; this.s.rot.v -= n; this.s.rot.t -= n; }
  protected isBase(mode: TraitMode = this.mode): boolean { return BASES.includes(mode); }
  protected reset(): void {
    const s = this.s;
    this.look = null; this.prox = null; s.an.t = 1;
    for (const name of ["think", "work", "sweat", "ground"] as const) this.state(name, false);
    for (const spring of [s.rot, s.ox, s.oy, s.sx, s.sy, s.sz]) spring.reset();
    s.sx.t = 1; s.sy.t = 1; s.sz.t = this.zoom; s.ox.t = 0; s.oy.t = 0;
    this.normRot(); s.rot.t = 0;
    if (this.opts.tether !== "stay") {
      if (Math.hypot(s.px.v, s.py.v) > 2) { s.px.tune(90, 17); s.py.tune(90, 17); } else { s.px.reset(); s.py.reset(); }
      s.px.t = 0; s.py.t = 0;
    }
    this.wake();
  }

  protected applyBasePose(): void {
    this.mode = this.base; this.look = null; this.prox = null;
    this.state("think", this.base === "think" || this.base === "repair"); this.state("work", this.base === "work");
    this.state("sweat", false); this.state("ground", false); this.stage.classList.remove("s-hand", "f-snap");
    if (this.base === "listen") this.face("neutral", "smile"); else if (this.base === "think") this.face("neutral", "hmm", "raise");
    else if (this.base === "repair") this.face("neutral", "flat", "focus"); else if (this.base === "work") this.face("neutral", "tongue", "focus");
    else this.face("neutral");
    this.wake();
  }

  protected rest(): void { this.reset(); this.applyBasePose(); }

  private tick = (now: number): void => {
    this.raf = 0;
    if (document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    if (this.update(dt, now) && !this.dead) this.raf = window.requestAnimationFrame(this.tick);
    else if (this.animating) { this.animating = false; this.slot.removeAttribute("data-animating"); }
  };

  private update(dt: number, now: number): boolean {
    const r = this.slotRect.get();
    if (r.width < 1) { this.zeroSized = true; return false; } this.zeroSized = false;
    const s = this.s, m = this.mode, t = now / 1000, dragging = m === "hold" || m === "drag", spinning = m === "spin" || m === "fall";
    this.applySlotRect(r, this.opts.tether === "stay" || dragging);
    const S = this.size * s.sz.v, live = now - pointer.t < POINTER_QUIET_MS, hang = this.size * 0.52 * s.sz.v;

    let tx = this.look ? this.look.dx : live ? clamp((pointer.x - this.slotX - s.px.v) / 260, -1, 1) : 0;
    let ty = this.look ? this.look.dy : live ? clamp((pointer.y - this.slotY - s.py.v) / 220, -1, 1) : 0;
    if (m === "idle") {
      const d = live ? Math.hypot(pointer.x - this.slotX - s.px.v, pointer.y - this.slotY - s.py.v) : 1e9;
      const prox = d < S * 0.6 ? "over" : d < S * 1.9 ? "close" : "far";
      if (prox !== this.prox) { this.prox = prox; this.face(prox === "over" ? "happy" : "neutral", prox === "far" ? "none" : "smile"); }
      s.rot.t = s.gx.v * 6;
    } else if (m === "listen") {
      tx = live ? tx * 0.45 : 0; ty = 0.5 + (live ? ty * 0.2 : 0); s.rot.t = s.gx.v * 4;
    } else if (m === "think" || m === "repair") {
      if (!this.reduced) { const p = m === "repair" ? 1.5 : 1; tx = 0.55 * Math.sin(t * 0.7 * p + this.seed) + 0.2 * Math.sin(t * 1.9 * p + this.seed * 2); ty = -0.62 + 0.14 * Math.sin(t * 1.1 * p + this.seed); s.rot.t = 5 + s.gx.v * 5 + Math.sin(t * 1.15 * p) * 1.5; }
      else { tx = 0.4; ty = -0.55; s.rot.t = 5; }
    } else if (m === "work") {
      if (!this.reduced) { tx = -0.15 + 0.35 * Math.sin(t * 0.9 + this.seed); ty = -0.68 + 0.1 * Math.sin(t * 2.3); s.rot.t = 4 + Math.sin(t * 6) * 1.4; }
      else { tx = -0.15; ty = -0.68; s.rot.t = 4; }
    } else if (m === "dizzy") s.rot.t = this.fallBase + 100 + (this.reduced ? 0 : Math.sin(t * 2.4) * 8);
    if (m === "fall" || m === "tumble" || m === "dizzy") { tx = 0; ty = 0; }
    s.gx.t = tx; s.gy.t = ty;

    const linked = typeof document !== "undefined" && document.documentElement.dataset.linkActive === "true";
    const box = dragging || ((m === "land" || m === "home") && !linked) ? this.safeBox() : null;
    if (dragging) {
      let px = this.drag.x - this.slotX, py = this.drag.y - this.slotY;
      if (this.opts.tether === "leash") [px, py] = rubberBand(px, py, this.size * 2.4);
      if (box) { px = clamp(px, box.minX - this.slotX, box.maxX - this.slotX); py = clamp(py, box.minY - hang - this.slotY, box.maxY - hang - this.slotY); }
      s.px.t = px; s.py.t = py;
      s.sy.t = 1.1 + Math.min(Math.hypot(s.px.vel, s.py.vel) / 5000, 0.1); s.sx.t = 0.98 / s.sy.t;
    }
    if (spinning) {
      this.omega *= Math.exp(-(m === "fall" ? 2.1 : 1.35) * dt);
      s.rot.v += this.omega * dt; s.rot.t = s.rot.v; s.rot.vel = this.omega;
      if (m === "fall") { s.sx.t = 1 - 0.34 * Math.abs(Math.sin(t * 15)) * Math.min(1, this.omega / 2200); s.ox.t = Math.sin(t * 7) * 5; }
      else if (this.omega < 260) { this.mode = "settle"; s.rot.t = Math.ceil(s.rot.v / 360) * 360; s.rot.tune(130, 13); this.face("neutral", "smile"); }
    }
    if (m === "settle" && Math.abs(s.rot.v - s.rot.t) < 0.8 && Math.abs(s.rot.vel) < 10) { this.combo = 0; this.omega = 0; this.rest(); }
    if (m === "home" && Math.hypot(s.px.v - s.px.t, s.py.v - s.py.t) < 1.5 && Math.hypot(s.px.vel, s.py.vel) < 20) this.rest();
    const quiet = !live && QUIET_BASES.includes(m);
    s.bob.t = BOBBING.includes(m) && !quiet && !this.reduced ? 1 : 0;

    const bounce = !dragging && (m === "land" || m === "home") && box !== null;
    const includeOrigin = this.opts.tether !== "stay" && m === "home";
    const rawMinRx = box ? box.minX - this.slotX : 0, rawMaxRx = box ? box.maxX - this.slotX : 0;
    const rawMinRy = box ? box.minY - this.slotY : 0, rawMaxRy = box ? box.maxY - this.slotY : 0;
    const minRx = includeOrigin ? Math.min(rawMinRx, 0) : rawMinRx, maxRx = includeOrigin ? Math.max(rawMaxRx, 0) : rawMaxRx;
    const minRy = includeOrigin ? Math.min(rawMinRy, 0) : rawMinRy, maxRy = includeOrigin ? Math.max(rawMaxRy, 0) : rawMaxRy;
    let hitX = 0, hitY = 0;
    const pend = this.drag.pend, steps = Math.ceil(dt * 240), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (dragging && !this.reduced) stepPendulum(pend, hang, s.px.accel(), s.py.accel(), h);
      for (const spring of this.springs) if (!((spinning || dragging) && spring === s.rot)) spring.step(h);
      if (bounce) {
        const rx = bounceWallAxis(s.px.v, s.px.vel, s.px.t, minRx, maxRx), ry = bounceWallAxis(s.py.v, s.py.vel, s.py.t, minRy, maxRy);
        s.px.v = rx.v; s.px.vel = rx.vel; s.px.t = rx.target; if (rx.hitSpeed > hitX) hitX = rx.hitSpeed;
        s.py.v = ry.v; s.py.vel = ry.vel; s.py.t = ry.target; if (ry.hitSpeed > hitY) hitY = ry.hitSpeed;
      }
    }
    if (!this.reduced) {
      if (hitX > 180) { const k = Math.min(1, hitX / 1200); s.sx.vel -= 3.2 * k; s.sy.vel += 2.6 * k; }
      if (hitY > 180) { const k = Math.min(1, hitY / 1200); s.sy.vel -= 3.2 * k; s.sx.vel += 2.6 * k; }
    }
    if (this.reduced) for (const spring of this.springs) if (!dragging || (spring !== s.px && spring !== s.py)) spring.snap(spring.t);
    if (dragging) {
      if (box) {
        const th = this.reduced ? 0 : pend.theta;
        const rawX = this.slotX + s.px.v + hang * Math.sin(th) + this.drag.resX;
        const rawY = this.slotY + s.py.v + hang * Math.cos(th) + this.drag.resY;
        const wc = clampBodyToWall(rawX, rawY, box);
        const pushingX = (wc.wallX < 0 && (this.drag.x <= box.minX || rawX < box.minX - 0.5)) || (wc.wallX > 0 && (this.drag.x >= box.maxX || rawX > box.maxX + 0.5));
        const pushingY = (wc.wallY < 0 && (this.drag.y <= box.minY - hang || rawY < box.minY - 0.5)) || (wc.wallY > 0 && (this.drag.y >= box.maxY - hang || rawY > box.maxY + 0.5));
        if (pushingX || pushingY) {
          if ((pushingX && Math.sign(Math.sin(th)) === wc.wallX) || pushingY) { pend.omega *= 0.85; pend.theta *= 0.9; }
          if (!this.reduced) { if (pushingX) { s.sx.t = 0.94; s.sy.t = 1.05; } else { s.sy.t = 0.94; s.sx.t = 1.05; } }
        }
      }
      s.rot.v = -pend.theta * DEG; s.rot.vel = -pend.omega * DEG; s.rot.t = s.rot.v;
      const decay = Math.exp(-dt / 0.13); this.drag.resX *= decay; this.drag.resY *= decay;
    }

    const [bx, by] = this.bodyOffset(dragging, hang, box);
    const away = dragging || Math.hypot(bx, by) > 1;
    if (away !== this.away) { this.away = away; this.slot.toggleAttribute("data-away", away); }
    if (!this.reduced && (m === "drag" || ((m === "land" || m === "home") && Math.hypot(s.px.vel, s.py.vel) > 90))) this.trail.add(this.slotX + bx, this.slotY + by, now);
    if (this.trail.active()) this.trail.draw(now, S * 0.5, this.ink, this.slotX, this.slotY);
    const canSleep = quiet && !dragging && (this.opts.tether === "stay" || !away) && !this.trail.active() && areSpringsSettled(this.springs);
    if (canSleep) snapSpringsToTargets(this.springs);
    if (!this.animating && !canSleep) { this.animating = true; this.slot.setAttribute("data-animating", "true"); }
    this.render(dt, t, dragging, hang, box);
    return !canSleep;
  }

  protected bodyOffset(dragging: boolean, hang: number, box?: TraitSafeBox | null): [number, number] {
    const s = this.s;
    if (!dragging) return [s.px.v, s.py.v];
    const th = this.reduced ? 0 : this.drag.pend.theta;
    let bx = s.px.v + hang * Math.sin(th) + this.drag.resX, by = s.py.v + hang * Math.cos(th) + this.drag.resY;
    const b = box === undefined ? this.safeBox() : box;
    if (b) { const c = clampBodyToWall(this.slotX + bx, this.slotY + by, b); bx = c.x - this.slotX; by = c.y - this.slotY; }
    return [bx, by];
  }

  private writeTransform(el: HTMLElement, value: string): void { if (this.written.get(el) === value) return; this.written.set(el, value); el.style.transform = value; }

  private render(dt: number, t: number, dragging: boolean, hang: number, box: TraitSafeBox | null): void {
    const s = this.s, m = this.mode, k = s.sz.v, f = (n: number, p = 2) => n.toFixed(p), pxUnit = (this.size * 2.79) / 240;
    this.bobPhase += dt * (m === "think" ? 0.9 : 1.25);
    const oy = s.oy.v + s.bob.v * Math.sin(this.bobPhase + this.seed) * (m === "think" ? 2.4 : 1.8), shift = 43 * k * (1 - s.sy.v) * s.an.v;
    this.writeTransform(this.rootLayer, `translate3d(${f(s.ox.v * pxUnit)}px, ${f((oy + shift) * pxUnit)}px, 0) scale3d(${f(s.sx.v * k, 4)}, ${f(s.sy.v * k, 4)}, 1) rotate(${f(s.rot.v)}deg)`);
    this.writeTransform(this.propsLayer, `translate3d(${f(s.ox.v * pxUnit)}px, ${f(oy * pxUnit)}px, 0) scale(${f(k, 4)})`);
    this.writeTransform(this.faceLayer, `translate3d(${f(s.gx.v * 2.6 * pxUnit, 2)}px, ${f(s.gy.v * 2 * pxUnit, 2)}px, 0)`);
    this.writeTransform(this.eyesLayer, `translate3d(${f(s.gx.v * 4.2 * pxUnit, 2)}px, ${f(s.gy.v * 3.4 * pxUnit, 2)}px, 0)`);
    const [bx, by] = this.bodyOffset(dragging, hang, box);
    this.writeTransform(this.body, `translate3d(${f(bx, 1)}px, ${f(by, 1)}px, 0)`);

    const spun = m === "spin" || m === "fall" || m === "settle";
    const speed = spun ? clamp((Math.abs(s.rot.vel) - 700) / 1500, 0, 0.85) : 0;
    if (speed > 0.002) {
      this.arcsVisible = true; this.arcs.style.opacity = f(speed, 3);
      this.arcs.setAttribute("transform", `rotate(${f((s.rot.v * 0.18) % 360, 1)} 50 50)`);
    } else if (this.arcsVisible) { this.arcsVisible = false; this.arcs.style.opacity = "0"; }

    const dazed = m === "dizzy" || m === "tumble";
    if (dazed) {
      this.starsVisible = true;
      this.stars.forEach((star, i) => {
        const a = t * 3.2 + i * 2.094, sn = Math.sin(a);
        star.setAttribute("transform", `translate(${f(50 + Math.cos(a) * 32)} ${f(-6 + sn * 8)}) scale(${f(1 + 0.35 * sn, 3)})`);
        star.style.opacity = sn < 0 ? "0.45" : "1";
      });
    } else if (this.starsVisible) { this.starsVisible = false; this.stars.forEach((star) => { star.style.opacity = "0"; }); }
  }
}

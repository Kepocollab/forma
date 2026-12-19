import { IntroField } from "./introField";
import { snapPoint, type GlovePose } from "./gloveHand";
import { addFresh } from "../trait/addFresh";
import { IntroClock, waveArrival } from "./introClock";
import { turnFaceOpacity } from "./introTurn";
import type { IntroWall } from "./introWall";
import { startSnapSky } from "./snapSky";

export interface IntroEls {
  host: HTMLElement;
  traitStage: HTMLElement;
  rootLayer: HTMLElement;
  backLayer: HTMLElement;
  faceLayer: HTMLElement;
  eyesLayer: HTMLElement;
  extras: SVGSVGElement;
  hand: SVGGElement;
}

type Ease = (u: number) => number;
type Key = "k" | "ox" | "oy" | "sx" | "sy" | "rot" | "ang" | "gx" | "gy" | "hand" | "hrot" | "bob";
interface Tween { key: Key; from: number; to: number; start: number; dur: number; ease: Ease; done: () => void }

const out: Ease = (u) => 1 - (1 - u) ** 3;
const inOut: Ease = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
const back: Ease = (u) => { const k = 1.9; return 1 + (k + 1) * (u - 1) ** 3 + k * (u - 1) ** 2; };
const fallIn: Ease = (u) => u * u;
const f = (n: number, p = 2): string => n.toFixed(p);
const HAND_AT = { x: 78, y: 16, scale: 1.3 };
/** From the start of `play()` to the snap, summed from the choreography's waits below. */
const SNAP_AFTER_MS = 4030;

/**
 * Home entrance choreography: lands facing us, inspects the stage, hops around,
 * snaps its glove (time hangs, then a shockwave sweeps the wall of chat away
 * and lays the home out in order), then spins back and waves. Zero SVG filters.
 */
export class IntroPlayer {
  private readonly a: Record<Key, number> = { k: 0.55, ox: 0, oy: 16, sx: 1, sy: 1, rot: 0, ang: 0, gx: 0, gy: 0, hand: 0, hrot: 0, bob: 0 };
  private readonly tweens = new Set<Tween>();
  private readonly timers = new Set<number>();
  private readonly written = new Map<Element, string>();
  private raf = 0;
  private token = 0;
  private bobPhase = 0;
  private last = 0;
  private pxUnit = (56 * 2.79) / 240;
  private readonly waits = new Set<{ at: number; tk: number; resolve: (alive: boolean) => void }>();
  private prepared = false;
  private lastHandOpacity = "";
  private lastFaceOpacity = "";
  private pendingSnapTk: number | null = null;

  constructor(
    private readonly els: IntroEls,
    private readonly field: IntroField,
    private readonly stage: HTMLElement | null,
    private readonly clock: IntroClock,
    private readonly wall: IntroWall | null,
  ) {}

  /** Measures the companion's scale once, ahead of motion. */
  prepare(): void {
    if (this.prepared) return;
    this.prepared = true;
    const rawS = Number.parseFloat(getComputedStyle(this.els.host).getPropertyValue("--s")) || 56;
    this.pxUnit = (rawS * 2.79) / 240;
  }

  async play(): Promise<boolean> {
    const tk = ++this.token, a = this.a;
    this.prepare();
    this.face("wide", "o");
    // The snap lands while the wall is still filling: about 70 % of its words are out by then.
    this.wall?.pace(SNAP_AFTER_MS, 0.7);
    this.last = this.clock.tick(performance.now());
    this.raf = window.requestAnimationFrame(this.tick);
    const ok = (ms: number) => this.wait(ms, tk);

    // Lands, facing us.
    this.to("k", 1, 460, back); this.to("oy", 0, 500, out); this.to("bob", 1, 600);
    if (!await ok(620)) return false;
    // Puzzled: looks left, then right, at the stage.
    this.face("neutral", "hmm", "raise");
    this.to("gx", -1, 380, inOut); this.to("rot", -7, 420, inOut); this.to("ox", -2, 420, inOut);
    if (!await ok(760)) return false;
    this.blink();
    this.to("gx", 1, 440, inOut); this.to("rot", 7, 480, inOut); this.to("ox", 2, 480, inOut);
    if (!await ok(320)) return false;
    this.els.extras.classList.add("q-on");
    this.els.backLayer.classList.add("q-on");
    if (!await ok(560)) return false;
    this.to("gx", 0, 260, inOut); this.to("gy", -0.4, 260, inOut); this.to("rot", 0, 300, inOut); this.to("ox", 0, 300, inOut);
    if (!await ok(360)) return false;

    // A little hop, turning round in the air.
    this.face("neutral", "flat", "focus");
    this.els.extras.classList.remove("q-on");
    this.els.backLayer.classList.remove("q-on");
    this.to("bob", 0, 120); this.to("sy", 0.86, 120); this.to("sx", 1.1, 120);
    if (!await ok(120)) return false;
    this.to("sy", 1.08, 160, out); this.to("sx", 0.94, 160, out); this.to("oy", -20, 220, out);
    await this.to("ang", 180, 380, inOut);
    if (!this.alive(tk)) return false;
    this.to("oy", 0, 150, fallIn); this.to("sy", 1, 150);
    if (!await ok(150)) return false;
    this.to("sy", 0.84, 70); this.to("sx", 1.12, 70);
    if (!await ok(70)) return false;
    this.to("sy", 1, 320, back); this.to("sx", 1, 320, back); this.to("gy", 0, 300);
    if (!await ok(260)) return false;

    // The glove: pinch, recoil, then the snap.
    this.pose("pinch"); this.to("hand", 1, 200, back); this.to("hrot", -8, 200, out);
    if (!await ok(260)) return false;
    this.to("rot", -5, 160, out); this.to("sx", 1.05, 160); this.to("sy", 0.95, 160); this.to("hrot", -14, 160, out);
    if (!await ok(170)) return false;
    this.pose("snap"); this.flash("f-snap", 700);
    this.to("rot", 3, 110, out); this.to("sx", 0.96, 90); this.to("sy", 1.05, 90); this.to("hrot", 8, 100, out);
    this.snap();
    if (!await ok(140)) return false;
    this.to("sx", 1, 280, back); this.to("sy", 1, 280, back); this.to("rot", 0, 320, back); this.to("hrot", 0, 200);
    if (!await ok(380)) return false;
    await this.to("hand", 0, 200, inOut);
    if (!await ok(240)) return false;

    // Whirls back round to us, lands with a bounce and waves hello.
    this.to("oy", -14, 260, out);
    await this.to("ang", 720, 560, inOut);
    if (!this.alive(tk)) return false;
    a.ang = 0;
    this.to("oy", 0, 130, fallIn);
    if (!await ok(120)) return false;
    this.to("sy", 0.84, 70); this.to("sx", 1.13, 70);
    if (!await ok(70)) return false;
    this.to("sy", 1, 340, back); this.to("sx", 1, 340, back); this.to("bob", 1, 400);
    this.face("happy", "smile"); this.pose("wave");
    this.to("hand", 1, 160, back); this.to("rot", 6, 130); this.to("oy", 4, 130);
    if (!await ok(130)) return false;
    this.to("rot", 0, 220, back); this.to("oy", 0, 220, back);
    for (const r of [-16, 14, -12, 10, 0]) { await this.to("hrot", r, 85, inOut); if (!this.alive(tk)) return false; }
    this.face("neutral", "smile"); this.flash("f-wink", 430);
    if (!await ok(300)) return false;
    await Promise.all([this.to("hand", 0, 160, inOut), this.to("bob", 0, 220, inOut)]);
    if (!this.alive(tk)) return false;
    if (!await ok(200)) return false;
    this.face("neutral");
    return this.alive(tk);
  }

  stop(): void {
    this.token += 1;
    this.pendingSnapTk = null;
    window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    for (const t of this.tweens) t.done();
    this.tweens.clear();
    for (const w of this.waits) w.resolve(false);
    this.waits.clear();
    this.field.release();
  }

  private alive(tk: number): boolean { return tk === this.token; }

  /** Waits on the intro's clock, so a pause in time stretches it. */
  private wait(ms: number, tk: number): Promise<boolean> {
    return new Promise((resolve) => { this.waits.add({ at: this.clock.v + ms, tk, resolve }); });
  }

  private to(key: Key, to: number, ms: number, ease: Ease = out): Promise<void> {
    return new Promise((done) => {
      for (const t of this.tweens) if (t.key === key) { this.tweens.delete(t); t.done(); }
      this.tweens.add({ key, from: this.a[key], to, start: this.clock.v, dur: Math.max(1, ms), ease, done });
    });
  }

  private face(eyes: string, mouth = "none", brows = "none"): void {
    const d = this.els.traitStage.dataset;
    d.eyes = eyes; d.mouth = mouth; d.brows = brows;
  }

  private blink(): void {
    this.els.traitStage.classList.add("blink");
    const id = window.setTimeout(() => { this.timers.delete(id); this.els.traitStage.classList.remove("blink"); }, 110);
    this.timers.add(id);
  }

  private flash(cls: string, ms: number): void {
    const target = cls === "f-wink" ? this.els.traitStage : this.els.extras;
    addFresh(target, cls);
    const id = window.setTimeout(() => { this.timers.delete(id); target.classList.remove(cls); }, ms);
    this.timers.add(id);
  }

  private pose(pose: GlovePose): void { this.els.hand.dataset.pose = pose; }

  private snap(): void {
    this.pendingSnapTk = this.token;
  }

  /** The snap: time hangs, then the wave sweeps the wall away and the tiles land in its wake. */
  private snapNow(now: number): void {
    const [x, y] = snapPoint();
    const ctm = this.els.hand.getScreenCTM();
    const host = this.stage;
    if (!ctm || !host) return;
    const p = new DOMPoint(x, y).matrixTransform(ctm);
    let reach: number;
    if (this.wall) reach = this.wall.snap(p.x, p.y, now);
    else {
      const box = host.getBoundingClientRect();
      reach = Math.hypot(Math.max(p.x - box.left, box.right - p.x), Math.max(p.y - box.top, box.bottom - p.y)) + 80;
      this.clock.warp(now);
    }
    this.field.reveal(p.x, p.y, (dist) => waveArrival(dist, reach));
    startSnapSky(p.x, p.y, reach, now);
  }

  private write(el: Element, val: string, apply: () => void): void {
    if (this.written.get(el) === val) return;
    this.written.set(el, val); apply();
  }

  private tick = (now: number): void => {
    this.raf = window.requestAnimationFrame(this.tick);
    const v = this.clock.tick(now);
    const dt = Math.min(0.05, Math.max(0, (v - this.last) / 1000));
    this.last = v;
    for (const t of this.tweens) {
      const u = Math.min(1, (v - t.start) / t.dur);
      this.a[t.key] = t.from + (t.to - t.from) * t.ease(u);
      if (u >= 1) { this.tweens.delete(t); t.done(); }
    }
    for (const w of this.waits) if (v >= w.at) { this.waits.delete(w); w.resolve(this.alive(w.tk)); }
    this.render(dt);
    if (this.pendingSnapTk !== null) {
      const tk = this.pendingSnapTk;
      this.pendingSnapTk = null;
      if (this.alive(tk)) this.snapNow(now);
    }
  };

  private render(dt: number): void {
    const a = this.a, e = this.els, u = this.pxUnit;
    this.bobPhase += dt * 1.25;
    const oy = a.oy + a.bob * Math.sin(this.bobPhase) * 1.8;
    const shift = 43 * a.k * (1 - a.sy);
    const bodyCss = `translate3d(${f(a.ox * u)}px, ${f((oy + shift) * u)}px, 0) scale3d(${f(a.sx * a.k, 4)}, ${f(a.sy * a.k, 4)}, 1) rotate(${f(a.rot)}deg)`;
    this.write(e.rootLayer, bodyCss, () => { e.rootLayer.style.transform = bodyCss; });
    this.write(e.backLayer, bodyCss, () => { e.backLayer.style.transform = bodyCss; });

    const ang = (a.ang * Math.PI) / 180, cs = Math.cos(ang);
    // Rigid and centered while the turn fades it: no squash or sideways slide, so eyes and brows stay aligned.
    const faceCss = `translate3d(${f(a.gx * 2.6 * u, 2)}px, ${f(a.gy * 2 * u, 2)}px, 0)`;
    this.write(e.faceLayer, faceCss, () => { e.faceLayer.style.transform = faceCss; });
    const faceOp = f(turnFaceOpacity(a.ang), 3);
    if (faceOp !== this.lastFaceOpacity) { this.lastFaceOpacity = faceOp; e.faceLayer.style.opacity = faceOp; }

    const eyesCss = `translate3d(${f(a.gx * 4.2 * u, 2)}px, ${f(a.gy * 3.4 * u, 2)}px, 0)`;
    this.write(e.eyesLayer, eyesCss, () => { e.eyesLayer.style.transform = eyesCss; });

    const hx = 50 + a.ox + HAND_AT.x * a.k, hy = 50 + oy + HAND_AT.y * a.k;
    // Facing us (cs >= 0): screen-right is the character's left hand (thumb inward).
    // Turned away (cs < 0): screen-right is its right hand, so mirror X for true right-hand anatomy.
    const hs = HAND_AT.scale * a.k * a.hand;
    const hFlip = cs < 0 ? -1 : 1;
    const handT = `translate(${f(hx)} ${f(hy)}) rotate(${f(a.hrot, 1)}) scale(${f(hs * hFlip, 4)} ${f(hs, 4)})`;
    this.write(e.hand, handT, () => e.hand.setAttribute("transform", handT));
    const handOp = a.hand > 0.02 ? "1" : "0";
    if (handOp !== this.lastHandOpacity) { this.lastHandOpacity = handOp; e.hand.style.opacity = handOp; }
  }
}

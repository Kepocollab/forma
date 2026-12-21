import { clamp } from "./traitPhysics";
import { capThrowVelocity, clampPointToSafeBox } from "./traitBounds";
import { TraitRig, type TraitMode } from "./traitRig";
import type { TraitBase, TraitCueKind } from "./traitCues";

const KNOCKED: readonly TraitMode[] = ["fall", "tumble", "dizzy", "getup"];
const DEG = 180 / Math.PI;

/** Every pose of the Trait. Each sequence owns a token; any newer pose cancels it. */
export class TraitActor extends TraitRig {
  private lastClick = 0; private lastPulse = 0; private lastInkTheme = ""; private dragStage: HTMLElement | null = null;
  override destroy(): void { this.clearDragStage(); super.destroy(); }
  private clearDragStage(): void { if (this.dragStage) { delete this.dragStage.dataset.draggingCompanion; this.dragStage = null; } }

  setBase(base: TraitBase): void {
    if (base === this.base) return;
    this.base = base;
    if (this.isBase()) {
      this.token += 1;
      const s = this.s;
      for (const sp of [s.rot, s.ox, s.oy, s.sx, s.sy, s.sz]) sp.reset();
      s.sx.t = 1; s.sy.t = 1; s.sz.t = this.zoom; s.ox.t = 0; s.oy.t = 0; s.an.t = 1;
      this.applyBasePose();
    }
    this.wake();
  }

  cue(kind: TraitCueKind): void {
    if (this.held() && kind !== "shrink" && kind !== "grow") return;
    this.wake();
    if (kind === "enter") void this.enter();
    else if (kind === "wink") void this.wink();
    else if (kind === "done") void this.done();
    else if (kind === "oops") void this.oops();
    else if (kind === "stopped") void this.stopped();
    else if (kind === "shrink") void this.resize(0.72 * this.zoom);
    else void this.resize(1.32 * this.zoom);
  }

  /** A new resting size (right-click + / −): the body swells or squeezes into it, then settles. */
  async zoomTo(z: number, animate = true): Promise<void> {
    const up = z > this.zoom, s = this.s; this.zoom = z; this.wake();
    if (!animate || this.reduced) { s.sz.snap(z); return; } const tk = this.begin(up ? "grow" : "shrink");
    this.face(up ? "wide" : "squeeze", up ? "bigo" : "flat"); this.flash(up ? "burst" : "comp", 560);
    s.sz.tune(up ? 230 : 300, up ? 10 : 17); s.sz.t = z;
    if (up) { s.sy.vel += 3.2; s.sx.vel -= 2.4; } else { s.sx.vel += 2.6; s.sy.vel -= 2; }
    if (!await this.w(620, tk)) return;
    this.face("happy", up ? "grin" : "smile"); if (await this.w(420, tk)) this.rest();
  }

  /** One streamed line: a nod and a pencil stroke while drawing. */
  pulse(): void {
    const now = performance.now();
    if (this.mode !== "work" || now - this.lastPulse < 170) return;
    this.lastPulse = now; const s = this.s; s.sy.vel -= 1.6; s.sx.vel += 1.2; s.oy.vel += 26;
    this.flash("scribble", 560); this.wake();
  }
  protected held(): boolean { return this.mode === "hold" || this.mode === "drag"; }
  protected begin(mode: TraitMode): number { this.token += 1; this.omega = 0; this.combo = 0; this.reset(); this.mode = mode; this.wake(); return this.token; }
  protected async w(ms: number, tk: number): Promise<boolean> { await this.delay(ms); return !this.dead && this.token === tk; }

  private async enter(): Promise<void> {
    const tk = this.begin("enter"), s = this.s;
    if (this.reduced) { this.rest(); return; }
    s.sz.snap(0.76 * this.zoom); s.sz.tune(140, 14); s.sz.t = this.zoom;
    s.oy.snap(-190); s.oy.tune(68, 2.5); s.oy.vel = 0; s.oy.t = 0;
    s.sy.snap(1.16); s.sx.snap(0.86); s.sy.t = 1.22; s.sx.t = 0.82;
    s.rot.snap(-9); s.rot.tune(110, 13); s.rot.t = 0;
    this.look = { dx: 0, dy: 0.45 }; this.face("wide", "o");
    if (!await this.w(210, tk)) return;
    s.oy.tune(220, 14); s.oy.t = 0;
    s.sy.tune(260, 12); s.sx.tune(260, 12);
    s.sy.t = 0.72; s.sx.t = 1.28; s.sy.vel -= 3.2; s.sx.vel += 2.8; s.rot.t = 5;
    this.look = { dx: 0, dy: -0.18 }; this.flash("dust", 580); this.face("happy", "smile");
    if (!await this.w(115, tk)) return;
    s.oy.tune(200, 11); s.oy.vel = -380; s.oy.t = 0;
    s.sy.t = 1.15; s.sx.t = 0.87; s.rot.t = -3;
    if (!await this.w(275, tk)) return;
    s.sy.t = 1; s.sx.t = 1; s.rot.t = 0; s.sy.vel -= 3.4; s.sx.vel += 3.0; this.look = null;
    if (!await this.w(420, tk)) return;
    this.applyBasePose();
  }

  private async wink(): Promise<void> {
    if (!this.isBase()) return;
    const tk = this.begin("wink"), s = this.s;
    if (this.reduced) { this.face("neutral", "smile"); this.flash("wink", 600); if (await this.w(680, tk)) this.applyBasePose(); return; }
    s.rot.tune(110, 14); s.rot.t = 7.5;
    s.sy.tune(190, 15); s.sx.tune(190, 15); s.sy.t = 0.94; s.sx.t = 1.05;
    s.oy.tune(150, 15); s.oy.t = -4;
    this.look = { dx: 0.28, dy: -0.1 }; this.face("neutral", "smile"); this.flash("wink", 540);
    if (!await this.w(540, tk)) return;
    s.rot.t = 0; s.sy.t = 1; s.sx.t = 1; s.oy.t = 0; s.sy.vel += 0.9; s.sx.vel -= 0.7; this.look = null;
    if (await this.w(360, tk)) this.applyBasePose();
  }

  private async done(): Promise<void> {
    const tk = this.begin("done"), s = this.s;
    this.face("happy", "grin");
    if (this.reduced) { this.flash("done", 1800); if (await this.w(1600, tk)) this.rest(); return; }
    s.sy.t = 0.8; s.sx.t = 1.16;
    if (!await this.w(140, tk)) return;
    s.sy.t = 1.12; s.sx.t = 0.92; s.oy.t = -20; this.flash("done", 1800);
    if (!await this.w(200, tk)) return;
    s.sy.t = 1; s.sx.t = 1; s.oy.t = 0;
    if (!await this.w(200, tk)) return;
    s.sy.vel -= 5; s.sx.vel += 4.5;
    if (!await this.w(1100, tk)) return;
    this.face("neutral", "smile");
    if (await this.w(500, tk)) this.rest();
  }

  private async oops(): Promise<void> {
    const tk = this.begin("oops"), s = this.s;
    this.face("wide", "flat", "worried"); this.state("sweat", true);
    s.sy.t = 0.92; s.sx.t = 1.06; s.oy.t = 3;
    if (!await this.w(260, tk)) return;
    this.face("neutral", "wavy", "worried"); s.rot.tune(420, 11);
    for (const a of [-8, 7, -5, 3, 0]) { s.rot.t = a; if (!await this.w(90, tk)) return; }
    if (await this.w(1500, tk)) this.rest();
  }

  private async stopped(): Promise<void> {
    const tk = this.begin("oops");
    this.face("neutral", "flat"); this.s.oy.vel += 40;
    if (await this.w(900, tk)) this.rest();
  }

  /** Mimes a resize request: shrink (inhale, compress) or grow (crouch, jelly), then pops back. */
  private async resize(factor: number): Promise<void> {
    const tk = this.begin(factor < 1 ? "shrink" : "grow"), s = this.s;
    if (factor < 1) {
      this.face("squeeze", "flat"); this.state("sweat", true);
      s.sz.t = 1.08 * this.zoom; s.sy.t = 1.05;
      if (!await this.w(320, tk)) return;
      this.flash("comp", 700); s.sz.tune(560, 28); s.sz.t = factor; s.sx.t = 1.15; s.sy.t = 0.8;
      if (!await this.w(170, tk)) return;
      s.sx.t = 1; s.sy.t = 1; s.sx.vel -= 2; s.sy.vel += 2.5;
      if (!await this.w(220, tk)) return;
      this.state("sweat", false); this.face("wide", "o");
    } else {
      this.face("wide", "bigo"); s.sy.t = 0.84; s.sx.t = 1.12;
      if (!await this.w(280, tk)) return;
      this.flash("burst", 820); s.sz.tune(240, 7); s.sz.t = factor;
      s.sx.tune(300, 6); s.sy.tune(300, 6); s.sx.t = 1; s.sy.t = 1; s.sy.vel += 4; s.sx.vel -= 3;
      if (!await this.w(700, tk)) return;
      this.face("happy", "grin");
    }
    if (!await this.w(850, tk)) return;
    s.sz.tune(300, 13); s.sz.t = this.zoom; this.face("neutral", "smile");
    if (await this.w(520, tk)) this.rest();
  }

  /** Pointer down: an immediate tactile squash before anything is decided. */
  press(): void { if (this.mode === "spin" || KNOCKED.includes(this.mode)) return; this.s.sy.t = 0.93; this.s.sx.t = 1.06; this.wake(); }
  unpress(): void { if (!this.held()) { this.s.sx.t = 1; this.s.sy.t = 1; this.wake(); } }

  /** Picked up at (x, y): caches stage bounds once, notifies stage, and pivots at 120 Hz. */
  grab(x: number, y: number): void {
    const s = this.s;
    this.token += 1; this.omega = 0; this.combo = 0;
    for (const name of ["think", "work", "ground"] as const) this.state(name, false);
    this.normRot();
    const r = this.refreshSlotRect();
    this.applySlotRect(r, this.opts.tether === "stay" || this.held());
    const [bx, by] = this.bodyOffset(false, 0);
    const hang = this.size * 0.52 * s.sz.v;
    const pivotX = x - this.slotX, pivotY = y - this.slotY;
    this.mode = "hold"; this.look = null;
    this.drag.x = x; this.drag.y = y;
    const stageEl = this.opts.bounds ? this.slot.closest<HTMLElement>(this.opts.bounds) : null;
    this.dragStage = stageEl;
    if (stageEl) stageEl.dataset.draggingCompanion = "true";
    this.drag.stageEl = stageEl; this.drag.vpW = window.innerWidth; this.drag.vpH = window.innerHeight;
    this.drag.bounds = stageEl?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    s.px.snap(pivotX); s.py.snap(pivotY); s.px.tune(1100, 66); s.py.tune(1100, 66);
    this.drag.pend.theta = clamp(-s.rot.v / DEG, -1, 1); this.drag.pend.omega = 0;
    this.drag.resX = bx - pivotX - hang * Math.sin(this.drag.pend.theta);
    this.drag.resY = by - pivotY - hang * Math.cos(this.drag.pend.theta);
    s.an.t = -1; this.face("wide", "o", "worried"); this.state("sweat", true);
    const theme = document.documentElement.dataset.theme ?? "";
    if (theme !== this.lastInkTheme) { this.lastInkTheme = theme; this.ink = getComputedStyle(document.documentElement).getPropertyValue("--fg").trim() || this.ink; }
    this.wake();
  }

  move(x: number, y: number): void { if (!this.held()) return; this.drag.x = x; this.drag.y = y; this.mode = "drag"; this.wake(); }

  /** Cleanly hands off a drag release to an active window link without clobbering perch targets or token. */
  protected releaseForLink(): void {
    const wasDragging = this.held() || this.dragStage !== null;
    this.clearDragStage();
    if (!wasDragging) return;
    const s = this.s, pend = this.drag.pend, hang = this.size * 0.52 * s.sz.v;
    const [bx, by] = this.bodyOffset(true, hang);
    const th = this.reduced ? 0 : pend.theta, w = this.reduced ? 0 : pend.omega;
    const { vx, vy } = capThrowVelocity(s.px.vel + hang * Math.cos(th) * w, s.py.vel - hang * Math.sin(th) * w);
    s.px.v = bx; s.py.v = by; s.px.t = bx; s.py.t = by; s.px.vel = vx * 0.15; s.py.vel = vy * 0.15;
    this.drag.resX = 0; this.drag.resY = 0; pend.theta = 0; pend.omega = 0;
    for (const sp of [s.rot, s.ox, s.oy, s.sx, s.sy, s.an]) sp.reset();
    this.normRot(); s.rot.t = 0; s.ox.t = 0; s.oy.t = 0; s.sx.t = 1; s.sy.t = 1; s.an.t = 1;
    this.state("sweat", false); this.face("neutral", "smile");
    if (this.held()) this.mode = "land";
    this.wake();
  }

  /** Let go: the swing's momentum carries into a short glide, then it lands and heads home. */
  async release(): Promise<void> {
    this.clearDragStage();
    if (!this.held()) return;
    const s = this.s, pend = this.drag.pend, hang = this.size * 0.52 * s.sz.v;
    const [bx, by] = this.bodyOffset(true, hang);
    const th = this.reduced ? 0 : pend.theta, w = this.reduced ? 0 : pend.omega;
    const { vx, vy } = capThrowVelocity(s.px.vel + hang * Math.cos(th) * w, s.py.vel - hang * Math.sin(th) * w);
    s.px.snap(bx); s.py.snap(by); s.px.vel = vx; s.py.vel = vy;
    this.drag.resX = 0; this.drag.resY = 0;
    const tk = ++this.token;
    this.mode = "land"; s.an.t = 1; this.state("sweat", false);
    s.rot.reset(); s.rot.t = 0; s.oy.t = 0; s.sy.t = 1; s.sx.t = 1;
    this.face("happy", "smile"); this.blinkNow(); this.wake();
    if (this.opts.tether === "leash") { s.px.tune(260, 15); s.py.tune(260, 15); s.px.t = 0; s.py.t = 0; this.mode = "home"; return; }
    const box = this.safeBox();
    const target = box ? clampPointToSafeBox(this.slotX + bx + vx * 0.1, this.slotY + by + vy * 0.1, box) : { x: this.slotX + bx, y: this.slotY + by };
    const tx = target.x - this.slotX, ty = target.y - this.slotY;
    s.px.tune(160, 24); s.py.tune(160, 24);
    if (this.reduced) {
      s.px.snap(tx); s.py.snap(ty);
      if (this.opts.tether === "stay") { this.applyBasePose(); return; }
      if (!await this.w(950, tk)) return;
      this.mode = "home"; s.px.snap(0); s.py.snap(0); s.oy.snap(0); this.applyBasePose(); return;
    }
    s.px.t = tx; s.py.t = ty;
    if (!await this.w(170, tk)) return;
    s.sy.vel -= 4.5; s.sx.vel += 4;
    if (this.opts.tether === "stay") { if (await this.w(340, tk)) this.applyBasePose(); return; }
    if (!await this.w(950, tk)) return;
    this.mode = "home"; this.face("neutral", "smile");
    s.px.tune(90, 17); s.py.tune(90, 17); s.px.t = 0; s.py.t = 0; s.oy.t = -10;
    if (await this.w(180, tk)) s.oy.t = 0;
  }

  /** Clicks 1–2 give a gentle nod (letting double-click close chat); click 3 mini-spins; heavy spam spins faster until fall. */
  click(): number {
    const s = this.s;
    this.wake();
    if (KNOCKED.includes(this.mode)) { s.sx.vel += 3; s.sy.vel -= 3; return 0; }
    const now = performance.now();
    this.combo = now - this.lastClick < 480 ? this.combo + 1 : 1;
    this.lastClick = now; const c = this.combo;
    s.sx.t = 1; s.sy.t = 1;
    if (this.reduced) { void this.done(); return c; }
    if (c <= 2) { this.face("happy", "smile"); s.sy.vel -= 1.6; s.sx.vel += 1.4; return c; }
    if (this.mode !== "spin") {
      this.token += 1; this.look = null; s.an.t = 1; s.oy.t = 0; this.normRot();
      for (const name of ["think", "work", "sweat"] as const) this.state(name, false);
      if (this.mode !== "settle") this.omega = 0;
    }
    this.mode = "spin";
    this.omega = c === 3 ? 420 : Math.min(3600, Math.max(0, this.omega) + 560 + c * 140);
    this.face(c >= 8 ? "squeeze" : c >= 4 ? "wide" : "happy", c >= 8 ? "wavy" : c >= 4 ? "bigo" : "grin");
    s.sy.vel -= 2.2; s.sx.vel += 2;
    if (c >= 10) void this.fall();
    return c;
  }

  /** Keyboard activation: one friendly nod, never a combo. */
  nudge(): void { this.lastClick = 0; this.click(); }

  private async fall(): Promise<void> {
    const tk = ++this.token, s = this.s;
    this.mode = "fall"; this.face("spiral", "wavy");
    if (!await this.w(700, tk)) return;
    const base = Math.ceil(s.rot.v / 360) * 360, k = s.sz.v;
    this.fallBase = base; this.mode = "tumble";
    s.rot.vel = this.omega; this.omega = 0; s.rot.tune(60, 8); s.rot.t = base + 100;
    s.sx.t = 1; s.ox.t = 6; s.oy.tune(320, 8); s.oy.t = 22;
    this.ground.setAttribute("d", `M${50 - 44 * k} ${72 + 43 * k} q${44 * k} 2 ${88 * k} -1`);
    this.state("ground", true);
    if (!await this.w(150, tk)) return;
    s.sy.vel -= 7; s.sx.vel += 6; this.flash("dust", 600);
    if (!await this.w(420, tk)) return;
    this.mode = "dizzy";
    if (!await this.w(2700, tk)) return;
    this.mode = "getup"; this.face("squeeze", "flat");
    s.oy.tune(220, 15); s.oy.t = -16; s.ox.t = 0; s.rot.tune(110, 12); s.rot.t = base + 360;
    if (!await this.w(260, tk)) return;
    s.oy.t = 0; this.state("ground", false);
    if (!await this.w(260, tk)) return;
    s.sy.vel -= 4; s.sx.vel += 3.5; this.face("neutral", "flat"); s.rot.tune(420, 11);
    for (const a of [14, -12, 9, -6, 3, 0]) { s.rot.t = base + 360 + a; if (!await this.w(85, tk)) return; }
    this.blinkNow(); this.face("neutral", "smile");
    if (!await this.w(700, tk)) return;
    this.combo = 0; this.rest();
  }
}

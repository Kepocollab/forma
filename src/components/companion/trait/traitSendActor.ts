import { resolveCompanionCenter, type AvoidBox, type AvoidMargins } from "@/desktop/companionOrigin";
import { computeTraitSafeMargins, resolveStageBottomChrome } from "./traitBounds";
import { TraitActor } from "./traitActor";

export interface ScreenPoint { x: number; y: number }

/** Trait SVGs share one viewBox: -70 -70 240 240. */
const VIEW_MIN = -70;
const VIEW_SIZE = 240;
const MOUTH: ScreenPoint = { x: 50, y: 64 };
/** Thumb tip of the snapping hand, placed at translate(84 -26) scale(.9) in the props layer. */
const THUMB: ScreenPoint = { x: 84 + 15 * 0.9, y: -26 + 4 * 0.9 };
const SIP_GAP_MS = 80;

/** Every mounted Trait that can eat or burn a sent message. */
const live = new Set<TraitSendActor>();

/** The Trait whose mouth is closest to the field being sent. */
export function nearestTrait(to: DOMRect): TraitSendActor | null {
  const cx = to.left + to.width / 2, cy = to.top + to.height / 2;
  let best: TraitSendActor | null = null, bestDistance = Infinity;
  for (const actor of live) {
    const p = actor.mouthPoint();
    if (!p) continue;
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d < bestDistance) { bestDistance = d; best = actor; }
  }
  return best;
}

const bySlot = new WeakMap<Element, TraitSendActor>();
/** The Trait mounted in this slot (the companion's button), if any. */
export function traitActorOf(slot: Element | null): TraitSendActor | null { return slot ? bySlot.get(slot) ?? null : null; }

/** The send reactions: aspirate the message with satisfaction, or snap the fingers and let it burn. */
export class TraitSendActor extends TraitActor {
  private lastSip = 0;
  private stayAvoid: AvoidBox | null = null;
  private stayMargins: AvoidMargins | undefined = undefined;

  override start(): void { live.add(this); bySlot.set(this.slot, this); super.start(); }
  override destroy(): void { live.delete(this); bySlot.delete(this.slot); super.destroy(); }

  /** Stores active desktop avoid box & safe viewport margins enforced while `tether === "stay"` and unlinked. */
  setStayConstraints(avoidRect: AvoidBox | null, margins?: AvoidMargins): void {
    this.stayAvoid = avoidRect;
    this.stayMargins = margins;
  }

  /** True while the user is actively holding or dragging Trait. */
  isDragging(): boolean { return this.held(); }

  /** Synchronously finalizes an active drag for window linking before perchAt/perchNow runs. */
  finishDragForLink(): void { this.releaseForLink(); }

  private clampStayTarget(x: number, y: number): ScreenPoint {
    if (this.opts.tether !== "stay" || typeof window === "undefined") return { x, y };
    if (typeof document !== "undefined" && document.documentElement.dataset.linkActive === "true") return { x, y };
    const r = (this.size * this.s.sz.v) / 2;
    const stageEl = this.drag.stageEl?.isConnected ? this.drag.stageEl : (this.opts.bounds ? this.slot.closest<HTMLElement>(this.opts.bounds) : null);
    const margins: AvoidMargins = this.stayMargins ?? { ...computeTraitSafeMargins(r, undefined, resolveStageBottomChrome(stageEl)), exactBottom: true };
    return resolveCompanionCenter({ x, y }, { w: window.innerWidth, h: window.innerHeight }, this.stayAvoid, false, margins);
  }

  override async release(): Promise<void> {
    if (typeof document !== "undefined" && document.documentElement.dataset.linkActive === "true") {
      this.releaseForLink();
      return;
    }
    const wasHeld = this.held();
    const pending = super.release();
    if (wasHeld && this.opts.tether === "stay") {
      const target = this.clampStayTarget(this.slotX + this.s.px.t, this.slotY + this.s.py.t);
      const tx = target.x - this.slotX, ty = target.y - this.slotY;
      if (this.reduced) { this.s.px.snap(tx); this.s.py.snap(ty); }
      else { this.s.px.t = tx; this.s.py.t = ty; }
      this.wake();
    }
    await pending;
  }

  /** Hops onto a screen point (where its feet rest) and stays there, eyes on what is below. */
  async perchAt(x: number, y: number): Promise<void> {
    this.releaseForLink();
    this.applySlotRect(this.refreshSlotRect(), this.opts.tether === "stay");
    const s = this.s, tk = ++this.token, lift = this.size * 0.46 * s.sz.v;
    this.mode = "land"; this.look = { dx: 0, dy: 0.6 };
    for (const name of ["think", "work", "sweat"] as const) this.state(name, false);
    this.normRot();
    s.an.t = 1; s.rot.reset(); s.rot.t = 0; s.sx.t = 1; s.sy.t = 1; s.ox.t = 0;
    s.px.vel *= 0.2; s.py.vel *= 0.2;
    s.px.tune(190, 22); s.py.tune(190, 22);
    s.px.t = x - this.slotX; s.py.t = y - lift - this.slotY;
    s.oy.tune(260, 17); s.oy.t = this.reduced ? 0 : -14; this.face("wide", "o"); this.wake();
    if (!await this.w(180, tk)) return;
    s.oy.t = 0;
    if (!await this.w(130, tk)) return;
    s.sy.vel -= 3.6; s.sx.vel += 3.0; this.face("happy", "smile"); this.blinkNow();
    if (!await this.w(340, tk)) return;
    this.applyBasePose(); this.look = { dx: 0, dy: 0.6 };
  }

  /** Keeps its feet on a moving point (the window is being dragged). */
  follow(x: number, y: number): void {
    const cur = this.syncSlot();
    if (cur.width < 1 || !this.slotInit) this.applySlotRect(this.refreshSlotRect(), this.opts.tether === "stay");
    const s = this.s, lift = this.size * 0.46 * s.sz.v;
    const tx = x - this.slotX, ty = y - lift - this.slotY;
    if (this.reduced) { s.px.snap(tx); s.py.snap(ty); this.wake(); return; }
    s.px.tune(2500, 100); s.py.tune(2500, 100);
    s.px.t = tx; s.py.t = ty; this.wake();
  }

  /** Snaps body center directly to a screen point (clamped inside safe bounds & outside active avoidRect). */
  snapTo(x: number, y: number): void {
    if (this.held()) return;
    this.applySlotRect(this.refreshSlotRect(), this.opts.tether === "stay");
    const target = this.clampStayTarget(x, y);
    this.s.px.snap(target.x - this.slotX);
    this.s.py.snap(target.y - this.slotY);
    this.wake();
  }

  /** Critically damped slide to a clamped safe target without jumping or resetting center. */
  nudgeTo(x: number, y: number): void {
    if (this.held()) return;
    this.applySlotRect(this.refreshSlotRect(), this.opts.tether === "stay");
    const target = this.clampStayTarget(x, y);
    const s = this.s, tx = target.x - this.slotX, ty = target.y - this.slotY;
    if (this.reduced) { s.px.snap(tx); s.py.snap(ty); this.wake(); return; }
    s.px.tune(180, 26); s.py.tune(180, 26);
    s.px.t = tx; s.py.t = ty;
    s.oy.t = 0; s.ox.t = 0; s.rot.t = 0;
    this.wake();
  }

  /** Hops to the nearest safe spot on unlink instead of flying back across the screen. */
  async goToNearestSafe(): Promise<void> {
    if (this.held()) return;
    if (this.opts.tether !== "stay") return this.goHome();
    const c = this.liveCenter();
    if (!c) return this.goHome();
    this.applySlotRect(this.refreshSlotRect(), this.opts.tether === "stay");
    const target = this.clampStayTarget(c.x, c.y);
    const s = this.s, tk = ++this.token, tx = target.x - this.slotX, ty = target.y - this.slotY;
    this.look = null; this.mode = "home";
    if (this.reduced) { s.px.snap(tx); s.py.snap(ty); s.oy.snap(0); this.face("neutral", "smile"); this.applyBasePose(); return; }
    s.px.tune(140, 20); s.py.tune(140, 20); s.px.t = tx; s.py.t = ty;
    s.oy.t = -14; this.face("neutral", "smile"); this.wake();
    if (!await this.w(180, tk)) return;
    s.oy.t = 0;
    if (await this.w(320, tk)) this.applyBasePose();
  }

  /** Where it reads: dx -1..1 across, dy -1..1 down. null gives the gaze back to the pointer. */
  gaze(dx: number | null, dy = 0.6): void { this.look = dx === null ? null : { dx, dy }; this.wake(); }

  /** A little hop back to its own spot. */
  async goHome(): Promise<void> {
    if (this.held()) return;
    const s = this.s, tk = ++this.token;
    this.look = null; this.mode = "home";
    s.px.tune(110, 17); s.py.tune(110, 17); s.px.t = 0; s.py.t = 0;
    s.oy.t = this.reduced ? 0 : -14; this.face("neutral", "smile"); this.wake();
    if (await this.w(200, tk)) s.oy.t = 0;
  }

  /** Glides smoothly back to the slot center without hopping (used during desktop exit burn). */
  glideHome(force = false): void {
    if (!force && this.held()) return;
    const s = this.s;
    this.token += 1; this.look = null; this.mode = "home";
    s.px.tune(110, 20); s.py.tune(110, 20); s.px.t = 0; s.py.t = 0;
    s.oy.t = 0; s.ox.t = 0; s.rot.t = 0;
    this.wake();
  }

  /** Instant zero-drift snap back to the slot center (used on viewport resize recentering). */
  snapHome(): void {
    const s = this.s;
    this.token += 1; this.look = null; this.mode = "home";
    s.px.snap(0); s.py.snap(0);
    s.ox.t = 0; s.oy.t = 0; s.rot.t = 0;
    this.wake();
  }

  protected override reset(): void {
    this.stage.classList.remove("s-hand", "f-snap");
    super.reset();
  }

  private point(selector: string, at: ScreenPoint): ScreenPoint | null {
    const svg = this.slot.querySelector(selector);
    if (!svg || !svg.isConnected) return null;
    const r = svg.getBoundingClientRect();
    if (r.width < 1) return null;
    return { x: r.left + ((at.x - VIEW_MIN) / VIEW_SIZE) * r.width, y: r.top + ((at.y - VIEW_MIN) / VIEW_SIZE) * r.height };
  }

  /** Viewport position of the open mouth; measures .m-bigo directly so letters hit dead-center. */
  mouthPoint(): ScreenPoint | null {
    const m = this.stage.querySelector(".m-bigo");
    if (m && m.isConnected) {
      const r = m.getBoundingClientRect();
      if (r.width > 0.5) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return this.point(".trait-face-svg", MOUTH);
  }
  thumbPoint(): ScreenPoint | null { return this.point(".trait-props-svg", THUMB); }

  /** Eyes squeezed, mouth wide open, stretched tall: it starts to inhale. */
  inhale(): boolean {
    if (this.held()) return false;
    this.begin("send");
    this.face("squeeze", "bigo");
    this.s.sy.t = 1.07; this.s.sx.t = 0.955;
    return true;
  }

  /** One letter swallowed: a tiny gulp. */
  sip(): void {
    if (this.mode !== "send") return;
    const now = performance.now();
    if (now - this.lastSip < SIP_GAP_MS) return;
    this.lastSip = now;
    this.s.sy.vel -= 0.9; this.s.sx.vel += 0.7;
    this.wake();
  }

  /** The last letter: a big gulp, a hop, two chews and a satisfied grin. */
  async gulp(): Promise<void> {
    if (this.mode !== "send") return;
    const tk = this.token, s = this.s;
    s.sy.t = 1; s.sx.t = 1; s.sy.vel -= 6; s.sx.vel += 5; s.oy.vel -= 30;
    this.face("happy", "grin"); this.flash("burst", 800); this.wake();
    if (!await this.w(170, tk)) return;
    this.face("happy", "o"); s.sy.vel -= 2.4; s.sx.vel += 2;
    if (!await this.w(160, tk)) return;
    this.face("happy", "grin"); s.sy.vel -= 1.8;
    if (await this.w(620, tk)) this.rest();
  }

  /** The inked hand rises beside its head, fingers pinched. */
  raiseHand(): boolean {
    if (this.held()) return false;
    this.begin("send");
    this.face("neutral", "hmm");
    this.stage.classList.add("s-hand");
    return true;
  }

  /** Snap: thumb up, a wink and a smirk. No wave. */
  snap(): void {
    if (this.mode !== "send") return;
    this.stage.classList.add("f-snap");
    this.face("neutral", "smirk"); this.flash("wink", 520);
    this.s.sy.vel -= 2.2; this.s.sx.vel += 1.6;
    this.wake();
  }

  /** The text is ash: the hand goes, a pleased little hop. */
  async burnt(): Promise<void> {
    this.stage.classList.remove("s-hand", "f-snap");
    if (this.mode !== "send") return;
    const tk = this.token;
    this.face("happy", "smile"); this.s.oy.vel -= 40; this.s.sy.vel -= 2; this.wake();
    if (await this.w(700, tk)) this.rest();
  }
}

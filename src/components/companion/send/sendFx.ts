import "@/styles/sendFx.css";
import { nearestTrait, type ScreenPoint, type TraitSendActor } from "../trait/traitSendActor";
import { fieldGlyphs, type Glyph, type TextField } from "./fieldGlyphs";
import { FxParticles } from "./sendFxParticles";
import { ASPIRE, BURN, aspireDelays, aspireEnd, bezier, burnDelays, burnStage, sendFxMode, stretch, suck, type BurnStage, type SendFxMode } from "./sendFxPlan";

interface Letter extends Glyph { el: HTMLSpanElement; i: number; delay: number; done: boolean; px: number; py: number; arc: number; ash: boolean; step: number }
interface Cue { at: number; run: () => void }
type Rgb = readonly [number, number, number];

const STREAK_EVERY_MS = 14;
const MAX_MOUTH_JUMP_PX = 160;
const MAX_MOUTH_STEP_PX = 14;
const FADE_OUT_MS = 110;
const SNAP_TICKS = [-2.2, -1.6, -1.0];
const FIRE_RGB: Rgb = [249, 115, 22];
const FALLBACK_INK_RGB: Rgb = [59, 42, 30];
const BURN_GLOW = "0 0 8px rgba(249, 115, 22, 0.52)";
const revealCleanups = new WeakMap<TextField, () => void>();
let current: SendFxRun | null = null;

/** Pre-parses computed ink / CSS-var colors once so frames never build color-mix strings. */
function parseRgb(raw: string): Rgb | null {
  const v = raw.trim();
  if (v.startsWith("#")) {
    const h = v.slice(1);
    if (h.length === 3) {
      const r = h.slice(0, 1), g = h.slice(1, 2), b = h.slice(2, 3);
      return [parseInt(r + r, 16), parseInt(g + g, 16), parseInt(b + b, 16)];
    }
    if (h.length === 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    return null;
  }
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(v);
  return m ? [Math.round(Number(m[1])), Math.round(Number(m[2])), Math.round(Number(m[3]))] : null;
}

const reducedMotion = (): boolean => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Lifts the sent text out of its field and plays it on an overlay: Trait aspirates it,
 * or snaps its fingers and it burns in place. Call synchronously before the field is cleared.
 */
export function playSendFx(field: TextField | null, mode: SendFxMode = sendFxMode()): void {
  if (!field || reducedMotion()) return;
  const text = field.value.trim();
  if (!text) return;
  const glyphs = fieldGlyphs(field);
  if (glyphs.length === 0) return;
  current?.stop();
  current = new SendFxRun(field, glyphs, mode, nearestTrait(field.getBoundingClientRect()), text);
}

export function stopSendFx(): void { current?.stop(); }

class SendFxRun {
  private readonly host = document.createElement("div");
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly fx = new FxParticles();
  private readonly ink: string;
  private readonly inkRgb: Rgb;
  private readonly charRgb: Rgb;
  private readonly letters: Letter[];
  private readonly cues: Cue[] = [];
  private readonly region: { right: number; cy: number; spread: number };
  private readonly aspiring: boolean;
  private readonly origin: DOMRect;
  private readonly vw: number;
  private readonly vh: number;
  private mouth: ScreenPoint | null;
  private snapped = false;
  private fadingAt: number | null = null;
  private t = 0; private last = performance.now(); private raf = 0; private end = 0; private suckEnd = 0; private acc = 0;

  constructor(private readonly field: TextField, glyphs: Glyph[], mode: SendFxMode, private trait: TraitSendActor | null, private readonly text: string) {
    const cs = getComputedStyle(field);
    this.ink = cs.color;
    this.host.className = "send-fx";
    this.host.setAttribute("aria-hidden", "true");
    const canvas = document.createElement("canvas");
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.vw = window.innerWidth; this.vh = window.innerHeight;
    canvas.width = Math.round(this.vw * dpr); canvas.height = Math.round(this.vh * dpr);
    this.ctx = canvas.getContext("2d");
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.host.append(canvas);
    document.body.append(this.host);
    this.inkRgb = parseRgb(this.ink) ?? FALLBACK_INK_RGB;
    this.charRgb = parseRgb(getComputedStyle(this.host).getPropertyValue("--send-fx-char")) ?? FALLBACK_INK_RGB;
    this.letters = glyphs.map((g, i) => this.letter(g, i, cs));
    field.dataset.sendFx = "";
    const box = field.getBoundingClientRect();
    this.origin = box;
    this.region = { right: Math.max(...glyphs.map((g) => g.x + g.w / 2)), cy: box.top + box.height / 2, spread: Math.max(18, box.height * 0.8) };
    this.mouth = trait?.mouthPoint() ?? null;
    this.aspiring = mode === "aspire" && this.mouth !== null && trait !== null && trait.inhale();
    if (this.aspiring) this.planAspire(); else this.planBurn();
    this.raf = window.requestAnimationFrame(this.frame);
  }

  private letter(g: Glyph, i: number, cs: CSSStyleDeclaration): Letter {
    const el = document.createElement("span");
    el.className = "send-fx-ch";
    el.textContent = g.ch;
    Object.assign(el.style, { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, color: this.ink });
    this.host.append(el);
    const L: Letter = { ...g, el, i, delay: 0, done: false, px: g.x, py: g.y, arc: 12 + Math.random() * 34, ash: false, step: -1 };
    this.place(L, g.x, g.y);
    return L;
  }

  private place(L: Letter, x: number, y: number, extra = ""): void {
    L.el.style.transform = `translate3d(${(x - L.w / 2).toFixed(1)}px,${(y - L.h / 2).toFixed(1)}px,0) ${extra}`;
  }

  private planAspire(): void {
    const delays = aspireDelays(this.letters.length);
    this.letters.forEach((L, i) => { L.delay = delays[i] ?? ASPIRE.lead; });
    const end = aspireEnd(this.letters.length);
    this.suckEnd = end - 120;
    this.end = end + 60;
    this.cues.push({ at: end + 30, run: () => { void this.trait?.gulp(); } });
  }

  private planBurn(): void {
    const handUp = this.trait?.raiseHand() ?? false;
    const start = handUp ? BURN.snapAt : BURN.noHandAt;
    if (handUp) this.cues.push({ at: BURN.snapAt, run: () => this.snap() });
    const delays = burnDelays(this.letters, start + 40);
    this.letters.forEach((L, i) => { L.delay = delays[i] ?? start; });
    this.end = Math.max(...delays) + BURN.life;
    this.cues.push({ at: this.end + 80, run: () => { void this.trait?.burnt(); } });
  }

  /** Sending often swaps the screen: the Trait that is still mounted takes over the effect. */
  private actor(): TraitSendActor | null {
    if (this.trait?.mouthPoint()) return this.trait;
    const next = nearestTrait(this.origin);
    if (!next) return null;
    this.trait = next;
    if (this.aspiring) next.inhale(); else if (!this.snapped) next.raiseHand();
    return next;
  }

  private snap(): void {
    this.snapped = true;
    this.actor()?.snap();
    const tip = this.trait?.thumbPoint();
    if (!tip) return;
    for (const a of SNAP_TICKS) this.fx.tick(tip.x + Math.cos(a) * 5, tip.y + Math.sin(a) * 5, a, 6, this.ink);
    this.fx.ember(tip.x + 3, tip.y, 1.2);
  }

  private beginFadeOut(): void {
    if (this.fadingAt !== null) return;
    this.fadingAt = this.t;
    this.suckEnd = Math.min(this.suckEnd, this.t);
    this.end = Math.min(this.end, this.t + FADE_OUT_MS);
  }

  private tickAspire(dt: number): void {
    const drawingLock = typeof document !== "undefined" && document.documentElement.dataset.formaNotebookDrawing === "true";
    if (drawingLock) {
      this.beginFadeOut();
    } else {
      const live = this.actor()?.mouthPoint();
      if (live && this.mouth) {
        const dx = live.x - this.mouth.x, dy = live.y - this.mouth.y, dist = Math.hypot(dx, dy);
        if (dist > MAX_MOUTH_JUMP_PX) {
          this.beginFadeOut();
        } else if (dist > 0.25) {
          const k = 1 - Math.exp(-dt * 0.018);
          const step = Math.min(dist * k, MAX_MOUTH_STEP_PX * Math.max(0.5, dt / 16.7));
          this.mouth = { x: this.mouth.x + (dx / dist) * step, y: this.mouth.y + (dy / dist) * step };
        }
      } else if (live) {
        this.mouth = live;
      }
    }
    const M = this.mouth;
    if (!M) return;
    for (const L of this.letters) {
      if (L.done) continue;
      const local = this.t - L.delay;
      if (local < 0) { // a shiver just before being torn off
        const pre = Math.max(0, 1 + local / 160);
        this.place(L, L.x - pre * pre * 2.2 + Math.sin(this.t / 22 + L.i) * pre * 1.1, L.y + Math.cos(this.t / 26 + L.i) * pre * 0.8);
        continue;
      }
      const p = Math.min(1, local / ASPIRE.fly), e = suck(p);
      const cy = M.y < L.y - 12 ? M.y + (L.y - M.y) * 0.45 : (L.y + M.y) / 2 + L.arc * 0.22;
      const { x, y } = bezier(L, { x: (L.x + M.x) / 2 + (L.arc - 29) * 0.5, y: cy }, M, e);
      const st = Math.min(2.4, stretch(Math.hypot(x - L.px, y - L.py) / Math.max(0.5, dt / 16.7)));
      const ang = (Math.atan2(y - L.py, x - L.px) * 180) / Math.PI;
      L.px = x; L.py = y;
      // Stretched along the motion without turning the glyph upside down.
      this.place(L, x, y, `rotate(${ang.toFixed(1)}deg) scale(${st.toFixed(3)},${(1 / Math.sqrt(st)).toFixed(3)}) rotate(${(-ang).toFixed(1)}deg) scale(${(1 - 0.78 * e).toFixed(3)})`);
      L.el.style.opacity = p < 0.86 ? "1" : ((1 - p) / 0.14).toFixed(3);
      if (p >= 1) { L.done = true; L.el.style.display = "none"; this.trait?.sip(); }
    }
    this.fx.retarget(M.x, M.y);
    if (this.t >= this.suckEnd) return;
    if (this.fadingAt !== null || Math.hypot(this.origin.left + this.origin.width / 2 - M.x, this.region.cy - M.y) <= 28) return;
    this.acc += dt;
    const minX = this.origin.left + 8;
    const maxX = Math.max(this.origin.left + 12, this.region.right);
    for (; this.acc > STREAK_EVERY_MS; this.acc -= STREAK_EVERY_MS) {
      const from = minX + Math.random() * (maxX - minX);
      this.fx.streak(from, this.region.cy + (Math.random() * 2 - 1) * this.region.spread, M.x, M.y, this.ink);
    }
  }

  private burnColor(stage: BurnStage): string {
    const from = stage.color === "heat" ? this.inkRgb : FIRE_RGB;
    const to = stage.color === "heat" ? FIRE_RGB : this.charRgb;
    const t = stage.color === "ash" ? 1 : stage.amount;
    return `rgb(${Math.round(from[0] + (to[0] - from[0]) * t)},${Math.round(from[1] + (to[1] - from[1]) * t)},${Math.round(from[2] + (to[2] - from[2]) * t)})`;
  }

  private tickBurn(): void {
    for (const L of this.letters) {
      if (L.done) continue;
      const p = Math.min(1, (this.t - L.delay) / BURN.life);
      if (p <= 0) continue;
      const stage = burnStage(p), flick = 0.82 + 0.18 * Math.sin(this.t / 28 + L.i * 1.7);
      const step = Math.round(p * 12);
      if (step !== L.step) {
        L.step = step;
        L.el.style.color = this.burnColor(stage);
        L.el.style.textShadow = stage.color === "ash" ? "none" : BURN_GLOW;
      }
      L.el.style.opacity = (stage.opacity * (stage.color === "ash" ? 1 : flick)).toFixed(3);
      this.place(L, L.x, L.y - p * 3, `scale(${(1 - 0.12 * p).toFixed(3)})`);
      if (p > 0.12 && p < 0.55 && Math.random() < 0.12) this.fx.ember(L.x, L.y - 4, 0.8);
      if (p > 0.62 && !L.ash) { L.ash = true; for (let k = 0; k < 3; k++) this.fx.ash(L.x + (Math.random() - 0.5) * L.w, L.y + (Math.random() - 0.5) * 8, this.ink); }
      if (p >= 1) { L.done = true; L.el.style.display = "none"; }
    }
  }

  private frame = (now: number): void => {
    const dt = Math.min(50, now - this.last);
    this.last = now;
    this.t += dt;
    if (this.aspiring) this.tickAspire(dt); else { if (!this.snapped) this.actor(); this.tickBurn(); }
    while (this.cues.length && this.t >= (this.cues[0] as Cue).at) this.cues.shift()?.run();
    this.fx.step(dt);
    if (this.ctx) { this.ctx.clearRect(0, 0, this.vw, this.vh); this.fx.draw(this.ctx); }
    if (this.fadingAt !== null) {
      const fade = Math.max(0, 1 - (this.t - this.fadingAt) / FADE_OUT_MS);
      this.host.style.opacity = fade.toFixed(3);
      if (fade <= 0.01) { this.stop(); return; }
    }
    const busy = this.t < this.end || this.cues.length > 0 || this.fx.count > 0 || this.letters.some((L) => !L.done);
    if (busy) this.raf = window.requestAnimationFrame(this.frame); else this.stop();
  };

  /** Removes the overlay; the field shows its text again only once it changes or is focused. */
  stop(): void {
    window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const cue of this.cues.splice(0)) if (cue.at > this.end) cue.run();
    this.host.remove();
    if (current === this) current = null;
    const f = this.field;
    revealCleanups.get(f)?.();
    revealCleanups.delete(f);
    if (!f.isConnected || f.value.trim() !== this.text) { delete f.dataset.sendFx; return; }
    const reveal = (): void => { delete f.dataset.sendFx; f.removeEventListener("input", reveal); f.removeEventListener("focus", reveal); revealCleanups.delete(f); };
    revealCleanups.set(f, () => { f.removeEventListener("input", reveal); f.removeEventListener("focus", reveal); });
    f.addEventListener("input", reveal);
    f.addEventListener("focus", reveal);
  }
}

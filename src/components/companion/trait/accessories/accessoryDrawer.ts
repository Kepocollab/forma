/**
 * Live 120 Hz self-drawing animator for Trait d’atelier accessories.
 * Drives sequential `stroke-dashoffset` paths while the amber nib tracks `getPointAtLength()`.
 */
import { SlotRect } from "../slotRect";
import { traitActorOf } from "../traitSendActor";
import { ACCESSORY_BY_ID, buildAccessoryMarkup } from "./catalog";
import { resolveOutfitDef } from "./traitOutfitStore";
import type { AccessoryAction, AccessoryCategory, AccessoryDef, AccessoryOutfit } from "./types";

export interface AccessoryHostCallbacks {
  onPulse?: () => void;
  onWink?: () => void;
}

export class TraitAccessoryDrawer {
  private readonly slot: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly nib: SVGGElement | null;
  private readonly reduced: boolean;
  private readonly callbacks: AccessoryHostCallbacks;
  private needle: SVGGElement | null = null;
  private slotRect: SlotRect | null = null;
  private compassRaf = 0;
  private strokeRaf = 0;
  private strokeResolve: (() => void) | null = null;
  private compassX = 0;
  private compassY = 0;
  private token = 0;
  private dead = false;
  private readonly timers = new Map<number, () => void>();

  constructor(slot: HTMLElement, callbacks: AccessoryHostCallbacks = {}) {
    this.slot = slot;
    this.stage = slot.querySelector<HTMLElement>(".trait-stage") ?? slot;
    this.nib = slot.querySelector<SVGGElement>(".draw-nib");
    this.reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    this.callbacks = callbacks;
  }

  destroy(): void {
    this.dead = true;
    this.token += 1;
    this.cancelCompassFrame();
    this.cancelStrokeFrame();
    for (const [id, done] of this.timers) { window.clearTimeout(id); done(); }
    this.timers.clear();
    this.needle = null;
    this.slotRect?.destroy();
    this.slotRect = null;
    this.setNibActive(false);
  }

  /** Instant mount of an already-worn outfit (no creation replay on remount). */
  hydrate(outfit: AccessoryOutfit): void {
    this.token += 1;
    this.cancelStrokeFrame();
    this.setNibActive(false);
    for (const cat of ["eyes", "head", "hand"] as const) {
      const slot = this.slotFor(cat);
      if (!slot) continue;
      const def = resolveOutfitDef(outfit, cat);
      if (!def) {
        slot.innerHTML = "";
        if (cat === "eyes") delete this.stage.dataset.eyeAcc;
        continue;
      }
      slot.innerHTML = buildAccessoryMarkup(def, false);
      if (cat === "eyes") this.stage.dataset.eyeAcc = def.id;
    }
    this.refreshNeedle();
  }

  /** Executes an equip / swap / custom / remove command with live self-drawing choreography. */
  async runAction(action: AccessoryAction): Promise<void> {
    if (action.kind === "custom_style") return;
    const tk = ++this.token;
    if (action.kind === "remove") {
      await Promise.all(action.categories.map((cat) => this.eraseCategory(cat, tk)));
      return;
    }
    const defs: AccessoryDef[] = [];
    if (action.kind === "custom") {
      defs.push(...action.defs);
    } else {
      const ids = action.kind === "swap" ? [action.item] : action.items;
      for (const id of ids) {
        const found = ACCESSORY_BY_ID.get(id);
        if (found) defs.push(found);
      }
    }
    const clearOthers = (action.kind === "equip" || action.kind === "custom") && action.clearOthers === true;
    if (clearOthers) {
      const nextCats = new Set(defs.map((d) => d.cat));
      const toErase = (["eyes", "head", "hand"] as const).filter((c) => !nextCats.has(c));
      if (toErase.length > 0) await Promise.all(toErase.map((c) => this.eraseCategory(c, tk)));
    }
    for (const def of defs) {
      if (this.dead || tk !== this.token) return;
      await this.drawDef(def, tk);
      if (!this.reduced && defs.length > 1) await this.wait(90);
    }
  }

  /** Coalesces compass needle rotation into rAF using cached needle ref & live center (zero reflow). */
  pointCompass(clientX: number, clientY: number): void {
    if (this.dead || !this.needle || !this.needle.isConnected) return;
    this.compassX = clientX;
    this.compassY = clientY;
    if (this.compassRaf !== 0) return;
    this.compassRaf = window.requestAnimationFrame(this.flushCompass);
  }

  private readonly flushCompass = (): void => {
    this.compassRaf = 0;
    if (this.dead || !this.needle || !this.needle.isConnected) return;
    const center = this.readCompassCenter();
    if (!center) return;
    const ang = Math.atan2(this.compassY - center.y, this.compassX - center.x) * (180 / Math.PI) + 90;
    this.needle.style.transform = `rotate(${ang.toFixed(1)}deg)`;
  };

  private readCompassCenter(): { x: number; y: number } | null {
    const live = traitActorOf(this.slot)?.liveCenter();
    if (live) return live;
    if (!this.slotRect) this.slotRect = new SlotRect(this.slot);
    const rect = this.slotRect.get();
    if (rect.width < 1) return null;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  private refreshNeedle(): void {
    this.needle = this.stage.querySelector<SVGGElement>(".compass-needle");
    if (!this.needle) this.cancelCompassFrame();
  }

  private cancelCompassFrame(): void {
    if (this.compassRaf !== 0) {
      window.cancelAnimationFrame(this.compassRaf);
      this.compassRaf = 0;
    }
  }

  private cancelStrokeFrame(): void {
    if (this.strokeRaf !== 0) {
      window.cancelAnimationFrame(this.strokeRaf);
      this.strokeRaf = 0;
    }
    if (this.strokeResolve) {
      const done = this.strokeResolve;
      this.strokeResolve = null;
      done();
    }
  }

  private slotFor(cat: AccessoryCategory): SVGGElement | null {
    return this.stage.querySelector<SVGGElement>(`.trait-slot-${cat}`);
  }

  private setNibActive(on: boolean): void {
    if (this.nib) this.nib.dataset.active = on ? "true" : "false";
  }

  private async eraseCategory(cat: AccessoryCategory, tk: number): Promise<void> {
    const slot = this.slotFor(cat);
    if (!slot) return;
    if (cat === "eyes") delete this.stage.dataset.eyeAcc;
    if (!slot.firstChild) return;
    if (this.reduced) { slot.innerHTML = ""; if (cat === "hand") this.refreshNeedle(); return; }
    slot.querySelectorAll<SVGElement>(".acc-fill, .acc-extras").forEach((el) => { el.style.opacity = "0"; });
    slot.querySelectorAll<SVGPathElement>("path[data-stroke-idx]").forEach((p) => {
      p.style.transition = "stroke-dashoffset 160ms cubic-bezier(0.45, 0, 0.15, 1)";
      p.style.strokeDashoffset = "1";
    });
    await this.wait(170);
    if (!this.dead && tk === this.token) {
      slot.innerHTML = "";
      if (cat === "hand") this.refreshNeedle();
    }
  }

  private async drawDef(def: AccessoryDef, tk: number): Promise<void> {
    const slot = this.slotFor(def.cat);
    if (!slot) return;

    if (slot.firstChild) {
      await this.eraseCategory(def.cat, tk);
      if (this.dead || tk !== this.token) return;
    }
    if (def.cat === "eyes") this.stage.dataset.eyeAcc = def.id;

    if (this.reduced) {
      slot.innerHTML = buildAccessoryMarkup(def, false);
      if (def.cat === "hand") this.refreshNeedle();
      this.applySettleFace(def);
      return;
    }

    // Phase 1: anticipation
    this.stage.dataset.eyes = "neutral";
    this.stage.dataset.mouth = "tongue";
    this.stage.dataset.brows = "focus";
    await this.wait(110);
    if (this.dead || tk !== this.token) return;

    // Phase 2: live self-sketching with amber nib
    slot.innerHTML = buildAccessoryMarkup(def, true);
    if (def.cat === "hand") this.refreshNeedle();
    const paths = Array.from(slot.querySelectorAll<SVGPathElement>("path[data-stroke-idx]"));
    const fills = Array.from(slot.querySelectorAll<SVGElement>(".acc-fill"));
    const extras = slot.querySelector<SVGGElement>(".acc-extras");
    this.setNibActive(true);

    for (const p of paths) {
      if (this.dead || tk !== this.token) { this.setNibActive(false); return; }
      this.callbacks.onPulse?.();
      await this.animateStroke(p, tk);
    }
    if (this.dead || tk !== this.token) { this.setNibActive(false); return; }

    // Phase 3: settle & equip spring
    this.setNibActive(false);
    for (const f of fills) f.style.cssText = f.dataset.targetStyle ?? "";
    if (extras) extras.style.opacity = "1";

    const grp = slot.firstElementChild;
    const cls = def.cat === "head" ? "acc-head-settle" : def.cat === "eyes" ? "acc-eyes-settle" : "acc-hand-settle";
    if (grp) {
      grp.classList.add(cls);
      const id = window.setTimeout(() => { this.timers.delete(id); grp.classList.remove(cls); }, 420);
      this.timers.set(id, () => { grp.classList.remove(cls); });
    }
    this.applySettleFace(def);
    if (def.settleFace.wink) this.callbacks.onWink?.();
  }

  private wait(ms: number): Promise<void> {
    if (this.dead) return Promise.resolve();
    return new Promise((resolve) => {
      const id = window.setTimeout(() => { this.timers.delete(id); resolve(); }, ms);
      this.timers.set(id, resolve);
    });
  }

  private applySettleFace(def: AccessoryDef): void {
    this.stage.dataset.eyes = def.settleFace.eyes;
    this.stage.dataset.mouth = def.settleFace.mouth;
    this.stage.dataset.brows = def.settleFace.brows;
  }

  private animateStroke(p: SVGPathElement, tk: number): Promise<void> {
    this.cancelStrokeFrame();
    const canMeasure = typeof p.getTotalLength === "function" && typeof p.getPointAtLength === "function";
    const len = canMeasure ? Math.max(1, p.getTotalLength()) : 40;
    const dur = Math.max(105, Math.min(230, len * 1.95));
    const samples = 28;
    let pts: Float32Array | null = null;
    if (canMeasure && this.nib) {
      pts = new Float32Array((samples + 1) * 2);
      for (let i = 0; i <= samples; i += 1) {
        const pt = p.getPointAtLength((i / samples) * len);
        pts[i * 2] = pt.x;
        pts[i * 2 + 1] = pt.y;
      }
    }
    return new Promise((resolve) => {
      const finish = (): void => { this.strokeRaf = 0; this.strokeResolve = null; resolve(); };
      this.strokeResolve = resolve;
      const start = performance.now();
      const step = (now: number): void => {
        this.strokeRaf = 0;
        if (this.dead || tk !== this.token) { finish(); return; }
        const raw = Math.min(1, Math.max(0, now - start) / dur);
        const eased = 1 - Math.pow(1 - raw, 2.2);
        p.style.strokeDashoffset = (1 - eased).toFixed(4);
        if (pts && this.nib) {
          const scaled = eased * samples;
          const idx = Math.min(samples - 1, Math.floor(scaled));
          const frac = scaled - idx;
          const x = pts[idx * 2]! + (pts[(idx + 1) * 2]! - pts[idx * 2]!) * frac;
          const y = pts[idx * 2 + 1]! + (pts[(idx + 1) * 2 + 1]! - pts[idx * 2 + 1]!) * frac;
          this.nib.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
        }
        if (raw < 1) this.strokeRaf = window.requestAnimationFrame(step);
        else finish();
      };
      this.strokeRaf = window.requestAnimationFrame(step);
    });
  }
}

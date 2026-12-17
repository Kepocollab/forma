/**
 * Live 120 Hz self-drawing animator for Trait d’atelier accessories.
 * Drives sequential `stroke-dashoffset` paths while the amber nib tracks `getPointAtLength()`.
 */
import { ACCESSORY_BY_ID, buildAccessoryMarkup } from "./catalog";
import { resolveOutfitDef } from "./traitOutfitStore";
import type { AccessoryAction, AccessoryCategory, AccessoryDef, AccessoryOutfit } from "./types";

const wait = (ms: number): Promise<void> => new Promise((r) => { window.setTimeout(r, ms); });

export interface AccessoryHostCallbacks {
  onPulse?: () => void;
  onWink?: () => void;
}

export class TraitAccessoryDrawer {
  private readonly stage: HTMLElement;
  private readonly nib: SVGGElement | null;
  private readonly reduced: boolean;
  private readonly callbacks: AccessoryHostCallbacks;
  private token = 0;
  private dead = false;

  constructor(slot: HTMLElement, callbacks: AccessoryHostCallbacks = {}) {
    this.stage = slot.querySelector<HTMLElement>(".trait-stage") ?? slot;
    this.nib = slot.querySelector<SVGGElement>(".draw-nib");
    this.reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    this.callbacks = callbacks;
  }

  destroy(): void {
    this.dead = true;
    this.token += 1;
    this.setNibActive(false);
  }

  /** Instant mount of an already-worn outfit (no creation replay on remount). */
  hydrate(outfit: AccessoryOutfit): void {
    this.token += 1;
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
      if (!this.reduced && defs.length > 1) await wait(90);
    }
  }

  /** Updates the compass needle angle when the pointer moves. */
  pointCompass(clientX: number, clientY: number): void {
    const needle = this.stage.querySelector<SVGGElement>(".compass-needle");
    if (!needle) return;
    const rect = this.stage.closest<HTMLElement>(".trait-slot")?.getBoundingClientRect();
    if (!rect || rect.width < 1) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const ang = Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI) + 90;
    needle.style.transform = `rotate(${ang.toFixed(1)}deg)`;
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
    if (this.reduced) { slot.innerHTML = ""; return; }
    slot.querySelectorAll<SVGElement>(".acc-fill, .acc-extras").forEach((el) => { el.style.opacity = "0"; });
    slot.querySelectorAll<SVGPathElement>("path[data-stroke-idx]").forEach((p) => {
      p.style.transition = "stroke-dashoffset 160ms cubic-bezier(0.45, 0, 0.15, 1)";
      p.style.strokeDashoffset = "1";
    });
    await wait(170);
    if (!this.dead && tk === this.token) slot.innerHTML = "";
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
      this.applySettleFace(def);
      return;
    }

    // Phase 1: anticipation
    this.stage.dataset.eyes = "neutral";
    this.stage.dataset.mouth = "tongue";
    this.stage.dataset.brows = "focus";
    await wait(110);
    if (this.dead || tk !== this.token) return;

    // Phase 2: live self-sketching with amber nib
    slot.innerHTML = buildAccessoryMarkup(def, true);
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
      window.setTimeout(() => grp.classList.remove(cls), 420);
    }
    this.applySettleFace(def);
    if (def.settleFace.wink) this.callbacks.onWink?.();
  }

  private applySettleFace(def: AccessoryDef): void {
    this.stage.dataset.eyes = def.settleFace.eyes;
    this.stage.dataset.mouth = def.settleFace.mouth;
    this.stage.dataset.brows = def.settleFace.brows;
  }

  private animateStroke(p: SVGPathElement, tk: number): Promise<void> {
    const canMeasure = typeof p.getTotalLength === "function" && typeof p.getPointAtLength === "function";
    const len = canMeasure ? Math.max(1, p.getTotalLength()) : 40;
    const dur = Math.max(105, Math.min(230, len * 1.95));
    return new Promise((resolve) => {
      const start = performance.now();
      const step = (now: number): void => {
        if (this.dead || tk !== this.token) { resolve(); return; }
        const raw = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - raw, 2.2);
        p.style.strokeDashoffset = (1 - eased).toFixed(4);
        if (canMeasure && this.nib) {
          const pt = p.getPointAtLength(eased * len);
          this.nib.setAttribute("transform", `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
        }
        if (raw < 1) window.requestAnimationFrame(step);
        else resolve();
      };
      window.requestAnimationFrame(step);
    });
  }
}

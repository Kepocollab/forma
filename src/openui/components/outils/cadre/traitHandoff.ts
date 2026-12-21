/** Seamless handoff helpers and singleton draw actor between DesktopCompanion and drawing passes. */
import { createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { TraitFigure } from "@/components/companion/trait/TraitFigure";
import { buildAccessoryMarkup } from "@/components/companion/trait/accessories/catalog";
import { getTraitOutfit, resolveOutfitDef, subscribeTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { readZoomStep, ZOOM_STEPS } from "@/components/companion/trait/avatarZoom";
import { computeTraitSafeMargins, detectWebTaskbarBottom, type TraitSafeMargins } from "@/components/companion/trait/traitBounds";
import { anim, clamp, EASE } from "./outilKit";

export interface CompanionFace {
  readonly eyes: string;
  readonly mouth: string;
  readonly brows: string;
}

export interface CompanionSpot {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly size: number;
  readonly rot: number;
  readonly face: CompanionFace;
}

export interface CompanionBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly zoom: number;
  readonly spot: CompanionSpot;
}

export interface ActorSafeMargins {
  readonly top: number; readonly side: number; readonly bottom: number;
  readonly left?: number; readonly right?: number;
}

export interface CardBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function parseTransform2D(raw: string): { tx: number; ty: number; scale: number; rot: number } {
  if (!raw || raw === "none") return { tx: 0, ty: 0, scale: 0, rot: 0 };
  const m3 = /^matrix3d\(([^)]+)\)$/.exec(raw);
  if (m3?.[1]) {
    const v = m3[1].split(",").map((s) => Number.parseFloat(s.trim()));
    if (v.length >= 16 && v.every(Number.isFinite)) {
      const a = v[0]!, b = v[1]!, c = v[4]!, d = v[5]!;
      return { tx: v[12]!, ty: v[13]!, scale: (Math.hypot(a, b) + Math.hypot(c, d)) / 2, rot: (Math.atan2(b, a) * 180) / Math.PI };
    }
  }
  const m2 = /^matrix\(([^)]+)\)$/.exec(raw);
  if (m2?.[1]) {
    const v = m2[1].split(",").map((s) => Number.parseFloat(s.trim()));
    if (v.length >= 6 && v.every(Number.isFinite)) {
      const a = v[0]!, b = v[1]!, c = v[2]!, d = v[3]!;
      return { tx: v[4]!, ty: v[5]!, scale: (Math.hypot(a, b) + Math.hypot(c, d)) / 2, rot: (Math.atan2(b, a) * 180) / Math.PI };
    }
  }
  return { tx: 0, ty: 0, scale: 0, rot: 0 };
}

/** Finds the currently active Trait companion slot (desktop overlay first, else Home canvas). */
export function findLiveCompanionSlot(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  for (const sel of ['[data-testid="desktop-companion-orb"]', '[data-testid="forma-companion-orb"]']) {
    const el = document.querySelector<HTMLElement>(sel);
    const r = el?.getBoundingClientRect();
    if (el && r && r.width >= 1 && r.height >= 1) return el;
  }
  return null;
}

/** Measures the live companion orb exact screen center, base size, live zoom, rotation & face. */
export function readCompanionSpot(): CompanionSpot | null {
  const slot = findLiveCompanionSlot();
  const slotRect = slot?.getBoundingClientRect();
  if (!slot || !slotRect || slotRect.width < 1 || slotRect.height < 1) return null;
  const body = slot.querySelector<HTMLElement>(".trait-body");
  const bodyRect = body?.getBoundingClientRect();
  const hasBody = Boolean(bodyRect && (bodyRect.left !== 0 || bodyRect.top !== 0 || (slotRect.left === 0 && slotRect.top === 0)));
  const baseX = hasBody && bodyRect ? bodyRect.left + bodyRect.width / 2 : slotRect.left + slotRect.width / 2;
  const baseY = hasBody && bodyRect ? bodyRect.top + bodyRect.height / 2 : slotRect.top + slotRect.height / 2;
  const rootLayer = slot.querySelector<HTMLElement>(".trait-root-layer");
  const tf = rootLayer && typeof getComputedStyle === "function" ? parseTransform2D(getComputedStyle(rootLayer).transform) : { tx: 0, ty: 0, scale: 0, rot: 0 };
  const zoom = tf.scale > 0.2 ? tf.scale : (ZOOM_STEPS[readZoomStep()] ?? 1);
  const stage = slot.querySelector<HTMLElement>(".trait-stage");
  const face: CompanionFace = {
    eyes: stage?.dataset.eyes || "neutral",
    mouth: stage?.dataset.mouth || "smile",
    brows: stage?.dataset.brows || "none",
  };
  return { x: baseX + tf.tx, y: baseY + tf.ty, zoom, size: slotRect.width, rot: tf.rot, face };
}

/** Live viewport box of the companion orb body, accounting for zoom, slot size & rootLayer offset. */
export function readCompanionBox(): CompanionBox | null {
  const spot = readCompanionSpot();
  if (!spot) return null;
  const d = spot.size * spot.zoom;
  return { x: spot.x - d / 2, y: spot.y - d / 2, w: d, h: d, zoom: spot.zoom, spot };
}

/** Viewport margins that keep Trait and any active headwear (e.g. Chef toque) or hand tool (whisk/wand) unclipped. */
export function computeActorSafeMargins(radius: number): TraitSafeMargins {
  return computeTraitSafeMargins(radius);
}

/** Ensures Trait's landing spot is cleanly OUTSIDE the finished card (or exact perch when linked = 0px jump). */
export function computeOutsideCardSpot(
  card: CardBox,
  home: CompanionSpot,
  vp: { readonly width: number; readonly height: number },
  linked = false,
): { readonly x: number; readonly y: number; readonly moved: boolean } {
  if (linked) return { x: home.x, y: home.y, moved: false };
  const radius = (home.size * home.zoom) / 2;
  const m = computeActorSafeMargins(radius);
  const bottomClear = Math.max(m.bottom + detectWebTaskbarBottom(), vp.width <= 639 ? 82 : 0);
  const maxX = Math.max(m.left, vp.width - m.right);
  const maxY = Math.max(m.top, vp.height - bottomClear);
  const safeX = clamp(home.x, m.left, maxX);
  const safeY = clamp(home.y, m.top, maxY);
  const pad = Math.ceil(radius) + 24;
  const overlaps = safeX >= card.left - pad && safeX <= card.right + pad && safeY >= card.top - pad && safeY <= card.bottom + pad;
  if (!overlaps) return { x: safeX, y: safeY, moved: Math.hypot(safeX - home.x, safeY - home.y) > 1 };
  const rightX = card.right + pad + 10;
  const leftX = card.left - pad - 10;
  const canRight = rightX <= maxX;
  const canLeft = leftX >= m.left;
  if (canRight && canLeft) {
    const x = Math.abs(home.x - leftX) <= Math.abs(home.x - rightX) ? leftX : rightX;
    return { x, y: safeY, moved: true };
  }
  if (canRight) return { x: rightX, y: safeY, moved: true };
  if (canLeft) return { x: leftX, y: safeY, moved: true };
  const vertClear = Math.ceil(radius) + 12;
  if (vp.width <= 639 && card.bottom + vertClear <= maxY) return { x: maxX, y: maxY, moved: true };
  if (card.top - vertClear >= m.top) return { x: clamp(card.right - radius, m.left, maxX), y: card.top - vertClear, moved: true };
  if (card.bottom + vertClear <= maxY) return { x: clamp(card.right - radius, m.left, maxX), y: card.bottom + vertClear, moved: true };
  return { x: maxX, y: maxY, moved: true };
}

/** Matches a temporary drawing actor's exact visual diameter to DesktopCompanion (0px size jump). */
export function applyDrawSize(el: HTMLElement | null, spot: CompanionSpot | null): void {
  if (!el || !spot) return;
  el.style.setProperty("--draw-zoom", String(spot.zoom));
  el.style.setProperty("--draw-size", `${(spot.size * spot.zoom).toFixed(2)}px`);
}

/** Hydrates the currently worn Trait outfit onto a drawing actor's `.trait-stage` synchronously (0 flicker). */
export function hydrateActorOutfit(root: HTMLElement | null): void {
  const stage = root?.querySelector<HTMLElement>(".trait-stage");
  if (!stage) return;
  const outfit = getTraitOutfit();
  for (const cat of ["eyes", "head", "hand"] as const) {
    const slot = stage.querySelector<SVGGElement>(`.trait-slot-${cat}`);
    if (!slot) continue;
    const def = resolveOutfitDef(outfit, cat);
    if (!def) {
      slot.innerHTML = "";
      if (cat === "eyes") delete stage.dataset.eyeAcc;
      continue;
    }
    slot.innerHTML = buildAccessoryMarkup(def, false);
    if (cat === "eyes") stage.dataset.eyeAcc = def.id;
  }
}

const activeDrawOwners = new Set<string>();
const outfitBound = new WeakSet<HTMLElement>();

/** Ref-counted drawing lock so concurrent notebook/tool draws never reveal a duplicate Trait early. */
export function setDrawingActorLock(owner: string, on: boolean): void {
  if (on) activeDrawOwners.add(owner);
  else activeDrawOwners.delete(owner);
  if (typeof document === "undefined") return;
  if (activeDrawOwners.size > 0) document.documentElement.dataset.formaNotebookDrawing = "true";
  else delete document.documentElement.dataset.formaNotebookDrawing;
  if (owner === "outil") {
    if (on) document.documentElement.dataset.formaOutilDrawing = "true";
    else delete document.documentElement.dataset.formaOutilDrawing;
  }
}

export function isNotebookDrawingActive(): boolean {
  return activeDrawOwners.has("notebook");
}

function DrawActorFigure({ uid, wrap }: { uid: string; wrap: HTMLElement }) {
  useLayoutEffect(() => { hydrateActorOutfit(wrap); }, [wrap]);
  return createElement(TraitFigure, { uid });
}

export function createDrawActor() {
  const wrap = document.querySelector<HTMLDivElement>('[data-testid="forma-trait-draw-actor"]') ?? document.createElement("div");
  wrap.className = "trait-draw-actor"; wrap.dataset.testid = "forma-trait-draw-actor"; wrap.setAttribute("aria-hidden", "true"); wrap.style.pointerEvents = "none";
  if (!wrap.querySelector(".trait-body")) {
    wrap.replaceChildren();
    const slot = document.createElement("span"); slot.className = "trait-slot fm-companion-trait"; slot.dataset.ready = "true";
    const body = document.createElement("span"); body.className = "trait-body";
    slot.append(body); wrap.append(slot);
    try { createRoot(body).render(createElement(DrawActorFigure, { uid: "outil-draw", wrap })); } catch { /* headless fallback */ }
  }
  if (!outfitBound.has(wrap)) {
    outfitBound.add(wrap);
    subscribeTraitOutfit(() => { if (wrap.isConnected) hydrateActorOutfit(wrap); });
  }
  if (!wrap.isConnected) document.body.append(wrap);

  let x = -200, y = -200, tx = -200, ty = -200, vx = 0, vy = 0, tilt = 0, restRot = 0, gx = 0, gy = 0.2, work = false, penSnap = false, clock = 0, cueTimer = 0, radius = 30;
  let stageEl: HTMLElement | null = null, rootEl: HTMLElement | SVGElement | null = null, faceEl: HTMLElement | SVGElement | null = null, eyesEl: HTMLElement | SVGElement | null = null, nibEl: HTMLElement | SVGElement | null = null;
  const stage = (): HTMLElement | null => {
    if (stageEl && stageEl.isConnected && (typeof wrap.contains !== "function" || wrap.contains(stageEl))) return stageEl;
    stageEl = wrap.querySelector<HTMLElement>(".trait-stage");
    rootEl = stageEl?.querySelector<HTMLElement | SVGElement>(".trait-root-layer") ?? null;
    faceEl = stageEl?.querySelector<HTMLElement | SVGElement>(".trait-face-layer") ?? null;
    eyesEl = stageEl?.querySelector<HTMLElement | SVGElement>(".trait-eyes-layer") ?? null;
    nibEl = stageEl?.querySelector<HTMLElement | SVGElement>(".trait-nib") ?? null;
    return stageEl;
  };
  const setFace = (eyes: string, mouth: string, brows: string) => { const s = stage(); if (s) { s.dataset.eyes = eyes; s.dataset.mouth = mouth; s.dataset.brows = brows; } };
  const write = () => {
    wrap.style.transform = `translate3d(${(x - 36).toFixed(1)}px,${(y - 36).toFixed(1)}px,0)`;
    if (!stage()) return;
    const pxUnit = (radius * 2 * 2.79) / 240;
    if (rootEl) rootEl.style.transform = `rotate(${tilt.toFixed(2)}deg)`;
    if (faceEl) faceEl.style.transform = `translate3d(${(gx * 2.6 * pxUnit).toFixed(2)}px,${(gy * 2 * pxUnit).toFixed(2)}px,0)`;
    if (eyesEl) eyesEl.style.transform = `translate3d(${(gx * 4.2 * pxUnit).toFixed(2)}px,${(gy * 3.4 * pxUnit).toFixed(2)}px,0)`;
    if (nibEl) nibEl.style.transform = work ? `rotate(${(215 + Math.sin(clock * 20) * 4).toFixed(1)}deg)` : (nibEl.style.transform ? "rotate(215deg)" : "");
  };
  return {
    wrap,
    isMounted: () => Boolean(stage()),
    pos: () => [x, y] as const,
    tilt: () => tilt,
    setRadius(r: number) { radius = Math.max(20, r); },
    targetRot(deg: number) { restRot = deg; },
    setFace,
    place(px: number, py: number, opts?: { instant?: boolean; rot?: number; face?: CompanionFace; radius?: number }) {
      x = tx = px; y = ty = py; vx = vy = 0; penSnap = false;
      if (opts?.rot !== undefined) { tilt = opts.rot; restRot = opts.rot; }
      if (opts?.radius !== undefined) radius = Math.max(20, opts.radius);
      if (opts?.face) setFace(opts.face.eyes, opts.face.mouth, opts.face.brows);
      wrap.style.opacity = "";
      wrap.classList.remove("is-snap-hide");
      wrap.classList.toggle("is-snap-on", Boolean(opts?.instant));
      wrap.classList.add("is-on");
      write();
    },
    setOpacity(a: number) { wrap.classList.remove("is-snap-on", "is-snap-hide"); wrap.style.opacity = a >= 0.999 ? "" : clamp(a, 0, 1).toFixed(3); },
    pen(px: number, py: number, vp?: { readonly width: number; readonly height: number }, lock = false) {
      const m = computeActorSafeMargins(radius), rad = (tilt * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
      const ox = radius * 0.58, oy = -radius * 0.82, vw = vp?.width ?? window.innerWidth, vh = vp?.height ?? window.innerHeight;
      const bottomClear = Math.max(m.bottom + detectWebTaskbarBottom(), vw <= 639 ? 82 : 0);
      tx = clamp(px + ox * cs - oy * sn, m.left, Math.max(m.left, vw - m.right));
      ty = clamp(py + ox * sn + oy * cs, m.top, Math.max(m.top, vh - bottomClear));
      penSnap = lock;
    },
    go(px: number, py: number) { tx = px; ty = py; penSnap = false; },
    step(dt: number) {
      const d = Math.max(0.001, dt); clock += d;
      const pk = work ? (penSnap ? 1 : 1 - Math.exp(-d * 60)) : 1 - Math.exp(-d * 24), dk = 1 - Math.exp(-d * 14);
      const nx = x + (tx - x) * pk, ny = y + (ty - y) * pk;
      vx += ((nx - x) / d - vx) * dk; vy += ((ny - y) / d - vy) * dk; x = nx; y = ny;
      const goalTilt = work ? clamp(vx * 0.014, -11, 11) : clamp(restRot + vx * 0.006, -9, 9);
      tilt += (goalTilt - tilt) * dk;
      gx += ((work ? clamp(vx * 0.0018, -0.85, 0.85) : 0) - gx) * dk;
      gy += ((work ? clamp(vy * 0.0018 + 0.35, -0.85, 0.85) : 0.15) - gy) * dk;
      write();
    },
    setWork(on: boolean) { if (on) { window.clearTimeout(cueTimer); cueTimer = 0; } work = on; stage()?.classList.toggle("s-work", on); setFace("neutral", on ? "tongue" : "smile", on ? "focus" : "none"); },
    setThink(on: boolean) { if (on) { window.clearTimeout(cueTimer); cueTimer = 0; } const s = stage(); s?.classList.toggle("s-think", on); if (on) setFace("neutral", "hmm", "none"); else if (work) setFace("neutral", "tongue", "focus"); },
    cue(name: "done" | "oops" | "stopped") {
      window.clearTimeout(cueTimer); const s = stage(); if (!s) return;
      s.classList.remove("f-done", "s-sweat", "f-stopped");
      if (name === "done") { setFace("happy", "grin", "none"); s.classList.add("f-done"); }
      else if (name === "oops") { setFace("squeeze", "wavy", "worried"); s.classList.add("s-sweat"); anim(s, [0, -5, 5, -4, 3, 0].map((v) => ({ transform: `translateX(${v}px)` })), { duration: 480, easing: EASE.tactile }); }
      else { setFace("neutral", "flat", "none"); s.classList.add("f-stopped"); }
      cueTimer = window.setTimeout(() => { cueTimer = 0; s.classList.remove("f-done", "s-sweat", "f-stopped"); setFace("neutral", "smile", "none"); }, 900);
    },
    hide(instant = false) { window.clearTimeout(cueTimer); cueTimer = 0; work = false; penSnap = false; x = tx = -200; y = ty = -200; wrap.classList.remove("is-snap-on"); wrap.classList.toggle("is-snap-hide", instant); wrap.classList.remove("is-on"); wrap.style.opacity = ""; wrap.style.transform = "translate3d(-236px,-236px,0)"; stage()?.classList.remove("s-work", "s-think", "f-done", "s-sweat", "f-stopped"); [rootEl, faceEl, eyesEl, nibEl].forEach((n) => { if (n) n.style.transform = ""; }); setFace("neutral", "smile", "none"); },
  };
}

/** Pre-mounts the singleton draw actor so the very first drawing handoff has 0 async mount delay. */
export function prewarmDrawActor(): void {
  if (typeof document !== "undefined") createDrawActor();
}

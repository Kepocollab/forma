/* Géométrie de perchoir, calque SVG d'esquisse, glisse d'acteur et garde Escape (Décision #3). */
import { clamp } from "./outilKit";
import { collectStrokes, resolveEffectiveZoom, sampleStrokeAt, type SampledStroke } from "./traitDrawPaths";
import { computeActorSafeMargins, isNotebookDrawingActive } from "./traitHandoff";

export type DrawEnginePhase = "idle" | "drawing" | "gliding";
export interface PerchRect { readonly left: number; readonly top: number; readonly right: number; readonly width: number; readonly bottom?: number; }
export interface LiveDrawGeometry {
  readonly objRect: DOMRect; readonly stageRect: DOMRect; readonly perchRect: DOMRect;
  readonly stageBorderLeft: number; readonly stageBorderTop: number; readonly stageZoom?: number;
  readonly vp: { readonly width: number; readonly height: number };
}
export interface StrokePlanItem { readonly s: SampledStroke; a: number; b: number; lastOff?: string; }
export interface InkItem { readonly el: HTMLElement; readonly x0: number; readonly x1: number; readonly y: number; lastClip?: string; }
export interface SketchBundle {
  readonly layer: SVGSVGElement; readonly plan: StrokePlanItem[]; readonly inks: InkItem[];
  readonly Ts: number; readonly Ti: number; readonly Te: number; readonly END: number; readonly PRE: number;
  lastObj?: string; lastLayer?: string;
}

const SVG_NS = "http://www.w3.org/2000/svg";
export const isFinitePoint = (x: number, y: number): boolean => Number.isFinite(x) && Number.isFinite(y);

/** Computes a safe unclipped perch spot for Trait using live zoomed radius and active outfit margins. */
export function computeSafeTraitPerch(
  frameRect: PerchRect,
  viewport: { readonly width: number; readonly height: number },
  actionsRect?: { readonly left: number; readonly width?: number } | null,
  radius = 30,
): { readonly x: number; readonly y: number } {
  const r = Math.max(20, Number.isFinite(radius) ? radius : 30);
  const margins = computeActorSafeMargins(r);
  const maxX = Math.max(margins.side, viewport.width - margins.side);
  const maxY = Math.max(margins.top, viewport.height - margins.bottom);
  const maxRight = frameRect.right - 108;
  const safeUpper = Math.min(maxRight, actionsRect && (actionsRect.width ?? 1) > 0 ? actionsRect.left - 44 : maxRight);
  const preferred = frameRect.width < 132 ? frameRect.left + frameRect.width / 2 : frameRect.left + clamp(frameRect.width * 0.42, 28, 180);
  const minX = Math.max(margins.side, frameRect.left + 24);
  const x = clamp(frameRect.width < 132 ? preferred : Math.max(Math.min(minX, safeUpper), Math.min(preferred, safeUpper)), margins.side, maxX);
  const aboveY = frameRect.top - r - 12;
  if (aboveY >= margins.top) return { x, y: clamp(aboveY, margins.top, maxY) };
  if (typeof frameRect.bottom === "number") {
    const belowY = frameRect.bottom + r + 12;
    if (belowY <= maxY) return { x, y: belowY };
    const midY = clamp(frameRect.top + (frameRect.bottom - frameRect.top) / 2, margins.top, maxY);
    if (frameRect.right + margins.side + 8 <= maxX) return { x: frameRect.right + margins.side + 8, y: midY };
    if (frameRect.left - margins.side - 8 >= margins.side) return { x: frameRect.left - margins.side - 8, y: midY };
  }
  return { x, y: clamp(aboveY, margins.top, maxY) };
}

/** Reads fresh object/stage/perch rectangles and stage border offsets in one batched pass. */
export function measureLiveDrawGeometry(objEl: HTMLElement, stageEl: HTMLElement, perchEl?: HTMLElement | null): LiveDrawGeometry {
  const objRect = objEl.getBoundingClientRect(), stageRect = stageEl.getBoundingClientRect();
  const cs = typeof getComputedStyle === "function" ? getComputedStyle(stageEl) : null;
  const bl = cs ? Number.parseFloat(cs.borderLeftWidth) : 0, bt = cs ? Number.parseFloat(cs.borderTopWidth) : 0;
  const stageZoom = resolveEffectiveZoom(stageEl, stageRect);
  return {
    objRect, stageRect, perchRect: perchEl?.getBoundingClientRect() ?? stageRect,
    stageBorderLeft: Number.isFinite(bl) ? bl : 0, stageBorderTop: Number.isFinite(bt) ? bt : 0,
    stageZoom: Number.isFinite(stageZoom) && stageZoom > 0.1 ? stageZoom : 1,
    vp: { width: typeof window !== "undefined" ? window.innerWidth : 1440, height: typeof window !== "undefined" ? window.innerHeight : 900 },
  };
}

/** Places an SVG sketch layer inside `stageEl`'s padding box matching `objRect` via GPU transform. */
export function applyLayerBox(layer: SVGSVGElement, geom: LiveDrawGeometry): void {
  const z = geom.stageZoom && Number.isFinite(geom.stageZoom) && geom.stageZoom > 0.1 ? geom.stageZoom : 1;
  const x = (geom.objRect.left - geom.stageRect.left) / z - geom.stageBorderLeft;
  const y = (geom.objRect.top - geom.stageRect.top) / z - geom.stageBorderTop;
  layer.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  layer.style.width = `${Math.max(1, geom.objRect.width / z).toFixed(1)}px`;
  layer.style.height = `${Math.max(1, geom.objRect.height / z).toFixed(1)}px`;
}

/** Mounts the sketch SVG overlay and precomputes stroke & ink reveal timings before rAF. */
export function mountSketchBundle(stageEl: HTMLElement, objEl: HTMLElement, geom: LiveDrawGeometry): SketchBundle {
  const strokes = collectStrokes(objEl, geom.objRect);
  const layer = document.createElementNS(SVG_NS, "svg");
  layer.setAttribute("class", "sk-layer"); layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("viewBox", `0 0 ${Math.max(1, geom.objRect.width).toFixed(1)} ${Math.max(1, geom.objRect.height).toFixed(1)}`);
  applyLayerBox(layer, geom);
  strokes.forEach((s) => {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", s.d); p.setAttribute("class", `sk-path sk-${s.kind}`);
    let L = s.len; try { L = p.getTotalLength?.() || s.len; } catch { L = s.len; }
    layer.append(p); s.el = p; s.L = L;
    p.style.strokeDasharray = `${L.toFixed(1)} ${(L + 2).toFixed(1)}`;
    p.style.strokeDashoffset = L.toFixed(1);
  });
  stageEl.append(layer);
  const inks: InkItem[] = Array.from(objEl.querySelectorAll<HTMLElement>("[data-ink]")).filter((el) => el.getClientRects().length > 0).map((el) => {
    const r = el.getBoundingClientRect(), x0 = r.left - geom.objRect.left + 2;
    el.style.clipPath = "inset(0 100.0% -4px 0)";
    return { el, x0, x1: Math.max(x0, Math.min(r.right, geom.objRect.right) - geom.objRect.left - 2), y: r.top - geom.objRect.top + Math.min(r.height, 40) / 2, lastClip: "inset(0 100.0% -4px 0)" };
  });
  let rawT = 0;
  const plan: StrokePlanItem[] = strokes.map((s, i) => { if (i) rawT += 0.07; const d = clamp(s.len / 520, 0.06, 0.56); const item: StrokePlanItem = { s, a: rawT, b: rawT + d, lastOff: (s.L ?? s.len).toFixed(1) }; rawT += d; return item; });
  const kT = rawT > 0 ? clamp(rawT, 0.9, 1.35) / rawT : 1;
  plan.forEach((p) => { p.a *= kT; p.b *= kT; });
  const Ts = rawT > 0 ? rawT * kT : 0.9, Ti = Ts + 0.08;
  const Te = inks.length ? Ti + (inks.length - 1) * 0.11 + 0.26 : Ti + 0.22;
  return { layer, plan, inks, Ts, Ti, Te, END: clamp(Te + 0.58, 2.0, 2.75), PRE: 0.28 };
}

export interface GlideOpts {
  readonly rig: { go: (x: number, y: number) => void; step: (dt: number) => void; setOpacity: (a: number) => void; hide: (instant?: boolean) => void };
  readonly px: number; readonly py: number; readonly ms: number;
  readonly isCancelled: () => boolean; readonly handoffLinked: () => boolean;
  readonly onRegisterAbort: (fn: () => void) => void;
  readonly onDone: (didHandoff: boolean) => void;
}

/** Glides the draw actor smoothly to `(px, py)` and hides it (or hands off instantaneously when linked). */
export function runGlideAndHide(opts: GlideOpts): void {
  let raf = 0;
  const cancel = () => { cancelAnimationFrame(raf); opts.onDone(false); };
  opts.onRegisterAbort(cancel);
  if (isFinitePoint(opts.px, opts.py)) opts.rig.go(opts.px, opts.py);
  const start = performance.now();
  let last = start;
  const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const tick = () => {
    if (opts.isCancelled()) { cancel(); return; }
    const now = performance.now();
    opts.rig.step(clamp((now - last) / 1000, 0.001, 0.05));
    last = now;
    const elapsed = now - start;
    const linked = opts.handoffLinked();
    if (elapsed < opts.ms) {
      if (!linked && elapsed > opts.ms * 0.65) opts.rig.setOpacity(1 - easeOut((elapsed - opts.ms * 0.65) / (opts.ms * 0.35)));
      raf = requestAnimationFrame(tick);
      return;
    }
    opts.rig.hide(linked);
    opts.onDone(linked);
  };
  raf = requestAnimationFrame(tick);
}

/** Waits cleanly for an active Notebook draw to finish (4s safety cap) without stealing the lock. */
export function waitNotebookIdle(isCancelled: () => boolean): Promise<boolean> {
  if (!isNotebookDrawingActive()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const start = performance.now();
    const poll = () => {
      if (isCancelled()) { resolve(false); return; }
      if (!isNotebookDrawingActive() || performance.now() - start > 4000) { resolve(true); return; }
      window.setTimeout(poll, 40);
    };
    window.setTimeout(poll, 40);
  });
}

const MODAL_OPEN_SELECTOR = ".sf-modal-backdrop:not([data-closing]), .fc-modal:not([data-closing]), .outil-ctx-menu:not([data-closing]), .ns-pop:not([data-closing]), .oui-sheet:not([data-closing])";

/** Decision #3 Escape ladder: IME -> menu/modal -> active draw -> rich/status -> repere card -> dock/unlink. */
export function shouldIgnoreDrawEscape(
  event: Pick<KeyboardEvent, "key" | "defaultPrevented" | "isComposing" | "target">,
  phase: DrawEnginePhase,
): boolean {
  if (event.key !== "Escape" || phase !== "drawing" || event.defaultPrevented || event.isComposing) return true;
  if (typeof document !== "undefined" && document.querySelector(MODAL_OPEN_SELECTOR)) return true;
  const target = event.target as Element | null;
  return Boolean(target && typeof target.closest === "function" && target.closest(".outil-ctx-menu:not([data-closing]), .rp-dock:not([data-closing]), .sf-modal-backdrop:not([data-closing]), .fc-modal:not([data-closing]), .ns-pop:not([data-closing]), .oui-sheet:not([data-closing])"));
}

export interface InkCursor { idx: number; x: number; }

/** Evaluates pen target `(x, y)` at exact clock `c` (zero forward lead) with smooth pen-lift glides. */
export function evaluateDrawPen(
  clockT: number, c: number, bundle: SketchBundle, objWidth: number, _rawLead: number, cursor: InkCursor,
): [number, number] | null {
  const easeIO = (t: number) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const seg = (t: number, a: number, b: number) => (b <= a ? 1 : clamp((t - a) / (b - a), 0, 1));
  if (clockT < 0) return bundle.plan[0] ? sampleStrokeAt(bundle.plan[0].s, 0) : [objWidth / 2, 0];
  if (c <= bundle.Ts) {
    const idx = bundle.plan.findIndex((q) => c <= q.b);
    const st = idx >= 0 ? bundle.plan[idx] : bundle.plan[bundle.plan.length - 1];
    if (!st) return null;
    if (idx > 0 && c < st.a) {
      const prev = bundle.plan[idx - 1]!;
      const [ax, ay] = sampleStrokeAt(prev.s, 1), [bx, by] = sampleStrokeAt(st.s, 0);
      const u = easeIO(seg(c, prev.b, st.a));
      return [ax + (bx - ax) * u, ay + (by - ay) * u];
    }
    return sampleStrokeAt(st.s, easeIO(seg(c, st.a, st.b)));
  }
  if (c <= bundle.Te && bundle.inks.length > 0) {
    if (c < bundle.Ti) {
      const first = bundle.inks[0]!, last = bundle.plan[bundle.plan.length - 1];
      if (!last) return [first.x0, first.y];
      const [ax, ay] = sampleStrokeAt(last.s, 1), u = easeIO(seg(c, bundle.Ts, bundle.Ti));
      return [ax + (first.x0 - ax) * u, ay + (first.y - ay) * u];
    }
    const idx = clamp(Math.floor((c - bundle.Ti) / 0.11), 0, bundle.inks.length - 1);
    const it = bundle.inks[idx];
    if (!it) return null;
    const x = it.x0 + (it.x1 - it.x0) * easeIO(seg(c, bundle.Ti + idx * 0.11, bundle.Ti + idx * 0.11 + 0.26));
    const clampedX = idx === cursor.idx ? Math.max(cursor.x, x) : x;
    cursor.idx = idx;
    cursor.x = clampedX;
    return [clampedX, it.y];
  }
  return null;
}

/** Applies stroke dashoffsets, object reveal clip-path, layer fade, and ink clip-paths for clock `c`. */
export function applySketchFrame(c: number, bundle: SketchBundle, objEl: HTMLElement): void {
  const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeIO = (t: number) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const seg = (t: number, a: number, b: number) => (b <= a ? 1 : clamp((t - a) / (b - a), 0, 1));
  bundle.plan.forEach((p) => {
    if (!p.s.el) return;
    const u = easeIO(seg(c, p.a, p.b));
    const next = ((p.s.L ?? p.s.len) * (1 - u)).toFixed(1);
    if (p.lastOff !== next) { p.lastOff = next; p.s.el.style.strokeDashoffset = next; }
  });
  const pm = easeOut(seg(c, bundle.Ts * 0.78, bundle.Ts * 0.78 + 0.48));
  const pmKey = pm.toFixed(3);
  if (bundle.lastObj !== pmKey) {
    bundle.lastObj = pmKey;
    objEl.style.opacity = pmKey;
    const nextClip = pm < 0.999 ? `inset(0 0 ${((1 - pm) * 100).toFixed(1)}% 0)` : "";
    if (objEl.style.clipPath !== nextClip) objEl.style.clipPath = nextClip;
  }
  const layerOp = (1 - easeOut(seg(c, bundle.Ts + 0.05, bundle.Ts + 0.42))).toFixed(3);
  if (bundle.lastLayer !== layerOp) { bundle.lastLayer = layerOp; bundle.layer.style.opacity = layerOp; }
  bundle.inks.forEach((n, idx) => {
    const u = easeIO(seg(c, bundle.Ti + idx * 0.11, bundle.Ti + idx * 0.11 + 0.26));
    const next = u < 0.999 ? `inset(0 ${((1 - u) * 100).toFixed(1)}% -4px 0)` : "";
    if (n.lastClip !== next) { n.lastClip = next; n.el.style.clipPath = next; }
  });
}

/** Detects whether `el` is mid-FLIP transform animation so initial geometry isn't captured skewed. */
export function isElementAnimating(el: HTMLElement | null): boolean {
  if (!el || typeof el.getAnimations !== "function") return false;
  try { return el.getAnimations().some((a) => a.playState === "running"); } catch { return false; }
}

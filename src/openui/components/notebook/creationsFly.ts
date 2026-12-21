/* Smooth 120Hz Bézier flight of the actual drawn tracer into the Creations / Forma dock logo. */
import { clamp, prefersReduced } from "../outils/cadre/outilKit";

export type FlyInk = "amber" | "prussian" | "terra" | "forest" | "verm";
export interface FlyOptions { readonly title?: string; readonly ink?: FlyInk; }

const INK_VARS: Record<FlyInk, string> = {
  amber: "var(--ink-amber)", prussian: "var(--ink-steel)", terra: "var(--ink-iris)",
  forest: "var(--ink-teal)", verm: "var(--ink-coral)",
};
const URL_ATTRS = ["fill", "stroke", "filter", "clip-path", "mask", "marker-start", "marker-mid", "marker-end", "style"] as const;
const STRIP_SELECTORS = ".trait-draw-actor, .outil-ctx-menu, [role='menu'], .outil-dp";
const STRIP_ATTRS = ["data-native-hit", "data-testid", "data-creations-target", "tabindex", "contenteditable"] as const;
const FLIGHT_MS = 640;
const ARRIVE_AT_MS = 530;
const RECEIVE_HOLD_MS = 540;

let flySeq = 0;
const receiveTimers = new WeakMap<HTMLElement, number>();
const receiveAnims = new WeakMap<HTMLElement, Animation>();

function isValidTarget(el: HTMLElement | null): el is HTMLElement {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width <= 2 || r.height <= 2) return false;
  if (typeof getComputedStyle === "function" && getComputedStyle(el).visibility === "hidden") return false;
  return true;
}

export function findCreationsTarget(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const active = document.querySelector<HTMLElement>('[data-creations-target="active"]');
  if (isValidTarget(active)) return active;
  for (const el of document.querySelectorAll<HTMLElement>('[data-creations-target]:not([data-hidden="true"])')) {
    if (isValidTarget(el)) return el;
  }
  return null;
}

export function buildFlightKeyframes(dx: number, dy: number, startTop: number, samples = 30): Keyframe[] {
  const n = Math.max(2, samples);
  const maxLift = Math.max(0, Math.min(116, startTop - 10));
  const lift = Math.min(maxLift, Math.max(36, Math.hypot(dx, dy) * 0.16));
  const cx = dx * 0.46;
  const cy = Math.min(0, dy) - lift;
  const bankSign = clamp(dx / 240, -1, 1);
  const frames: Keyframe[] = [];
  for (let i = 0; i <= n; i += 1) {
    const u = i / n;
    const inv = 1 - u;
    const x = 2 * inv * u * cx + u * u * dx;
    const y = 2 * inv * u * cy + u * u * dy;
    const liftPop = 0.025 * Math.sin(Math.PI * Math.min(1, u * 3)) * inv;
    const scale = i === n ? 0.12 : Math.max(0.12, 1 + liftPop - 0.88 * Math.pow(u, 1.42));
    const rot = i === 0 || i === n ? 0 : bankSign * 5 * Math.sin(Math.PI * u) * (1 - 0.35 * u);
    const opacity = u <= 0.78 ? 0.98 : Math.max(0, 0.98 * (1 - Math.pow((u - 0.78) / 0.22, 1.15)));
    frames.push({
      transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotate(${rot.toFixed(2)}deg)`,
      opacity: Number(opacity.toFixed(3)),
    });
  }
  return frames;
}

function prefixCloneIds(root: HTMLElement, prefix: string): void {
  const map = new Map<string, string>();
  for (const el of root.querySelectorAll("[id]")) {
    const oldId = el.getAttribute("id");
    if (!oldId) continue;
    const nextId = `${prefix}${oldId}`;
    map.set(oldId, nextId);
    el.setAttribute("id", nextId);
  }
  if (map.size === 0) return;
  const rewrite = (val: string) => val.replace(/url\(#([^)\s'"]+)\)/g, (m, id: string) => {
    const next = map.get(id);
    return next ? `url(#${next})` : m;
  });
  for (const el of root.querySelectorAll("*")) {
    for (const attr of URL_ATTRS) {
      const v = el.getAttribute(attr);
      if (v && v.includes("url(#")) el.setAttribute(attr, rewrite(v));
    }
  }
}

function copyFormState(src: HTMLElement, clone: HTMLElement): void {
  const sInputs = src.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  const cInputs = clone.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  const len = Math.min(sInputs.length, cInputs.length);
  for (let i = 0; i < len; i += 1) {
    const s = sInputs[i]!, c = cInputs[i]!;
    if (s instanceof HTMLInputElement && c instanceof HTMLInputElement) {
      if (s.type === "checkbox" || s.type === "radio") c.checked = s.checked;
      else c.value = s.value;
    } else if (s instanceof HTMLTextAreaElement && c instanceof HTMLTextAreaElement) {
      c.value = s.value;
    }
  }
}

function buildFallbackCard(ghost: HTMLDivElement, rect: DOMRect, inkVar: string, opts?: FlyOptions): HTMLDivElement {
  const w = Math.min(rect.width, 260), h = Math.min(rect.height, 196);
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  ghost.style.cssText = [
    "position:fixed", `left:${(cx - w / 2).toFixed(1)}px`, `top:${(cy - h / 2).toFixed(1)}px`,
    `width:${w.toFixed(1)}px`, `height:${h.toFixed(1)}px`, "pointer-events:none", "z-index:2147483000",
    "border-radius:14px", "overflow:hidden", "display:grid", "align-content:center", "gap:8px",
    "padding:16px", "box-sizing:border-box", "background:var(--sf-card-bg, var(--paper, var(--surface)))",
    "border:1px solid var(--line-strong)", `border-top:3px solid ${inkVar}`,
    "box-shadow:var(--shadow-z3)", "transform-origin:center center", "will-change:transform,opacity",
  ].join(";");
  const titleText = opts?.title?.trim();
  if (titleText) {
    const title = ghost.appendChild(document.createElement("span"));
    title.textContent = titleText;
    title.style.cssText = "display:block;font-size:12px;font-weight:600;color:var(--sf-card-ink, var(--fg));font-family:var(--font-sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
  }
  for (const widthPct of [76, 96, 58]) {
    const line = ghost.appendChild(document.createElement("span"));
    line.style.cssText = `display:block;height:3px;border-radius:999px;width:${widthPct}%;background:var(--line-strong);opacity:0.55;`;
  }
  return ghost;
}

export function buildTracerClone(sourceEl: HTMLElement, visualEl: HTMLElement, rect: DOMRect, opts?: FlyOptions): HTMLDivElement {
  const inkKey = (opts?.ink ?? sourceEl.dataset.ink ?? "amber") as FlyInk;
  const inkVar = INK_VARS[inkKey] ?? "var(--ink-amber)";
  const ghost = document.createElement("div");
  ghost.className = "sf-fly-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.dataset.ink = inkKey;
  const hasHeavyMedia = visualEl.querySelector("canvas, video, iframe") !== null;
  if (hasHeavyMedia || visualEl.children.length === 0) {
    return buildFallbackCard(ghost, rect, inkVar, opts);
  }
  ghost.style.cssText = [
    "position:fixed", `left:${rect.left.toFixed(1)}px`, `top:${rect.top.toFixed(1)}px`,
    `width:${rect.width.toFixed(1)}px`, `height:${rect.height.toFixed(1)}px`,
    "pointer-events:none", "z-index:2147483000", "margin:0", "padding:0",
    "transform-origin:center center", "will-change:transform,opacity", "contain:layout style",
    `--ink:${inkVar}`, `--ink-soft:color-mix(in srgb, ${inkVar} 13%, transparent)`, "color:var(--fg)",
  ].join(";");
  const clone = visualEl.cloneNode(true) as HTMLElement;
  for (const bad of clone.querySelectorAll(STRIP_SELECTORS)) bad.remove();
  for (const attr of STRIP_ATTRS) {
    clone.removeAttribute(attr);
    for (const node of clone.querySelectorAll(`[${attr}]`)) node.removeAttribute(attr);
  }
  copyFormState(visualEl, clone);
  prefixCloneIds(clone, `sf-fly-${++flySeq}-`);
  clone.style.margin = "0";
  clone.style.pointerEvents = "none";
  clone.style.position = "relative";
  clone.style.left = "0";
  clone.style.top = "0";
  clone.style.translate = "none";
  clone.style.transform = "none";
  if (visualEl.offsetWidth > 0 && Math.abs(rect.width - visualEl.offsetWidth) > 1.5) {
    const ratio = (rect.width / visualEl.offsetWidth).toFixed(4);
    clone.style.width = `${visualEl.offsetWidth}px`;
    clone.style.transformOrigin = "top left";
    clone.style.transform = `scale(${ratio})`;
  }
  ghost.appendChild(clone);
  return ghost;
}

export function pulseCreationsTarget(target: HTMLElement | null, reduced: boolean, inkVar = "var(--ink-amber)"): void {
  if (!target || reduced) return;
  const prevTimer = receiveTimers.get(target);
  if (prevTimer !== undefined) window.clearTimeout(prevTimer);
  target.classList.add("is-receiving");
  receiveTimers.set(target, window.setTimeout(() => {
    target.classList.remove("is-receiving");
    receiveTimers.delete(target);
  }, RECEIVE_HOLD_MS));
  if (typeof target.animate === "function") {
    receiveAnims.get(target)?.cancel();
    const anim = target.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.13)", offset: 0.32 }, { transform: "scale(0.96)", offset: 0.68 }, { transform: "scale(1)" }],
      { duration: 400, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    receiveAnims.set(target, anim);
  }
  if (typeof document === "undefined") return;
  const tr = target.getBoundingClientRect();
  if (tr.width <= 2 || tr.height <= 2) return;
  const ring = document.createElement("span");
  ring.className = "sf-arrive-ring";
  ring.setAttribute("aria-hidden", "true");
  const radius = typeof getComputedStyle === "function" ? getComputedStyle(target).borderRadius || "14px" : "14px";
  ring.style.cssText = [
    "position:fixed", `left:${tr.left.toFixed(1)}px`, `top:${tr.top.toFixed(1)}px`,
    `width:${tr.width.toFixed(1)}px`, `height:${tr.height.toFixed(1)}px`,
    `border-radius:${radius}`, `border:1.5px solid ${inkVar}`,
    "pointer-events:none", "z-index:2147482999", "box-sizing:border-box",
    "transform-origin:center center", "will-change:transform,opacity",
  ].join(";");
  document.body.appendChild(ring);
  let cleaned = false;
  const done = () => { if (!cleaned) { cleaned = true; window.clearTimeout(timer); ring.remove(); } };
  const timer = window.setTimeout(done, 520);
  if (typeof ring.animate === "function") {
    const ra = ring.animate([{ transform: "scale(0.86)", opacity: 0.82 }, { transform: "scale(1.56)", opacity: 0 }], { duration: 440, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" });
    ra.onfinish = done; ra.oncancel = done;
  } else done();
}

/** Sends a faithful clone of the drawn tracer along a continuous Bézier arc into the Creations / Forma logo. */
export function animateFlyToCreationsFolder(sourceEl: HTMLElement | null, opts?: FlyOptions): void {
  if (typeof window === "undefined") return;
  const reduced = prefersReduced();
  const inkKey = (opts?.ink ?? sourceEl?.dataset.ink ?? "amber") as FlyInk;
  const inkVar = INK_VARS[inkKey] ?? "var(--ink-amber)";
  const target = typeof document !== "undefined" ? findCreationsTarget() : null;
  if (reduced || !sourceEl || typeof document === "undefined") { pulseCreationsTarget(target, reduced, inkVar); return; }
  const visualEl = sourceEl.querySelector<HTMLElement>(".obj, .nb-board-wrap, .rich-draw-card") ?? sourceEl;
  const rect = visualEl.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) { pulseCreationsTarget(target, reduced, inkVar); return; }
  if (typeof visualEl.animate === "function") {
    visualEl.animate(
      [{ transform: "scale(1)" }, { transform: "scale(0.985)", offset: 0.4 }, { transform: "scale(1)" }],
      { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }
  const targetRect = target?.getBoundingClientRect() ?? null;
  const tx = targetRect ? targetRect.left + targetRect.width / 2 : window.innerWidth - 40;
  const ty = targetRect ? targetRect.top + targetRect.height / 2 : window.innerHeight - 40;
  const dx = tx - (rect.left + rect.width / 2);
  const dy = ty - (rect.top + rect.height / 2);
  const ghost = buildTracerClone(sourceEl, visualEl, rect, opts);
  document.body.appendChild(ghost);
  let done = false;
  const cleanup = () => { if (!done) { done = true; window.clearTimeout(fallback); ghost.remove(); } };
  const fallback = window.setTimeout(cleanup, FLIGHT_MS + 140);
  if (typeof ghost.animate === "function") {
    const anim = ghost.animate(buildFlightKeyframes(dx, dy, rect.top), {
      duration: FLIGHT_MS, easing: "cubic-bezier(0.28, 0.08, 0.18, 1)", fill: "forwards",
    });
    anim.onfinish = cleanup; anim.oncancel = cleanup;
  } else cleanup();
  window.setTimeout(() => pulseCreationsTarget(target, reduced, inkVar), ARRIVE_AT_MS);
}

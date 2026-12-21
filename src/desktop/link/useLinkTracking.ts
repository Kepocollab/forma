/** Lifecycle observers, layer-origin cache, and liquid-skin geometry sync for useLinkController. */
import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { subscribeTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { AVATAR_ZOOM_EVENT, readZoom } from "@/components/companion/trait/avatarZoom";
import { isNativeOverlay } from "@/components/companion/trait/traitBounds";
import { traitActorOf, type TraitSendActor } from "@/components/companion/trait/traitSendActor";
import { LiquidSkin } from "./liquidSkin";
import { syncSkinGeometry, type LinkDomRefs, type SkinEntry } from "./linkDom";
import { computePerchY, clampPerchToViewport, computeVisiblePerchSpan } from "./linkPerch";
import type { LinkedWindowInfo, LinkPhase, Point, WinBox } from "./linkTypes";
import { linkWindowById, subscribeWindowTargets, surfaceColor, type LinkWindow } from "./windowTargets";

const NOTICE_MS = 450;
const INFO_THROTTLE_MS = 180;
const OFFSCREEN_GRACE_MS = 220;
const DRAGGING = "[data-dragging-companion]";
const SLOT = '[data-testid="desktop-companion-orb"]';

export interface LinkDragState { on: boolean; x: number; y: number; blocked: string | null; grabY: number | null; latched: string | null }
export const EMPTY_LINK_DRAG: LinkDragState = { on: false, x: 0, y: 0, blocked: null, grabY: null, latched: null };
export const linkActor = (): TraitSendActor | null => traitActorOf(document.querySelector(SLOT));
export const isTraitDragging = (): boolean => document.querySelector(DRAGGING) !== null;
export const traitBodyAt = (): Point | null => {
  const c = linkActor()?.liveCenter();
  if (c) return c;
  const r = document.querySelector(`${SLOT} .trait-hit`)?.getBoundingClientRect();
  return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
};
export const linkedInfoOf = (w: LinkWindow, base: WinBox): LinkedWindowInfo => ({
  id: w.id, title: w.title, box: base, z: w.z, kind: w.kind, ...(w.app ? { app: w.app } : {}),
});
export const isRealTopFlushWindow = (w: LinkWindow | null, base: WinBox, vh: number): boolean => {
  if (!w || w.kind !== "real") return false;
  const r = w.rawRect ?? base;
  return r.y <= 2 && r.h >= Math.max(120, vh * 0.75);
};

export interface LinkTrackingArgs {
  enabled: boolean;
  phase: LinkPhase;
  linkedId: string | null;
  refs: MutableRefObject<LinkDomRefs>;
  phaseRef: MutableRefObject<LinkPhase>;
  target: MutableRefObject<string | null>;
  skin: MutableRefObject<SkinEntry | null>;
  getActor: () => TraitSendActor | null;
  setPhase: (next: LinkPhase) => void;
  setInfo: (info: LinkedWindowInfo | null) => void;
  unlink: (home: boolean, goneNow?: boolean) => void;
  infoOf: (w: LinkWindow, base: WinBox) => LinkedWindowInfo;
}

export function useLinkTracking({
  enabled, phase, linkedId, refs, phaseRef, target, skin, getActor, setPhase, setInfo, unlink, infoOf,
}: LinkTrackingArgs) {
  const layerOrigin = useRef<Point | null>(null);
  const layerNode = useRef<HTMLDivElement | null>(null);

  const invalidateLayer = useCallback(() => { layerOrigin.current = null; }, []);
  const readLayer = useCallback((): Point | null => {
    const el = refs.current.layer;
    if (el !== layerNode.current) { layerNode.current = el; layerOrigin.current = null; }
    if (layerOrigin.current) return layerOrigin.current;
    const r = el?.getBoundingClientRect();
    if (!r) return null;
    layerOrigin.current = { x: r.left, y: r.top };
    return layerOrigin.current;
  }, [refs]);

  // Keep layerOrigin fresh while enabled (not only while linked/hovering).
  useEffect(() => {
    if (!enabled) return undefined;
    const onShift = () => { layerOrigin.current = null; };
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(onShift) : null;
    const el = refs.current.layer;
    if (ro && el) ro.observe(el);
    window.addEventListener("resize", onShift);
    window.addEventListener("scroll", onShift, { capture: true, passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", onShift);
      window.removeEventListener("scroll", onShift, { capture: true });
    };
  }, [enabled, refs]);

  const skinOn = useCallback((w: LinkWindow): SkinEntry | null => {
    const r = refs.current;
    if (!r.svg || !r.path || !r.layer) return null;
    let cur = skin.current;
    if (!cur || cur.id !== w.id || cur.el !== w.el || (w.el !== null && !w.el.isConnected)) {
      cur?.s.destroy();
      cur = { id: w.id, el: w.el, s: new LiquidSkin(w.el, r.path, r.svg, r.bead, r.clip), base: w.rect, sizeKey: "", posKey: "" };
      skin.current = cur;
      r.svg.style.setProperty("--lk-fill", surfaceColor(w.el));
    }
    const base = cur.s.unscale(w.rect), L = readLayer();
    if (!L) return null;
    cur.base = base;
    syncSkinGeometry(cur, r, L, w);
    return cur;
  }, [refs, skin, readLayer]);

  const perchNow = useCallback((hop: boolean, snapToViewport = false) => {
    if (isTraitDragging()) return;
    const cur = skin.current, a = getActor();
    if (!cur || !a) return;
    const zoom = readZoom(), hasWebTaskbar = cur.el !== null && !isNativeOverlay();
    const vw = window.innerWidth, vh = window.innerHeight;
    const explicitMax = cur.el ? cur.el.dataset.maximized === "true" : isRealTopFlushWindow(linkWindowById(cur.id), cur.base, vh);
    const baseSize = a.refreshSlotRect().width || 56;
    const span = computeVisiblePerchSpan(cur.base, vw, vh, zoom, hasWebTaskbar, explicitMax, undefined, baseSize);
    if (span.usable) cur.s.syncVisibleX(span.minLocalX, span.maxLocalX);
    const p = cur.s.perch();
    const rawPy = computePerchY(cur.base.y, p.y, hasWebTaskbar, explicitMax, zoom, undefined, baseSize);
    const { x: px, y: py } = clampPerchToViewport(cur.base.x + p.x, rawPy, vw, vh, zoom, hasWebTaskbar, undefined, baseSize);
    if (snapToViewport) {
      const lift = baseSize * 0.46 * zoom;
      a.snapTo(px, py - lift);
      return;
    }
    if (hop) void a.perchAt(px, py); else a.follow(px, py);
  }, [skin, getActor]);

  // Follow targeted window moves/resizes/close without polling at rest.
  useEffect(() => {
    if (!enabled || phase === "idle") return undefined;
    let raf = 0, stopped = false, observedEl: HTMLElement | null = null;
    let lastMeta: { id: string; title: string; z: number; w: number; h: number } | null = null;
    let ro: ResizeObserver | null = null, resized = false, settleTimer = 0, infoTimer = 0, offscreenTimer = 0, lastInfoAt = 0, lastPerchX = Number.NaN;
    const clearInfoTimer = () => { if (infoTimer) { window.clearTimeout(infoTimer); infoTimer = 0; } };
    const clearOffscreenTimer = () => { if (offscreenTimer) { window.clearTimeout(offscreenTimer); offscreenTimer = 0; } };
    const scheduleInfo = (delayMs: number) => {
      clearInfoTimer();
      infoTimer = window.setTimeout(() => {
        infoTimer = 0;
        if (stopped || phaseRef.current !== "linked") return;
        const latest = linkWindowById(target.current), latestSkin = skin.current;
        if (!latest || !latestSkin || latestSkin.id !== latest.id) return;
        lastMeta = { id: latest.id, title: latest.title, z: latest.z, w: latestSkin.base.w, h: latestSkin.base.h };
        lastInfoAt = performance.now();
        setInfo(infoOf(latest, latestSkin.base));
      }, delayMs);
    };
    const schedule = () => { if (!stopped && !raf) raf = requestAnimationFrame(run); };
    const mo = new MutationObserver(schedule), closingObs = new MutationObserver(schedule), parentObs = new MutationObserver(schedule);
    const bindEl = (el: HTMLElement | null) => {
      if (el === observedEl) return;
      observedEl = el; ro?.disconnect(); mo.disconnect(); closingObs.disconnect(); parentObs.disconnect();
      if (!el) return;
      ro = new ResizeObserver(schedule); ro.observe(el);
      mo.observe(el, { attributes: true, attributeFilter: ["style", "data-maximized", "data-minimized", "class", "inert", "aria-hidden"] });
      closingObs.observe(el, { attributes: true, attributeFilter: ["data-closing"] });
      if (el.parentElement) parentObs.observe(el.parentElement, { childList: true, subtree: false });
      const stage = el.closest(".wd-stage");
      if (stage && stage !== el.parentElement) parentObs.observe(stage, { childList: true, subtree: false });
    };
    const run = () => {
      raf = 0;
      if (stopped) return;
      const w = linkWindowById(target.current);
      if (!w) {
        clearOffscreenTimer();
        bindEl(null);
        if (phaseRef.current === "linked") unlink(true, true);
        else { skin.current?.s.destroy(); skin.current = null; target.current = null; setPhase("idle"); }
        return;
      }
      bindEl(w.el);
      const before = skin.current?.base, cur = skinOn(w);
      const posMoved = Boolean(before && cur && (
        Math.abs(before.x - cur.base.x) > 0.15 || Math.abs(before.y - cur.base.y) > 0.15
      ));
      const sizeMoved = Boolean(before && cur && (
        Math.abs(before.w - cur.base.w) > 0.5 || Math.abs(before.h - cur.base.h) > 0.5
      ));
      const doSnap = resized; resized = false;
      const morphing = w.el?.dataset.morphing === "true";
      const coreChanged = Boolean(cur && lastMeta !== null && (
        lastMeta.id !== w.id || lastMeta.title !== w.title || lastMeta.z !== w.z
      ));
      const dimsChanged = Boolean(cur && lastMeta !== null && (
        Math.abs(lastMeta.w - cur.base.w) > 0.5 || Math.abs(lastMeta.h - cur.base.h) > 0.5
      ));
      let bGliding = false;
      const draggingTrait = isTraitDragging();
      if (cur && phaseRef.current === "linked") {
        const baseSize = document.querySelector<HTMLElement>(SLOT)?.clientWidth || 56;
        const explicitMax = cur.el ? cur.el.dataset.maximized === "true" : isRealTopFlushWindow(w, cur.base, window.innerHeight);
        const hasWebTaskbar = cur.el !== null && !isNativeOverlay();
        const span = computeVisiblePerchSpan(
          cur.base, window.innerWidth, window.innerHeight, readZoom(), hasWebTaskbar, explicitMax, undefined, baseSize,
        );
        if (!span.usable) {
          if (!offscreenTimer) {
            offscreenTimer = window.setTimeout(() => {
              offscreenTimer = 0;
              if (!stopped && phaseRef.current === "linked") unlink(true, true);
            }, OFFSCREEN_GRACE_MS);
          }
        } else {
          const wasOffscreen = offscreenTimer !== 0;
          clearOffscreenTimer();
          const curPerchX = cur.base.x + cur.s.perch().x;
          const perchMoved = Number.isFinite(lastPerchX) && Math.abs(curPerchX - lastPerchX) > 0.25;
          bGliding = !draggingTrait && (Math.abs(cur.s.B.v - cur.s.B.t) > 0.25 || Math.abs(cur.s.B.vel) > 2);
          if (lastMeta === null) lastMeta = { id: w.id, title: w.title, z: w.z, w: cur.base.w, h: cur.base.h };
          if (coreChanged) {
            clearInfoTimer();
            lastMeta = { id: w.id, title: w.title, z: w.z, w: cur.base.w, h: cur.base.h };
            lastInfoAt = performance.now();
            if (!draggingTrait) perchNow(false, doSnap);
            setInfo(infoOf(w, cur.base));
          } else if (dimsChanged || sizeMoved || doSnap) {
            lastMeta = { id: w.id, title: w.title, z: w.z, w: cur.base.w, h: cur.base.h };
            if (!draggingTrait) perchNow(false, doSnap);
            const now = performance.now();
            if (!morphing && now - lastInfoAt >= INFO_THROTTLE_MS && !infoTimer) {
              lastInfoAt = now;
              setInfo(infoOf(w, cur.base));
            } else {
              scheduleInfo(INFO_THROTTLE_MS);
            }
          } else if (posMoved || wasOffscreen) {
            if (!draggingTrait) perchNow(false, false);
            scheduleInfo(260);
          } else if (bGliding || perchMoved) {
            if (!draggingTrait) perchNow(false, false);
          }
          bGliding = !draggingTrait && (Math.abs(cur.s.B.v - cur.s.B.t) > 0.25 || Math.abs(cur.s.B.vel) > 2);
          lastPerchX = cur.base.x + cur.s.perch().x;
        }
      }
      if (morphing || bGliding) schedule();
    };
    bindEl(linkWindowById(target.current)?.el ?? null);
    const offTargets = subscribeWindowTargets(schedule);
    const offOutfit = subscribeTraitOutfit(() => {
      if (phaseRef.current === "linked") perchNow(false, false);
      schedule();
    });
    const onMove = (e: PointerEvent) => { if (e.buttons !== 0 && observedEl !== null && !isTraitDragging()) schedule(); };
    const onResize = () => {
      layerOrigin.current = null; resized = true; schedule();
      if (settleTimer) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => { settleTimer = 0; resized = true; schedule(); }, 620);
    };
    const boundsEl = document.querySelector<HTMLElement>(".wd-desktop-companion-bounds");
    const onSlotSettled = (e: TransitionEvent) => {
      if (e.propertyName === "transform" && e.target instanceof HTMLElement && e.target.parentElement === boundsEl) {
        resized = true; schedule();
      }
    };
    const onZoom = () => {
      if (phaseRef.current === "linked") perchNow(false, false);
      schedule();
    };
    window.addEventListener("resize", onResize); window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener(AVATAR_ZOOM_EVENT, onZoom);
    boundsEl?.addEventListener("transitionend", onSlotSettled, true);
    schedule();
    return () => {
      stopped = true; cancelAnimationFrame(raf); if (settleTimer) window.clearTimeout(settleTimer); clearInfoTimer(); clearOffscreenTimer();
      offTargets(); offOutfit(); bindEl(null);
      window.removeEventListener("resize", onResize); window.removeEventListener("pointermove", onMove);
      window.removeEventListener(AVATAR_ZOOM_EVENT, onZoom);
      boundsEl?.removeEventListener("transitionend", onSlotSettled, true);
    };
  }, [enabled, phase, target, phaseRef, skin, skinOn, perchNow, unlink, setPhase, setInfo, infoOf]);

  // DOM window content ripple & gaze (reset gaze on cleanup).
  useEffect(() => {
    if (phase !== "linked" || !linkedId) return undefined;
    const el = linkWindowById(linkedId)?.el;
    if (!el) return undefined;
    let last = 0, n = 0;
    const seen = new MutationObserver(() => {
      const now = performance.now();
      if (now - last < NOTICE_MS) return;
      last = now; n += 1;
      const cur = skin.current;
      if (cur) cur.s.ripple(cur.s.perch().x, 1.2);
      const activePin = document.querySelector<HTMLElement>('.rp-pin[aria-pressed="true"]:not([data-stale]):not([data-closing="true"])');
      if (!activePin || activePin.style.visibility === "hidden") {
        getActor()?.gaze(((n * 37) % 100) / 100 - 0.5, 0.62);
      }
    });
    seen.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { seen.disconnect(); if (phaseRef.current === "linked") getActor()?.gaze(null); };
  }, [phase, linkedId, skin, phaseRef, getActor]);

  return { invalidateLayer, readLayer, skinOn, perchNow };
}

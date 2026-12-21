/** Positions repères on a REAL macOS window (no DOM element): follows the OS rect published
 *  by the native window registry and pins marks to Accessibility block boxes. Shares the pure
 *  geometry rules of DOM windows so cards, dock and pins stay on-screen and inside the frame. */
import { useEffect, useRef } from "react";
import { isTraitMemeActive } from "@/components/companion/memes/memeTrigger";
import { subscribeTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { AVATAR_ZOOM_EVENT, bubbleScaleForZoom, readZoom } from "@/components/companion/trait/avatarZoom";
import { headClearanceExtra } from "@/components/companion/trait/traitBounds";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import { readCompanionBox } from "@/openui/components/outils/cadre/traitHandoff";
import { arrowOffset, CARD_CANVAS_W, CARD_W, cardPlace, clipBoxToScreen, dockPlace, inferDockSide, PIN, type Box, type DockSide } from "./repereGeometry";
import { buildRealMarkLayouts, clipRealBlock, isRealFieldRole, markRoleOf, realHeadOffset, realZLayers, type RealZLayers } from "./realRepereBounds";
import { deoverlapPins, readVisibleTraitBox, smoothAlpha } from "./repereSyncMath";
import type { LiveMark } from "./useReperes";
import type { SyncRefs } from "./useRepereSync";
import { linkWindowById, subscribeWindowTargets } from "./windowTargets";

export { clipRealBlock, isRealFieldRole, markRoleOf, realHeadOffset, realZLayers, type RealZLayers };
export const HIT_DIRTY_EVENT = "forma:hit-regions-dirty";
export const REAL_BOUNDS_RESIZE_EVENT = "forma:real-bounds-resize";
const ORB_SEL = '[data-testid="desktop-companion-orb"]';
const RESIZE_REFRESH_DEBOUNCE_MS = 200, HIT_DIRTY_MOVE_MS = 180, OFFSCREEN_GRACE_MS = 220;

type Memo = Record<string, string>;

/** Reads the live desktop Trait box from cached DOM refs & visibility flag (no per-frame style storm). */
function isElementVisible(el: HTMLElement | null): boolean {
  if (!el || !el.isConnected) return false;
  if (typeof getComputedStyle !== "function") return true;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
}
/** Reads Trait's stable body box from actor springs (`liveCenter`), refreshing slot rect only during wrapper transitions. */
export function readStableRealTraitBox(slot: HTMLElement | null, slotW: number, zoom: number, visOk: boolean, hasBox: boolean, liveWrap = false): Box | null {
  if (!visOk || !hasBox) return null;
  if (liveWrap) traitActorOf(slot)?.refreshSlotRect();
  const c = traitActorOf(slot)?.liveCenter();
  if (c && Number.isFinite(c.x) && Number.isFinite(c.y)) { const d = Math.max(16, (slotW > 8 ? slotW : 56) * zoom); return { x: c.x - d / 2, y: c.y - d / 2, w: d, h: d }; }
  const cb = readCompanionBox();
  return cb && cb.w > 8 && cb.h > 8 ? { x: cb.x, y: cb.y, w: cb.w, h: cb.h } : readVisibleTraitBox(zoom);
}
const emitHitDirty = () => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(HIT_DIRTY_EVENT)); };

export function useRealRepereSync(windowId: string, marks: readonly LiveMark[], sel: number, refs: SyncRefs, enabled = true, onRelBoundsResize?: (rect: Box) => void, syncKey = 0): void {
  const live = useRef({ marks, sel, onRelBoundsResize });
  live.current = { marks, sel, onRelBoundsResize };
  const wakeRef = useRef<() => void>(() => {});
  const lastTraitRef = useRef<Box | null>(null), dimsRef = useRef(new WeakMap<HTMLElement, { w?: number; h?: number }>());

  useEffect(() => {
    if (!enabled) return undefined;
    let raf = 0, last = 0, stopped = false, wasSettling = false, dirtyMoveAt = 0, dkMoving = false, wrapMovingUntil = 0;
    let settleUntil = performance.now() + 1600, resizeTimer: number | null = null, hideTimer: number | null = null;
    let zoom = readZoom(), boundLayer: Element | null = null, boundSlot: HTMLElement | null = null, boundTb: HTMLElement | null = null, boundWrap: HTMLElement | null = null, watchedCard: Element | null = null;
    let layerOffset: { left: number; top: number } | null = null, layerInPortal = false;
    let cardH = 0, cardHDirty = true, slotVisOk = false, slotHasBox = false, slotW = 56;
    let screen = { vw: window.innerWidth, vh: window.innerHeight, bottom: window.innerHeight - 12 };
    let lastVisSig = "", lastGeoSig = "", lastDockSide: DockSide | undefined = undefined;
    const lastSize = { w: 0, h: 0, ready: false };
    const at = { x: 0, y: 0, ready: false }, dkAt = { x: 0, y: 0, ready: false };
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    let reduced = Boolean(mq?.matches);
    const memo = new WeakMap<HTMLElement, Memo>();
    const memoOf = (el: HTMLElement): Memo => { let m = memo.get(el); if (!m) { m = {}; memo.set(el, m); } return m; };
    const put = (el: HTMLElement | null | undefined, x: number, y: number) => { if (!el) return; const m = memoOf(el), v = `${x}px ${y}px`; if (m.tr !== v) { m.tr = v; el.style.translate = v; } };
    const setDim = (el: HTMLElement | null | undefined, k: "w" | "h", n: number) => { if (!el) return; const r = Math.round(n); let d = dimsRef.current.get(el); if (d && d[k] === r) return; if (!d) { d = {}; dimsRef.current.set(el, d); } d[k] = r; el.style[k === "w" ? "width" : "height"] = `${r}px`; };
    const setVisible = (el: HTMLElement | null | undefined, on: boolean) => { if (!el) return; const m = memoOf(el), v = on ? "" : "hidden"; if (m.vis !== v) { m.vis = v; el.style.visibility = v; } };
    const setData = (el: HTMLElement | null | undefined, key: "kind" | "edge" | "side" | "arrow", value: string) => { if (!el) return; const m = memoOf(el), k = `data:${key}`; if (m[k] !== value) { m[k] = value; if (value) el.dataset[key] = value; else delete el.dataset[key]; } };
    const setVar = (el: HTMLElement | null | undefined, name: string, value: string) => { if (!el) return; const m = memoOf(el), k = `var:${name}`; if (m[k] !== value) { m[k] = value; if (value) el.style.setProperty(name, value); else el.style.removeProperty(name); } };
    const setZIndex = (el: HTMLElement | null | undefined, z: number) => { if (!el) return; const m = memoOf(el), v = String(z); if (m.z !== v) { m.z = v; el.style.zIndex = v; } };
    const clearResizeTimer = () => { if (resizeTimer !== null) { window.clearTimeout(resizeTimer); resizeTimer = null; } };
    const clearHideTimer = () => { if (hideTimer !== null) { window.clearTimeout(hideTimer); hideTimer = null; } };
    const hideAll = () => {
      clearHideTimer();
      for (const el of refs.marks.current ?? []) setVisible(el, false);
      for (const el of refs.pins.current ?? []) setVisible(el, false);
      setVisible(refs.card.current, false); setVisible(refs.dock.current, false); setVisible(refs.scan.current, false);
      at.ready = false; dkAt.ready = false; dkMoving = false; last = 0; lastSize.ready = false; lastDockSide = undefined; clearResizeTimer();
      if (lastVisSig !== "hidden") { lastVisSig = "hidden"; lastGeoSig = ""; emitHitDirty(); }
    };
    const scheduleHide = () => { if (hideTimer === null && !stopped) hideTimer = window.setTimeout(() => { hideTimer = null; if (!stopped) hideAll(); }, OFFSCREEN_GRACE_MS); };

    const schedule = () => { if (!stopped && !document.hidden && !raf) raf = requestAnimationFrame(frame); };
    const onTransition = (e?: Event) => { const n = performance.now(); settleUntil = Math.max(settleUntil, n + 620); wrapMovingUntil = e?.type === "transitionend" ? 0 : Math.max(wrapMovingUntil, n + 620); schedule(); };
    const refreshSlotVis = () => {
      const memeOn = Boolean(boundSlot?.closest('[data-meme-active="true"]'));
      slotVisOk = isElementVisible(boundSlot) && (!boundTb || memeOn || isElementVisible(boundTb));
    };
    const mo = new MutationObserver(() => { refreshSlotVis(); schedule(); });
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver((entries) => {
      for (const e of entries) {
        if (e.target === boundLayer) layerOffset = null;
        else if (e.target === watchedCard) { const bh = e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height; cardH = bh > 0 ? bh : cardH; cardHDirty = bh <= 0; }
        else if (e.target === boundSlot) { slotW = e.contentRect.width > 8 ? e.contentRect.width : slotW; slotHasBox = e.contentRect.width >= 1 && e.contentRect.height >= 1; }
      }
      schedule();
    }) : null;
    const syncObservers = (layerEl: Element | null, cardEl: Element | null, forceQuery = false) => {
      if (layerEl !== boundLayer) {
        if (boundLayer) ro?.unobserve(boundLayer);
        boundLayer = layerEl; layerOffset = null;
        layerInPortal = Boolean(layerEl?.closest("#forma-desktop-host") && !layerEl.closest(".wd-stage"));
        if (boundLayer) ro?.observe(boundLayer);
      }
      const cardChanged = cardEl !== watchedCard;
      if (cardChanged) { if (watchedCard) ro?.unobserve(watchedCard); watchedCard = cardEl; cardHDirty = true; if (cardEl) ro?.observe(cardEl); }
      if (!forceQuery && !cardChanged && boundSlot?.isConnected && (!boundTb || boundTb.isConnected)) return;
      const slot = document.querySelector<HTMLElement>(ORB_SEL);
      const tbEl = slot?.querySelector<HTMLElement>(".trait-body") ?? null;
      const wrapEl = slot?.closest<HTMLElement>('[style*="translate3d"]') ?? slot?.parentElement?.parentElement ?? null;
      if (wrapEl !== boundWrap) {
        boundWrap?.removeEventListener("transitionstart", onTransition); boundWrap?.removeEventListener("transitionend", onTransition);
        boundWrap = wrapEl;
        boundWrap?.addEventListener("transitionstart", onTransition, { passive: true }); boundWrap?.addEventListener("transitionend", onTransition, { passive: true });
      }
      if (cardChanged || slot !== boundSlot || tbEl !== boundTb || wrapEl !== boundWrap) {
        if (boundSlot) ro?.unobserve(boundSlot);
        boundSlot = slot; boundTb = tbEl; mo.disconnect();
        if (boundSlot) {
          ro?.observe(boundSlot);
          const sr = boundSlot.getBoundingClientRect();
          slotW = sr.width > 8 ? sr.width : slotW; slotHasBox = sr.width >= 1 && sr.height >= 1;
          mo.observe(boundSlot, { attributes: true, attributeFilter: ["style", "class"] });
        } else slotHasBox = false;
        if (boundTb) mo.observe(boundTb, { attributes: true, attributeFilter: ["style"] });
        if (boundWrap) mo.observe(boundWrap, { attributes: true, attributeFilter: ["style"] });
        if (watchedCard) mo.observe(watchedCard, { attributes: true, attributeFilter: ["data-has-canvas"] });
      }
      refreshSlotVis();
    };
    const noteWinSize = (W: Box, hasRelMarks: boolean) => {
      if (!lastSize.ready) { lastSize.w = W.w; lastSize.h = W.h; lastSize.ready = true; return; }
      if (Math.abs(W.w - lastSize.w) <= 1 && Math.abs(W.h - lastSize.h) <= 1) return;
      lastSize.w = W.w; lastSize.h = W.h;
      if (!hasRelMarks) return;
      clearResizeTimer();
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null; if (stopped || document.hidden) return;
        const rect = { x: W.x, y: W.y, w: W.w, h: W.h };
        live.current.onRelBoundsResize?.(rect);
        window.dispatchEvent(new CustomEvent(REAL_BOUNDS_RESIZE_EVENT, { detail: { windowId, ...rect } }));
      }, RESIZE_REFRESH_DEBOUNCE_MS);
    };

    const frame = (now: number) => {
      raf = 0;
      if (stopped || document.hidden) return;
      const win = linkWindowById(windowId), layer = refs.layer.current;
      if (!layer) { hideAll(); return; }
      if (!win || win.kind !== "real") { scheduleHide(); return; }
      const card = refs.card.current;
      syncObservers(layer, card);

      // Phase 1 — READ ONLY (cached DOM refs & ResizeObserver rects).
      if (!layerOffset) { const lr = layer.getBoundingClientRect(); layerOffset = { left: lr.left, top: lr.top }; }
      const L = layerOffset;
      const rawW: Box = { x: win.rect.x, y: win.rect.y, w: win.rect.w, h: win.rect.h };
      const W = clipBoxToScreen(rawW, screen); if (!W) { scheduleHide(); return; }
      clearHideTimer();
      const dt = last ? Math.min(64, Math.max(0, now - last)) : 16;
      if (card && cardHDirty) { cardH = card.offsetHeight; cardHDirty = false; }
      else if (!card) cardH = 0;
      const { marks: list, sel: s } = live.current;
      noteWinSize(win.rawRect ?? rawW, list.some((m) => Boolean(m && m.anchor !== "win" && m.relBox)));
      const headOffset = realHeadOffset(win.app);
      const layouts = buildRealMarkLayouts(list, W, headOffset, win.rawRect);
      const placedPins = deoverlapPins(layouts, W, headOffset);
      const activePins = placedPins.filter((p): p is { x: number; y: number } => p !== null);
      const activeMarks = layouts.flatMap((l, i) => (l?.mark && !list[i]?.stale ? [l.mark] : []));
      const selLayout = layouts[s], selPin = placedPins[s];
      const anchor: Box = !selLayout || selLayout.kind === "win" || (!selLayout.mark && !selPin)
        ? { x: W.x, y: W.y + headOffset, w: W.w, h: 44 }
        : selLayout.mark ?? { x: selPin!.x, y: selPin!.y, w: PIN, h: PIN };
      const liveTrait = readStableRealTraitBox(boundSlot, slotW, zoom, slotVisOk, slotHasBox, now < wrapMovingUntil), dockScale = bubbleScaleForZoom(zoom);
      const nbDrawing = document.documentElement.dataset.formaNotebookDrawing === "true" || isTraitMemeActive();
      if (liveTrait) lastTraitRef.current = liveTrait;
      else if (!nbDrawing) lastTraitRef.current = null;
      const traitBox = liveTrait ?? (nbDrawing ? lastTraitRef.current : null);
      const dock = dockPlace(W, screen, traitBox, dockScale, headClearanceExtra(traitBox ? traitBox.h / 2 : 28 * zoom), headOffset, lastDockSide);
      lastDockSide = inferDockSide(dock, traitBox);
      const cardWidth = card?.dataset.hasCanvas === "true" ? CARD_CANVAS_W : CARD_W;
      const place = card ? cardPlace(W, anchor, cardH, dock, screen, activePins, { trait: traitBox, dockScale, headOffset, marks: activeMarks, cardWidth }) : null;
      const kc = smoothAlpha(dt, 18);
      if (!dkAt.ready || Math.abs(dock.x - dkAt.x) >= 1.0 || Math.abs(dock.y - dkAt.y) >= 1.0) dkMoving = true;
      const dkFar = Math.abs(dock.x - dkAt.x) > 520 || Math.abs(dock.y - dkAt.y) > 520;
      if (!dkAt.ready || dkFar || reduced) { dkAt.x = dock.x; dkAt.y = dock.y; dkAt.ready = true; dkMoving = false; }
      else if (dkMoving) { dkAt.x += (dock.x - dkAt.x) * kc; dkAt.y += (dock.y - dkAt.y) * kc; if (Math.abs(dock.x - dkAt.x) <= 0.35 && Math.abs(dock.y - dkAt.y) <= 0.35) { dkAt.x = dock.x; dkAt.y = dock.y; dkMoving = false; } }
      let settling = dkMoving;
      if (card && place) {
        const far = Math.abs(place.x - at.x) > 500 || Math.abs(place.y - at.y) > 500;
        if (!at.ready || far || reduced || card.dataset.side !== place.side) { at.x = place.x; at.y = place.y; at.ready = true; }
        else { at.x += (place.x - at.x) * kc; at.y += (place.y - at.y) * kc; }
        const cardSettling = Math.abs(place.x - at.x) > 0.35 || Math.abs(place.y - at.y) > 0.35;
        if (!cardSettling) { at.x = place.x; at.y = place.y; }
        settling = settling || cardSettling;
      }
      const z = realZLayers(layerInPortal, win.z);

      // Phase 2 — WRITE ONLY.
      const markEls = refs.marks.current, pinEls = refs.pins.current;
      let visPins = 0;
      for (let i = 0; i < layouts.length; i++) {
        const layout = layouts[i], mk = markEls?.[i], pin = pinEls?.[i], pp = placedPins[i];
        setZIndex(mk, z.mark); setZIndex(pin, z.pin);
        if (!layout) { setVisible(mk, false); setVisible(pin, false); continue; }
        if (mk) {
          setData(mk, "kind", layout.kind);
          if (layout.mark) { put(mk, layout.mark.x - L.left, layout.mark.y - L.top); setDim(mk, "w", layout.mark.w); setDim(mk, "h", layout.mark.h); setVisible(mk, true); }
          else setVisible(mk, false);
        }
        if (pin) {
          if (!pp) setVisible(pin, false);
          else { visPins += 1; put(pin, pp.x - L.left, pp.y - L.top); setData(pin, "edge", layout.edge ?? ""); setVisible(pin, true); }
        }
      }
      const dk = refs.dock.current;
      if (dk) { setZIndex(dk, z.dock); put(dk, dkAt.x - L.left, dkAt.y - L.top); setDim(dk, "w", dock.w); setVisible(dk, true); }
      const sc = refs.scan.current;
      if (sc) { setZIndex(sc, z.mark); put(sc, W.x - L.left, W.y + headOffset - L.top); setDim(sc, "w", W.w); setVar(sc, "--rp-h", `${Math.max(0, W.h - headOffset - 10)}px`); setVisible(sc, true); }
      if (card && place) {
        setZIndex(card, z.card); put(card, at.x - L.left, at.y - L.top); setDim(card, "w", place.w); setData(card, "side", place.side);
        if (place.arrow === null) { setVar(card, "--rp-arrow", ""); setData(card, "arrow", ""); }
        else { const ao = arrowOffset(anchor, at.y, cardH); setVar(card, "--rp-arrow", ao === null ? "" : `${ao}px`); setData(card, "arrow", ao === null ? "off" : ""); }
        setVisible(card, true);
      }
      const visSig = `${visPins}:${dk ? 1 : 0}:${card && place ? 1 : 0}`;
      const geoSig = `${visSig}:${dk ? `${Math.round(dkAt.x / 2)},${Math.round(dkAt.y / 2)}` : "x"}:${card && place ? `${Math.round(at.x / 2)},${Math.round(at.y / 2)},${Math.round(cardH / 4)}` : "x"}`;
      const visChanged = visSig !== lastVisSig, settledMoved = !settling && geoSig !== lastGeoSig;
      lastVisSig = visSig; if (!settling) lastGeoSig = geoSig;
      if (visChanged || settledMoved || (wasSettling && !settling) || (settling && now - dirtyMoveAt >= HIT_DIRTY_MOVE_MS)) { dirtyMoveAt = now; emitHitDirty(); }
      wasSettling = settling;
      if (settling || now < settleUntil) { last = now; schedule(); } else last = 0;
    };

    const onResize = () => {
      layerOffset = null; screen = { vw: window.innerWidth, vh: window.innerHeight, bottom: window.innerHeight - 12 };
      settleUntil = Math.max(settleUntil, performance.now() + 240); schedule();
    };
    const onZoom = (e: Event) => { const d = (e as CustomEvent<number>).detail; zoom = typeof d === "number" && Number.isFinite(d) && d > 0 ? d : readZoom(); settleUntil = Math.max(settleUntil, performance.now() + 300); schedule(); };
    const onReduced = (e: MediaQueryListEvent) => { reduced = e.matches; schedule(); };
    const onVisibility = () => { last = 0; dirtyMoveAt = 0; clearHideTimer(); if (document.hidden) { cancelAnimationFrame(raf); raf = 0; clearResizeTimer(); return; } settleUntil = Math.max(settleUntil, performance.now() + 400); wake(); };
    const onTargets = () => { settleUntil = Math.max(settleUntil, performance.now() + 240); schedule(); };
    const onHandoffDone = () => { settleUntil = Math.max(settleUntil, performance.now() + 400); schedule(); };
    const offTargets = subscribeWindowTargets(onTargets), offOutfit = subscribeTraitOutfit(onTargets);
    window.addEventListener("resize", onResize); window.addEventListener(AVATAR_ZOOM_EVENT, onZoom);
    window.addEventListener("forma:draw-handoff-done", onHandoffDone);
    document.addEventListener("visibilitychange", onVisibility); mq?.addEventListener?.("change", onReduced);
    const wake = () => { settleUntil = Math.max(settleUntil, performance.now() + 400); cardHDirty = true; syncObservers(refs.layer.current, refs.card.current, true); schedule(); };
    wakeRef.current = wake; wake();
    return () => {
      stopped = true; cancelAnimationFrame(raf); clearResizeTimer(); clearHideTimer(); wakeRef.current = () => {}; lastTraitRef.current = null;
      offTargets(); offOutfit(); ro?.disconnect(); mo.disconnect();
      if (boundWrap) { boundWrap.removeEventListener("transitionstart", onTransition); boundWrap.removeEventListener("transitionend", onTransition); }
      window.removeEventListener("resize", onResize); window.removeEventListener(AVATAR_ZOOM_EVENT, onZoom);
      window.removeEventListener("forma:draw-handoff-done", onHandoffDone);
      document.removeEventListener("visibilitychange", onVisibility); mq?.removeEventListener?.("change", onReduced);
      emitHitDirty();
    };
  }, [windowId, refs, enabled]);

  useEffect(() => { if (enabled) wakeRef.current(); }, [marks, sel, enabled, syncKey]);
}

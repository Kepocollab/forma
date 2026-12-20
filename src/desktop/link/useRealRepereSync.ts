/** Positions repères on a REAL macOS window (no DOM element): follows the OS rect published
 *  by the native window registry and pins marks to Accessibility block boxes. Shares the pure
 *  geometry rules of DOM windows so cards, dock and pins stay on-screen and inside the frame. */
import { useEffect, useRef } from "react";
import { subscribeTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { AVATAR_ZOOM_EVENT, bubbleScaleForZoom, readZoom } from "@/components/companion/trait/avatarZoom";
import { headClearanceExtra } from "@/components/companion/trait/traitBounds";
import { readCompanionBox } from "@/openui/components/outils/cadre/traitHandoff";
import { arrowOffset, cardPlace, clipBoxToScreen, dockPlace, HEAD, markKind, markLayout, PIN, type Box, type MarkLayout } from "./repereGeometry";
import { deoverlapPins, readVisibleTraitBox, smoothAlpha } from "./repereSyncMath";
import type { LiveMark } from "./useReperes";
import type { SyncRefs } from "./useRepereSync";
import { linkWindowById, subscribeWindowTargets } from "./windowTargets";

export const HIT_DIRTY_EVENT = "forma:hit-regions-dirty";
export const REAL_BOUNDS_RESIZE_EVENT = "forma:real-bounds-resize";
const ORB_SEL = '[data-testid="desktop-companion-orb"]';
const RESIZE_REFRESH_DEBOUNCE_MS = 200, HIT_DIRTY_MOVE_MS = 180;
const REAL_FIELD_ROLES = new Set([
  "AXTextField", "AXSearchField", "AXComboBox", "AXPopUpButton", "AXMenuButton", "AXButton",
  "AXCheckBox", "AXRadioButton", "AXSlider", "AXIncrementor", "AXColorWell", "AXImage",
  "AXDisclosureTriangle", "AXTabButton", "AXToggleButton", "AXSwitch", "AXDateField", "AXTimeField",
]);
const BROWSER_RE = /\b(?:chrome|chromium|safari|arc|firefox|brave|edge|opera|vivaldi)\b/i;
const TOOLBAR_RE = /\b(?:textedit|pages|word|slack|discord|notion|linear|figma|vs\s*code|code|notes|mail)\b/i;

type Memo = Record<string, string>;
export interface RealZLayers { readonly mark: number; readonly pin: number; readonly card: number; readonly dock: number }

/** AX controls/media use element frames; split `AXTextArea` lines stay `"line"` / `"zone"`. */
export function isRealFieldRole(role?: string): boolean { return typeof role === "string" && REAL_FIELD_ROLES.has(role); }
export function markRoleOf(mark: LiveMark): string | undefined {
  const rec: { readonly role?: unknown } = mark;
  return typeof rec.role === "string" ? rec.role : undefined;
}
/** Chrome-height floor per macOS app class (never a dead value below `HEAD = 42`). */
export function realHeadOffset(app?: string): number {
  if (!app) return HEAD;
  if (BROWSER_RE.test(app)) return 88;
  if (TOOLBAR_RE.test(app)) return 56;
  if (/\bfinder\b/i.test(app)) return 52;
  return HEAD;
}
/** Translates a window-relative AX block, clipping X cleanly and rejecting off-window X spans. */
export function clipRealBlock(rel: Box, W: Box): Box | null {
  if (!Number.isFinite(rel.x) || !Number.isFinite(rel.y) || !Number.isFinite(rel.w) || !Number.isFinite(rel.h)) return null;
  if (rel.w <= 0 || rel.h <= 0 || W.w <= 4 || W.h <= 4) return null;
  const rawX = W.x + rel.x, rawY = W.y + rel.y;
  if (rawX + rel.w <= W.x + 2 || rawX >= W.x + W.w - 2) return null;
  const x0 = Math.max(W.x + 2, rawX), x1 = Math.min(W.x + W.w - 2, rawX + rel.w);
  const w = x1 - x0;
  return w > 0 ? { x: x0, y: rawY, w, h: rel.h } : null;
}
/** Layer stack: portaled overlay uses unified `140..143` band above `wd-stage` (`z:60`). */
export function realZLayers(inPortal: boolean, winZ: number): RealZLayers {
  return inPortal ? { mark: 140, pin: 141, card: 142, dock: 143 } : { mark: winZ + 1, pin: winZ + 2, card: winZ + 3, dock: winZ + 4 };
}
/** Reads the live desktop Trait box from cached DOM refs & visibility flag (no per-frame style storm). */
function isElementVisible(el: HTMLElement | null): boolean {
  if (!el || !el.isConnected) return false;
  if (typeof getComputedStyle !== "function") return true;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
}
function readRealTraitBox(zoom: number, slotVisOk: boolean, slotHasBox: boolean): Box | null {
  if (!slotVisOk || !slotHasBox) return null;
  const cb = readCompanionBox();
  if (cb && cb.w > 8 && cb.h > 8) return { x: cb.x, y: cb.y, w: cb.w, h: cb.h };
  return readVisibleTraitBox(zoom);
}
function emitHitDirty(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(HIT_DIRTY_EVENT));
}

export function useRealRepereSync(windowId: string, marks: readonly LiveMark[], sel: number, refs: SyncRefs, enabled = true, onRelBoundsResize?: (rect: Box) => void, syncKey = 0): void {
  const live = useRef({ marks, sel, onRelBoundsResize });
  live.current = { marks, sel, onRelBoundsResize };
  const wakeRef = useRef<() => void>(() => {});
  const lastTraitRef = useRef<Box | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let raf = 0, last = 0, stopped = false, wasSettling = false, dirtyMoveAt = 0;
    let settleUntil = performance.now() + 1600, resizeTimer: number | null = null;
    let zoom = readZoom(), boundLayer: Element | null = null, boundSlot: HTMLElement | null = null, boundTb: HTMLElement | null = null, boundWrap: HTMLElement | null = null, watchedCard: Element | null = null;
    let layerOffset: { left: number; top: number } | null = null, layerInPortal = false;
    let cardH = 0, cardHDirty = true, slotVisOk = false, slotHasBox = false;
    let screen = { vw: window.innerWidth, vh: window.innerHeight, bottom: window.innerHeight - 12 };
    let lastVisSig = "", lastGeoSig = "";
    const lastSize = { w: 0, h: 0, ready: false };
    const at = { x: 0, y: 0, ready: false }, dkAt = { x: 0, y: 0, ready: false };
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    let reduced = Boolean(mq?.matches);
    const memo = new WeakMap<HTMLElement, Memo>();
    const memoOf = (el: HTMLElement): Memo => { let m = memo.get(el); if (!m) { m = {}; memo.set(el, m); } return m; };
    const put = (el: HTMLElement | null | undefined, x: number, y: number) => { if (!el) return; const m = memoOf(el), v = `${x}px ${y}px`; if (m.tr !== v) { m.tr = v; el.style.translate = v; } };
    const setDim = (el: HTMLElement | null | undefined, k: "w" | "h", n: number) => { if (!el) return; const m = memoOf(el), v = `${n}px`; if (m[k] !== v) { m[k] = v; el.style[k === "w" ? "width" : "height"] = v; } };
    const setVisible = (el: HTMLElement | null | undefined, on: boolean) => { if (!el) return; const m = memoOf(el), v = on ? "" : "hidden"; if (m.vis !== v) { m.vis = v; el.style.visibility = v; } };
    const setData = (el: HTMLElement | null | undefined, key: "kind" | "edge" | "side" | "arrow", value: string) => { if (!el) return; const m = memoOf(el), k = `data:${key}`; if (m[k] !== value) { m[k] = value; if (value) el.dataset[key] = value; else delete el.dataset[key]; } };
    const setVar = (el: HTMLElement | null | undefined, name: string, value: string) => { if (!el) return; const m = memoOf(el), k = `var:${name}`; if (m[k] !== value) { m[k] = value; if (value) el.style.setProperty(name, value); else el.style.removeProperty(name); } };
    const setZIndex = (el: HTMLElement | null | undefined, z: number) => { if (!el) return; const m = memoOf(el), v = String(z); if (m.z !== v) { m.z = v; el.style.zIndex = v; } };
    const clearResizeTimer = () => { if (resizeTimer !== null) { window.clearTimeout(resizeTimer); resizeTimer = null; } };
    const hideAll = () => {
      for (const el of refs.marks.current ?? []) setVisible(el, false);
      for (const el of refs.pins.current ?? []) setVisible(el, false);
      setVisible(refs.card.current, false); setVisible(refs.dock.current, false); setVisible(refs.scan.current, false);
      at.ready = false; dkAt.ready = false; last = 0; lastSize.ready = false; clearResizeTimer();
      if (lastVisSig !== "hidden") { lastVisSig = "hidden"; lastGeoSig = ""; emitHitDirty(); }
    };

    const schedule = () => { if (!stopped && !document.hidden && !raf) raf = requestAnimationFrame(frame); };
    const onTransition = () => { settleUntil = Math.max(settleUntil, performance.now() + 620); schedule(); };
    const refreshSlotVis = () => { slotVisOk = isElementVisible(boundSlot) && (!boundTb || isElementVisible(boundTb)); };
    const mo = new MutationObserver(() => { refreshSlotVis(); schedule(); });
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver((entries) => {
      for (const e of entries) {
        if (e.target === boundLayer) layerOffset = null;
        else if (e.target === watchedCard) { const bh = e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height; cardH = bh > 0 ? bh : cardH; cardHDirty = bh <= 0; }
        else if (e.target === boundSlot) slotHasBox = e.contentRect.width >= 1 && e.contentRect.height >= 1;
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
      if (cardEl !== watchedCard) { if (watchedCard) ro?.unobserve(watchedCard); watchedCard = cardEl; cardHDirty = true; if (cardEl) ro?.observe(cardEl); }
      if (!forceQuery && boundSlot?.isConnected && (!boundTb || boundTb.isConnected)) return;
      const slot = document.querySelector<HTMLElement>(ORB_SEL);
      const tbEl = slot?.querySelector<HTMLElement>(".trait-body") ?? null;
      const wrapEl = slot?.closest<HTMLElement>('[style*="translate3d"]') ?? slot?.parentElement?.parentElement ?? null;
      if (wrapEl !== boundWrap) {
        boundWrap?.removeEventListener("transitionstart", onTransition); boundWrap?.removeEventListener("transitionend", onTransition);
        boundWrap = wrapEl;
        boundWrap?.addEventListener("transitionstart", onTransition, { passive: true }); boundWrap?.addEventListener("transitionend", onTransition, { passive: true });
      }
      if (slot !== boundSlot || tbEl !== boundTb || wrapEl !== boundWrap) {
        if (boundSlot) ro?.unobserve(boundSlot);
        boundSlot = slot; boundTb = tbEl; mo.disconnect();
        if (boundSlot) {
          ro?.observe(boundSlot);
          const sr = boundSlot.getBoundingClientRect();
          slotHasBox = sr.width >= 1 && sr.height >= 1;
          mo.observe(boundSlot, { attributes: true, attributeFilter: ["style", "class"] });
        } else slotHasBox = false;
        if (boundTb) mo.observe(boundTb, { attributes: true, attributeFilter: ["style"] });
        if (boundWrap) mo.observe(boundWrap, { attributes: true, attributeFilter: ["style"] });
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
      if (!win || win.kind !== "real" || !layer) { hideAll(); return; }
      const card = refs.card.current;
      syncObservers(layer, card);

      // Phase 1 — READ ONLY (cached DOM refs & ResizeObserver rects).
      if (!layerOffset) { const lr = layer.getBoundingClientRect(); layerOffset = { left: lr.left, top: lr.top }; }
      const L = layerOffset;
      const rawW: Box = { x: win.rect.x, y: win.rect.y, w: win.rect.w, h: win.rect.h };
      const W = clipBoxToScreen(rawW, screen); if (!W) { hideAll(); return; }
      const dt = last ? Math.min(64, Math.max(0, now - last)) : 16;
      if (card && cardHDirty) { cardH = card.offsetHeight; cardHDirty = false; }
      else if (!card) cardH = 0;
      const { marks: list, sel: s } = live.current;
      noteWinSize(W, list.some((m) => Boolean(m && m.anchor !== "win" && m.relBox)));
      const headOffset = realHeadOffset(win.app);
      const layouts: (MarkLayout | null)[] = [];
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (!m) { layouts.push(null); continue; }
        if (m.anchor === "win" || !m.relBox) { layouts.push(markLayout("win", W, W, headOffset)); continue; }
        const clipped = clipRealBlock(m.relBox, W);
        if (!clipped) { layouts.push(null); continue; }
        layouts.push(markLayout(markKind(false, clipped, W, isRealFieldRole(markRoleOf(m))), clipped, W, headOffset));
      }
      const placedPins = deoverlapPins(layouts, W, headOffset);
      const activePins = placedPins.filter((p): p is { x: number; y: number } => p !== null);
      const activeMarks = layouts.flatMap((l, i) => (l?.mark && !list[i]?.stale ? [l.mark] : []));
      const selLayout = layouts[s], selPin = placedPins[s];
      const anchor: Box = !selLayout || selLayout.kind === "win" || (!selLayout.mark && !selPin)
        ? { x: W.x, y: W.y + 22, w: W.w, h: 44 }
        : selLayout.mark ?? { x: selPin!.x, y: selPin!.y, w: PIN, h: PIN };
      const liveTrait = readRealTraitBox(zoom, slotVisOk, slotHasBox), dockScale = bubbleScaleForZoom(zoom);
      const nbDrawing = document.documentElement.dataset.formaNotebookDrawing === "true";
      if (liveTrait) lastTraitRef.current = liveTrait;
      else if (!nbDrawing) lastTraitRef.current = null;
      const traitBox = liveTrait ?? (nbDrawing ? lastTraitRef.current : null);
      const dock = dockPlace(W, screen, traitBox, dockScale, headClearanceExtra(traitBox ? traitBox.h / 2 : 28 * zoom));
      const place = card ? cardPlace(W, anchor, cardH, dock, screen, activePins, { trait: traitBox, dockScale, headOffset, marks: activeMarks }) : null;
      const kc = smoothAlpha(dt, 18);
      const dkFar = Math.abs(dock.x - dkAt.x) > 520 || Math.abs(dock.y - dkAt.y) > 520;
      if (!dkAt.ready || dkFar || reduced) { dkAt.x = dock.x; dkAt.y = dock.y; dkAt.ready = true; }
      else { dkAt.x += (dock.x - dkAt.x) * kc; dkAt.y += (dock.y - dkAt.y) * kc; }
      const dockSettling = Math.abs(dock.x - dkAt.x) > 0.35 || Math.abs(dock.y - dkAt.y) > 0.35;
      if (!dockSettling) { dkAt.x = dock.x; dkAt.y = dock.y; }
      let settling = dockSettling;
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
      if (sc) { setZIndex(sc, z.mark); put(sc, W.x - L.left, W.y + 36 - L.top); setDim(sc, "w", W.w); setVar(sc, "--rp-h", `${Math.max(0, W.h - 46)}px`); setVisible(sc, true); }
      if (card && place) {
        setZIndex(card, z.card); put(card, at.x - L.left, at.y - L.top); setDim(card, "w", place.w); setData(card, "side", place.side);
        if (place.arrow === null) { setVar(card, "--rp-arrow", ""); setData(card, "arrow", ""); }
        else { const ao = arrowOffset(anchor, at.y, cardH); setVar(card, "--rp-arrow", ao === null ? "" : `${ao}px`); setData(card, "arrow", ao === null ? "off" : ""); }
        setVisible(card, true);
      }
      const visSig = `${visPins}:${dk ? 1 : 0}:${card && place ? 1 : 0}`;
      const geoSig = `${visSig}:${dk ? `${Math.round(dkAt.x / 2)},${Math.round(dkAt.y / 2)}` : "x"}:${card && place ? `${Math.round(at.x / 2)},${Math.round(at.y / 2)}` : "x"}`;
      const visChanged = visSig !== lastVisSig;
      const settledMoved = !settling && geoSig !== lastGeoSig;
      lastVisSig = visSig;
      if (!settling) lastGeoSig = geoSig;
      if (visChanged || settledMoved || (wasSettling && !settling) || (settling && now - dirtyMoveAt >= HIT_DIRTY_MOVE_MS)) {
        dirtyMoveAt = now;
        emitHitDirty();
      }
      wasSettling = settling;
      if (settling || now < settleUntil) { last = now; schedule(); }
      else last = 0;
    };

    const onMove = (e: PointerEvent) => { if (e.buttons !== 0 || performance.now() < settleUntil) schedule(); };
    const onResize = () => {
      layerOffset = null; screen = { vw: window.innerWidth, vh: window.innerHeight, bottom: window.innerHeight - 12 };
      settleUntil = Math.max(settleUntil, performance.now() + 240); schedule();
    };
    const onZoom = (e: Event) => { const d = (e as CustomEvent<number>).detail; zoom = typeof d === "number" && Number.isFinite(d) && d > 0 ? d : readZoom(); settleUntil = Math.max(settleUntil, performance.now() + 300); schedule(); };
    const onReduced = (e: MediaQueryListEvent) => { reduced = e.matches; schedule(); };
    const onVisibility = () => { last = 0; dirtyMoveAt = 0; if (document.hidden) { cancelAnimationFrame(raf); raf = 0; clearResizeTimer(); return; } settleUntil = Math.max(settleUntil, performance.now() + 400); wake(); };
    const onTargets = () => { settleUntil = Math.max(settleUntil, performance.now() + 240); schedule(); };
    const onHandoffDone = () => { settleUntil = Math.max(settleUntil, performance.now() + 400); schedule(); };
    const offTargets = subscribeWindowTargets(onTargets), offOutfit = subscribeTraitOutfit(onTargets);
    window.addEventListener("resize", onResize); window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { capture: true, passive: true }); window.addEventListener(AVATAR_ZOOM_EVENT, onZoom);
    window.addEventListener("forma:draw-handoff-done", onHandoffDone);
    document.addEventListener("visibilitychange", onVisibility); mq?.addEventListener?.("change", onReduced);
    const wake = () => { settleUntil = Math.max(settleUntil, performance.now() + 400); cardHDirty = true; syncObservers(refs.layer.current, refs.card.current, true); schedule(); };
    wakeRef.current = wake; wake();
    return () => {
      stopped = true; cancelAnimationFrame(raf); clearResizeTimer(); wakeRef.current = () => {}; lastTraitRef.current = null;
      offTargets(); offOutfit(); ro?.disconnect(); mo.disconnect();
      if (boundWrap) { boundWrap.removeEventListener("transitionstart", onTransition); boundWrap.removeEventListener("transitionend", onTransition); }
      window.removeEventListener("resize", onResize); window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove, { capture: true }); window.removeEventListener(AVATAR_ZOOM_EVENT, onZoom);
      window.removeEventListener("forma:draw-handoff-done", onHandoffDone);
      document.removeEventListener("visibilitychange", onVisibility); mq?.removeEventListener?.("change", onReduced);
      emitHitDirty();
    };
  }, [windowId, refs, enabled]);

  useEffect(() => { if (enabled) wakeRef.current(); }, [marks, sel, enabled, syncKey]);
}

/** Keeps the repères glued to their window (moves, scrolls, resizes, wobbles): marks and pins
 * follow their place, the bar follows Trait, the card glides with a soft spring. Every tick
 * reads the DOM first, then writes only changed values; the loop sleeps once settled. */
import { useEffect, useRef, type RefObject } from "react";
import { subscribeTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { AVATAR_ZOOM_EVENT, bubbleScaleForZoom, readZoom } from "@/components/companion/trait/avatarZoom";
import { headClearanceExtra, isNativeOverlay } from "@/components/companion/trait/traitBounds";
import { arrowOffset, CARD_CANVAS_W, CARD_W, cardPlace, clipBoxToScreen, dockPlace, inferDockSide, markKind, markLayout, type Box, type DockSide, type MarkLayout } from "./repereGeometry";
import { deoverlapPins, normalizeWheelDeltaY, readVisibleTraitBox, smoothAlpha, WHEEL_IDLE_RESET_MS } from "./repereSyncMath";
import { matchLiveBlocksBatch } from "./reperesScroll";
import type { LiveMark } from "./useReperes";
import { linkWindowById } from "./windowTargets";
export { matchLiveBlock } from "./reperesScroll";

const TASKBAR = 48;
const FIELD = "input, textarea, select, button, img";
const DRAGGING_SEL = '.wd-win[data-dragging="true"], .wd-win[data-resizing="true"], .wd-win[data-morphing="true"], .ft-win[data-dragging="true"], .ft-win[data-resizing="true"]';
const ORB_SEL = '[data-testid="desktop-companion-orb"]';

export interface SyncRefs {
  readonly layer: RefObject<HTMLDivElement | null>;
  readonly card: RefObject<HTMLDivElement | null>;
  readonly dock: RefObject<HTMLDivElement | null>;
  readonly scan: RefObject<HTMLSpanElement | null>;
  readonly marks: RefObject<(HTMLSpanElement | null)[]>;
  readonly pins: RefObject<(HTMLButtonElement | null)[]>;
}

const boxOf = (r: DOMRect): Box => ({ x: r.left, y: r.top, w: r.width, h: r.height });
const isDraggingWindow = () => document.querySelector(DRAGGING_SEL) !== null;
type Memo = Record<string, string>;

export function useRepereSync(windowId: string, marks: readonly LiveMark[], sel: number, refs: SyncRefs, enabled = true, syncKey = 0): void {
  const live = useRef({ marks, sel });
  const lastTraitRef = useRef<Box | null>(null), dimsRef = useRef(new WeakMap<HTMLElement, { w?: number; h?: number }>());
  live.current = { marks, sel };
  const scheduleRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return undefined;
    let raf = 0, last = 0, stopped = false, scrollBias: "up" | "down" = "up";
    let wheelDy = 0, wheelTimer: number | null = null, winH = 0, moving = false, transitionUntil = 0, dkMoving = false;
    let lastScrollY: string | null = null, lastList: readonly LiveMark[] | null = null, zoom = readZoom(), lastDockSide: DockSide | undefined = undefined;
    let boundRoot: Element | null = null, boundLayer: Element | null = null, boundSlot: Element | null = null, boundTb: Element | null = null, boundWrap: Element | null = null, watchedCard: Element | null = null;
    const at = { x: 0, y: 0, ready: false }, dkAt = { x: 0, y: 0, ready: false };
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    let reduced = Boolean(mq?.matches);
    const memo = new WeakMap<HTMLElement, Memo>();
    const smooth = new Map<number, { mx: number; my: number; px: number; py: number; mk: boolean }>();
    const memoOf = (el: HTMLElement): Memo => { let m = memo.get(el); if (!m) { m = {}; memo.set(el, m); } return m; };
    const clearWheelTimer = () => { if (wheelTimer !== null) { window.clearTimeout(wheelTimer); wheelTimer = null; } };
    const resetWheel = () => { clearWheelTimer(); wheelDy = 0; };

    const put = (el: HTMLElement | null | undefined, x: number, y: number) => { if (!el) return; const m = memoOf(el), v = `${x}px ${y}px`; if (m.tr !== v) { m.tr = v; el.style.translate = v; } };
    const setDim = (el: HTMLElement | null | undefined, key: "w" | "h", n: number) => { if (!el) return; const r = Math.round(n); let d = dimsRef.current.get(el); if (d && d[key] === r) return; if (!d) { d = {}; dimsRef.current.set(el, d); } d[key] = r; el.style[key === "w" ? "width" : "height"] = `${r}px`; };
    const setVisible = (el: HTMLElement | null | undefined, on: boolean) => { if (!el) return; const m = memoOf(el), v = on ? "" : "hidden"; if (m.vis !== v) { m.vis = v; el.style.visibility = v; } };
    const setData = (el: HTMLElement | null | undefined, key: "kind" | "edge" | "side" | "arrow", value: string) => {
      if (!el) return; const m = memoOf(el), k = `data:${key}`; if (m[k] === value) return; m[k] = value;
      if (value) el.dataset[key] = value; else delete el.dataset[key];
    };
    const setVar = (el: HTMLElement | null | undefined, name: string, value: string) => {
      if (!el) return; const m = memoOf(el), k = `var:${name}`; if (m[k] === value) return; m[k] = value;
      if (value) el.style.setProperty(name, value); else el.style.removeProperty(name);
    };
    const setZIndex = (el: HTMLElement | null | undefined, z: number) => { if (!el) return; const m = memoOf(el), v = String(z); if (m.z !== v) { m.z = v; el.style.zIndex = v; } };
    const hideAll = () => {
      for (const el of refs.marks.current ?? []) setVisible(el, false);
      for (const el of refs.pins.current ?? []) setVisible(el, false);
      setVisible(refs.card.current, false); setVisible(refs.dock.current, false); setVisible(refs.scan.current, false);
      at.ready = false; dkAt.ready = false; dkMoving = false; lastDockSide = undefined; last = 0;
    };

    const schedule = () => { if (!stopped && !raf) raf = requestAnimationFrame(frame); };
    const onScroll = () => schedule();
    const onTransition = () => { transitionUntil = performance.now() + 620; schedule(); };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || !boundRoot || !boundRoot.querySelector(".wd-ch-live-blocks")) return;
      if (e.target instanceof Element && boundRoot.querySelector(".wd-ch-live-wrap") && !e.target.closest(".wd-ch-live-wrap")) return;
      const limit = winH || boundRoot.clientHeight || 640;
      const dy = normalizeWheelDeltaY(e.deltaY, e.deltaMode, limit);
      if (dy === 0) return;
      scrollBias = dy > 0 ? "up" : "down";
      wheelDy = Math.max(-limit, Math.min(limit, wheelDy + dy));
      clearWheelTimer();
      wheelTimer = window.setTimeout(() => { wheelTimer = null; if (wheelDy !== 0) { wheelDy = 0; schedule(); } }, WHEEL_IDLE_RESET_MS);
      schedule();
    };
    const mo = new MutationObserver((records) => {
      for (const rec of records) if (rec.attributeName === "data-maximized" || rec.attributeName === "data-minimized") { transitionUntil = Math.max(transitionUntil, performance.now() + 360); break; }
      schedule();
    });
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    const syncObservers = (rootEl: Element | null, layerEl: Element | null, cardEl: Element | null) => {
      const slot = document.querySelector<HTMLElement>(ORB_SEL);
      const tbEl = slot?.querySelector<HTMLElement>(".trait-body") ?? null;
      const wrapEl = slot?.closest<HTMLElement>('[style*="translate3d"]') ?? slot?.parentElement?.parentElement ?? null;
      const changed = rootEl !== boundRoot || slot !== boundSlot || tbEl !== boundTb || wrapEl !== boundWrap || cardEl !== watchedCard;
      if (rootEl !== boundRoot) {
        if (boundRoot) { boundRoot.removeEventListener("scroll", onScroll, { capture: true }); boundRoot.removeEventListener("wheel", onWheel as EventListener); boundRoot.removeEventListener("transitionstart", onTransition); ro?.unobserve(boundRoot); }
        boundRoot = rootEl; lastScrollY = null; resetWheel();
        if (boundRoot) { boundRoot.addEventListener("scroll", onScroll, { capture: true, passive: true }); boundRoot.addEventListener("wheel", onWheel as EventListener, { passive: true }); boundRoot.addEventListener("transitionstart", onTransition, { passive: true }); ro?.observe(boundRoot); }
      }
      if (layerEl !== boundLayer) { if (boundLayer) ro?.unobserve(boundLayer); boundLayer = layerEl; if (boundLayer) ro?.observe(boundLayer); }
      if (cardEl !== watchedCard) { if (watchedCard) ro?.unobserve(watchedCard); watchedCard = cardEl; if (cardEl) ro?.observe(cardEl); }
      if (wrapEl !== boundWrap) {
        if (boundWrap) { boundWrap.removeEventListener("transitionstart", onTransition); boundWrap.removeEventListener("transitionend", onTransition); }
        boundWrap = wrapEl;
        if (boundWrap) { boundWrap.addEventListener("transitionstart", onTransition, { passive: true }); boundWrap.addEventListener("transitionend", onTransition, { passive: true }); }
      }
      if (changed) {
        boundSlot = slot; boundTb = tbEl; mo.disconnect();
        if (boundRoot) mo.observe(boundRoot, { attributes: true, attributeFilter: ["style", "data-maximized", "data-minimized", "class", "data-scroll-y"], childList: true, subtree: true });
        if (boundSlot) mo.observe(boundSlot, { attributes: true });
        if (boundTb) mo.observe(boundTb, { attributes: true, attributeFilter: ["style"] });
        if (boundWrap) mo.observe(boundWrap, { attributes: true, attributeFilter: ["style"] });
        if (watchedCard) mo.observe(watchedCard, { attributes: true, attributeFilter: ["data-has-canvas"] });
      }
    };

    const frame = (now: number) => {
      raf = 0; moving = false;
      if (stopped) return;
      const win = linkWindowById(windowId), layer = refs.layer.current, rootEl = win?.el ?? null;
      if (!win || !rootEl || !layer || !rootEl.isConnected || rootEl.dataset.minimized === "true") { hideAll(); return; }
      const card = refs.card.current;
      syncObservers(rootEl, layer, card);

      // Phase 1 — READ ONLY: every layout measurement before any style or dataset write.
      const L = layer.getBoundingClientRect(), rawW = boxOf(rootEl.getBoundingClientRect());
      const hasWebTaskbar = rootEl !== null && !isNativeOverlay();
      const screen = { vw: window.innerWidth, vh: window.innerHeight, bottom: window.innerHeight - (hasWebTaskbar ? TASKBAR : 0) };
      const W = clipBoxToScreen(rawW, screen); if (!W) { hideAll(); return; }
      winH = rawW.h;
      const dt = last ? Math.min(64, Math.max(0, now - last)) : 16, k = smoothAlpha(dt, 26);
      const cardH = card ? card.offsetHeight : 0;
      const { marks: list, sel: s } = live.current;
      const liveBlocks = Array.from(rootEl.querySelectorAll("[data-link-block]"));
      const hasLiveBlocks = liveBlocks.length > 0;
      const liveLayerEl = rootEl.querySelector(".wd-ch-live-blocks");
      const scrollAttr = liveLayerEl ? liveLayerEl.getAttribute("data-scroll-y") : null;
      const contentEl = liveLayerEl ?? rootEl.querySelector(".wd-ch-viewport, .ft-body, .wd-body");
      const contentHead = contentEl ? Math.max(42, Math.round(contentEl.getBoundingClientRect().top - W.y)) : 42;
      if (!liveLayerEl) { lastScrollY = null; resetWheel(); }
      else if (scrollAttr !== null && scrollAttr !== lastScrollY) { lastScrollY = scrollAttr; resetWheel(); }
      if (list !== lastList) { lastList = list; smooth.clear(); scrollBias = "up"; resetWheel(); }

      const matchedList = hasLiveBlocks
        ? matchLiveBlocksBatch(liveBlocks, list.map((m) => (m && m.anchor !== "win" && m.anchorText ? { anchorText: m.anchorText, hintX: m.anchorRatioX, hintY: m.anchorRatioY, stale: m.stale } : null)), rawW, wheelDy)
        : null;
      const layouts: (MarkLayout | null)[] = [];
      let anchor: Box = { x: W.x, y: W.y + contentHead, w: W.w, h: 44 };
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (!m) { layouts.push(null); continue; }
        let el: Element | null = null, parked: Box | null = null, matched: Element | null = null;
        if (m.anchor === "win") el = rootEl;
        else if (hasLiveBlocks && m.anchorText) {
          matched = matchedList?.[i] ?? null;
          if (matched) el = matched;
          else parked = { x: W.x + 24, y: scrollBias === "up" ? W.y - 40 : W.y + W.h + 40, w: Math.min(260, W.w - 48), h: 24 };
        } else if (m.el && m.el.isConnected) el = m.el;
        else { layouts.push(null); continue; }

        let layout: MarkLayout;
        if (parked) layout = markLayout("line", parked, W, contentHead);
        else {
          const target = el ?? rootEl, isWin = m.anchor === "win" || target === rootEl;
          const rawBox = boxOf(target.getBoundingClientRect());
          const kindAttr = target.getAttribute("data-link-kind");
          const field = target.matches(FIELD) || kindAttr === "field" || kindAttr === "media";
          const box = matched ? { ...rawBox, y: rawBox.y - wheelDy } : rawBox;
          layout = markLayout(markKind(isWin, box, W, field), box, W, contentHead);
        }
        const isLive = hasLiveBlocks && m.anchor !== "win" && Boolean(m.anchorText);
        if (!isLive || reduced || !layout.pin) smooth.delete(i);
        else {
          const rawMark = layout.mark, rawPin = layout.pin, prev = smooth.get(i);
          if (!prev || (rawMark !== null && !prev.mk)) smooth.set(i, { mx: rawMark ? rawMark.x : 0, my: rawMark ? rawMark.y : 0, px: rawPin.x, py: rawPin.y, mk: rawMark !== null });
          else {
            const tx = rawMark ? rawMark.x : prev.mx, ty = rawMark ? rawMark.y : prev.my;
            const dmx = tx - prev.mx, dmy = ty - prev.my, dpx = rawPin.x - prev.px, dpy = rawPin.y - prev.py;
            if ((rawMark !== null && Math.hypot(dmx, dmy) > 360) || Math.hypot(dpx, dpy) > 360) { prev.mx = tx; prev.my = ty; prev.px = rawPin.x; prev.py = rawPin.y; }
            else if (Math.abs(dmx) > 0.3 || Math.abs(dmy) > 0.3 || Math.abs(dpx) > 0.3 || Math.abs(dpy) > 0.3) { prev.mx += dmx * k; prev.my += dmy * k; prev.px += dpx * k; prev.py += dpy * k; moving = true; }
            else { prev.mx = tx; prev.my = ty; prev.px = rawPin.x; prev.py = rawPin.y; }
            prev.mk = rawMark !== null;
            if (rawMark && layout.mark) layout = { ...layout, mark: { ...layout.mark, x: prev.mx, y: prev.my } };
            layout = { ...layout, pin: { x: prev.px, y: prev.py } };
          }
        }
        layouts.push(layout);
        if (i === s) anchor = layout.kind === "win" || !layout.pin ? { x: W.x, y: W.y + contentHead, w: W.w, h: 44 } : layout.mark ?? { x: layout.pin.x, y: layout.pin.y, w: 22, h: 22 };
      }

      const placedPins = deoverlapPins(layouts, W, contentHead);
      const liveTrait = readVisibleTraitBox(zoom), drawing = document.documentElement.dataset.formaNotebookDrawing === "true";
      const traitBox = liveTrait ?? (drawing ? lastTraitRef.current : null), dockScale = bubbleScaleForZoom(zoom);
      if (liveTrait) lastTraitRef.current = liveTrait; else if (!drawing) lastTraitRef.current = null;
      const dock = dockPlace(W, screen, traitBox, dockScale, headClearanceExtra(traitBox ? traitBox.h / 2 : 28 * zoom), contentHead, lastDockSide);
      lastDockSide = inferDockSide(dock, traitBox);
      const activePins = placedPins.filter((p): p is { x: number; y: number } => p !== null);
      const activeMarks = layouts.flatMap((l, i) => (l?.mark && !list[i]?.stale && l.mark.w > 0 && l.mark.h > 0 ? [l.mark] : []));
      const cardWidth = card?.dataset.hasCanvas === "true" ? CARD_CANVAS_W : CARD_W;
      const place = card ? cardPlace(W, anchor, cardH, dock, screen, activePins, { trait: traitBox, dockScale, headOffset: contentHead, marks: activeMarks, cardWidth }) : null;
      const kc = 1 - Math.pow(1 - 0.2, dt / 16.7);
      if (!dkAt.ready || Math.abs(dock.x - dkAt.x) >= 1.0 || Math.abs(dock.y - dkAt.y) >= 1.0) dkMoving = true;
      const dkFar = Math.abs(dock.x - dkAt.x) > 520 || Math.abs(dock.y - dkAt.y) > 520;
      if (!dkAt.ready || dkFar || reduced) { dkAt.x = dock.x; dkAt.y = dock.y; dkAt.ready = true; dkMoving = false; }
      else if (dkMoving) { dkAt.x += (dock.x - dkAt.x) * kc; dkAt.y += (dock.y - dkAt.y) * kc; if (Math.abs(dock.x - dkAt.x) <= 0.35 && Math.abs(dock.y - dkAt.y) <= 0.35) { dkAt.x = dock.x; dkAt.y = dock.y; dkMoving = false; } }
      let settling = dkMoving;
      if (card && place) {
        const far = Math.abs(place.x - at.x) > 500 || Math.abs(place.y - at.y) > 500;
        if (!at.ready || far || reduced || card.dataset.side !== place.side) { at.x = place.x; at.y = place.y; at.ready = true; } else { at.x += (place.x - at.x) * kc; at.y += (place.y - at.y) * kc; }
        const cardSettling = Math.abs(place.x - at.x) > 0.35 || Math.abs(place.y - at.y) > 0.35;
        if (!cardSettling) { at.x = place.x; at.y = place.y; }
        settling = settling || cardSettling;
      }
      const inPortal = Boolean(layer.closest("#forma-desktop-host")) && !layer.closest(".wd-stage");
      const zMark = inPortal ? 140 : win.z + 1, zPin = inPortal ? 141 : win.z + 2, zCard = inPortal ? 142 : win.z + 2, zDock = inPortal ? 143 : win.z + 2;
      const draggingWin = isDraggingWindow() || now < transitionUntil;

      // Phase 2 — WRITE ONLY: apply what changed, never read geometry again.
      const markEls = refs.marks.current, pinEls = refs.pins.current;
      for (let i = 0; i < layouts.length; i++) {
        const layout = layouts[i], mk = markEls?.[i], pin = pinEls?.[i], pp = placedPins[i];
        setZIndex(mk, zMark); setZIndex(pin, zPin);
        if (!layout) { setVisible(mk, false); setVisible(pin, false); continue; }
        if (mk) {
          setData(mk, "kind", layout.kind);
          if (layout.mark) { put(mk, layout.mark.x - L.left, layout.mark.y - L.top); setDim(mk, "w", layout.mark.w); setDim(mk, "h", layout.mark.h); setVisible(mk, true); }
          else setVisible(mk, false);
        }
        if (pin) {
          if (!pp) setVisible(pin, false);
          else { put(pin, pp.x - L.left, pp.y - L.top); setData(pin, "edge", layout.edge ?? ""); setVisible(pin, true); }
        }
      }
      const dk = refs.dock.current;
      if (dk) { setZIndex(dk, zDock); put(dk, dkAt.x - L.left, dkAt.y - L.top); setDim(dk, "w", dock.w); setVisible(dk, true); }
      const sc = refs.scan.current;
      if (sc) { setZIndex(sc, zMark); put(sc, W.x - L.left, W.y + contentHead - L.top); setDim(sc, "w", W.w); setVar(sc, "--rp-h", `${Math.max(0, W.h - contentHead - 10)}px`); setVisible(sc, true); }
      if (card && place) {
        setZIndex(card, zCard); put(card, at.x - L.left, at.y - L.top); setDim(card, "w", place.w); setData(card, "side", place.side);
        if (place.arrow === null) { setVar(card, "--rp-arrow", ""); setData(card, "arrow", ""); }
        else { const ao = arrowOffset(anchor, at.y, cardH); setVar(card, "--rp-arrow", ao === null ? "" : `${ao}px`); setData(card, "arrow", ao === null ? "off" : ""); }
        setVisible(card, true);
      }
      last = now;
      if (settling || draggingWin || moving) schedule();
    };

    const onResize = () => schedule();
    const onZoom = (e: Event) => { const d = (e as CustomEvent<number>).detail; zoom = typeof d === "number" && Number.isFinite(d) && d > 0 ? d : readZoom(); schedule(); };
    const onReduced = (e: MediaQueryListEvent) => { reduced = e.matches; schedule(); };
    const offOutfit = subscribeTraitOutfit(schedule);
    window.addEventListener("resize", onResize); window.addEventListener(AVATAR_ZOOM_EVENT, onZoom); window.addEventListener("forma:draw-handoff-done", schedule);
    mq?.addEventListener?.("change", onReduced);
    const wake = () => { syncObservers(linkWindowById(windowId)?.el ?? null, refs.layer.current, refs.card.current); schedule(); };
    scheduleRef.current = wake;
    wake();
    return () => {
      stopped = true; cancelAnimationFrame(raf); clearWheelTimer(); scheduleRef.current = () => {}; offOutfit(); ro?.disconnect(); mo.disconnect();
      if (boundRoot) { boundRoot.removeEventListener("scroll", onScroll, { capture: true }); boundRoot.removeEventListener("wheel", onWheel as EventListener); boundRoot.removeEventListener("transitionstart", onTransition); }
      if (boundWrap) { boundWrap.removeEventListener("transitionstart", onTransition); boundWrap.removeEventListener("transitionend", onTransition); }
      window.removeEventListener("resize", onResize); window.removeEventListener(AVATAR_ZOOM_EVENT, onZoom); window.removeEventListener("forma:draw-handoff-done", schedule);
      mq?.removeEventListener?.("change", onReduced);
    };
  }, [windowId, refs, enabled]);

  useEffect(() => { if (enabled) scheduleRef.current(); }, [marks, sel, enabled, syncKey]);
}

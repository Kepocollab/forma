/** Keeps the repères glued to their window (moves, scrolls, resizes, wobbles): marks and pins
 * follow their place, the bar follows Trait, the card glides with a soft spring. Every tick
 * reads the DOM first, then writes only changed values; the loop sleeps once settled. */
import { useEffect, useRef, type RefObject } from "react";
import { AVATAR_ZOOM_EVENT, bubbleScaleForZoom, readZoom } from "@/components/companion/trait/avatarZoom";
import { cardPlace, dockPlace, markKind, markLayout, PIN, type Box, type MarkLayout } from "./repereGeometry";
import { matchLiveBlock } from "./reperesScroll";
import type { LiveMark } from "./useReperes";
import { linkWindowById } from "./windowTargets";
export { matchLiveBlock } from "./reperesScroll";

const TASKBAR = 48;
const FIELD = "input, textarea, select, button, img";

export interface SyncRefs {
  readonly layer: RefObject<HTMLDivElement | null>;
  readonly card: RefObject<HTMLDivElement | null>;
  readonly dock: RefObject<HTMLDivElement | null>;
  readonly scan: RefObject<HTMLSpanElement | null>;
  readonly marks: RefObject<(HTMLSpanElement | null)[]>;
  readonly pins: RefObject<(HTMLButtonElement | null)[]>;
}

const boxOf = (r: DOMRect): Box => ({ x: r.left, y: r.top, w: r.width, h: r.height });
const isDraggingWindow = () => document.querySelector('.wd-win[data-dragging="true"], .wd-win[data-resizing="true"], .wd-win[data-morphing="true"]') !== null;

type Memo = Record<string, string>;

export function useRepereSync(windowId: string, marks: readonly LiveMark[], sel: number, refs: SyncRefs, enabled = true): void {
  const live = useRef({ marks, sel });
  live.current = { marks, sel };
  const scheduleRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return undefined;
    let raf = 0, last = 0, stopped = false, scrollBias: "up" | "down" = "up";
    let wheelDy = 0, winH = 0, moving = false, lastScrollY: string | null = null, lastList: readonly LiveMark[] | null = null;
    const at = { x: 0, y: 0, ready: false }, dkAt = { x: 0, y: 0, ready: false };
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const memo = new WeakMap<HTMLElement, Memo>();
    const smooth = new Map<number, { mx: number; my: number; px: number; py: number; mk: boolean }>();
    const memoOf = (el: HTMLElement): Memo => { let m = memo.get(el); if (!m) { m = {}; memo.set(el, m); } return m; };

    const put = (el: HTMLElement | null | undefined, x: number, y: number) => { if (!el) return; const m = memoOf(el), v = `${x}px ${y}px`; if (m.tr !== v) { m.tr = v; el.style.translate = v; } };
    const setWidth = (el: HTMLElement | null | undefined, w: number) => { if (!el) return; const m = memoOf(el), v = `${w}px`; if (m.w !== v) { m.w = v; el.style.width = v; } };
    const setHeight = (el: HTMLElement | null | undefined, h: number) => { if (!el) return; const m = memoOf(el), v = `${h}px`; if (m.h !== v) { m.h = v; el.style.height = v; } };
    const setVisible = (el: HTMLElement | null | undefined, on: boolean) => { if (!el) return; const m = memoOf(el), v = on ? "" : "hidden"; if (m.vis !== v) { m.vis = v; el.style.visibility = v; } };
    const setData = (el: HTMLElement | null | undefined, key: "kind" | "edge" | "side", value: string) => {
      if (!el) return; const m = memoOf(el), k = `data:${key}`; if (m[k] === value) return; m[k] = value;
      if (value) el.dataset[key] = value; else delete el.dataset[key];
    };
    const setVar = (el: HTMLElement | null | undefined, name: string, value: string) => {
      if (!el) return; const m = memoOf(el), k = `var:${name}`; if (m[k] === value) return; m[k] = value;
      if (value) el.style.setProperty(name, value); else el.style.removeProperty(name);
    };
    const setZIndex = (el: HTMLElement | null | undefined, z: number) => {
      if (!el) return; const m = memoOf(el), v = String(z);
      if (m.z === v) return; m.z = v; el.style.zIndex = v;
    };

    const hideAll = () => {
      for (const el of refs.marks.current ?? []) setVisible(el, false);
      for (const el of refs.pins.current ?? []) setVisible(el, false);
      setVisible(refs.card.current, false);
      setVisible(refs.dock.current, false);
      setVisible(refs.scan.current, false);
      at.ready = false; dkAt.ready = false; last = 0;
    };

    const frame = (now: number) => {
      raf = 0; moving = false;
      if (stopped) return;
      const win = linkWindowById(windowId), layer = refs.layer.current, rootEl = win?.el ?? null;
      if (!win || !rootEl || !layer || !rootEl.isConnected || rootEl.dataset.minimized === "true") { hideAll(); return; }

      // Phase 1 — READ ONLY: every layout measurement before any style or dataset write.
      const L = layer.getBoundingClientRect();
      const W = boxOf(rootEl.getBoundingClientRect());
      if (W.w < 40 || W.h < 40) { hideAll(); return; }
      winH = W.h;
      const dt = last ? Math.min(64, now - last) : 16, k = 1 - Math.exp(-dt * 26);
      const card = refs.card.current;
      const cardH = card ? card.offsetHeight : 0;
      const { marks: list, sel: s } = live.current;
      const layouts: (MarkLayout | null)[] = [];
      const liveBlocks = Array.from(rootEl.querySelectorAll("[data-link-block]"));
      const hasLiveBlocks = liveBlocks.length > 0;
      const liveLayerEl = rootEl.querySelector(".wd-ch-live-blocks"), scrollAttr = liveLayerEl ? liveLayerEl.getAttribute("data-scroll-y") : null;
      const contentEl = liveLayerEl ?? rootEl.querySelector(".wd-ch-viewport, .wd-body");
      const contentHead = contentEl ? Math.max(42, Math.round(contentEl.getBoundingClientRect().top - W.y)) : 42;
      if (scrollAttr !== null && scrollAttr !== lastScrollY) { lastScrollY = scrollAttr; wheelDy = 0; }
      if (list !== lastList) { lastList = list; smooth.clear(); }
      const usedLive = new Set<Element>();
      let anchor: Box = { x: W.x, y: W.y + 22, w: W.w, h: 44 };
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (!m) { layouts.push(null); continue; }
        let el: Element | null = null, parked: Box | null = null, matched: Element | null = null;
        if (m.anchor === "win") el = rootEl;
        else if (hasLiveBlocks && m.anchorText) {
          matched = matchLiveBlock(liveBlocks, m.anchorText, { used: usedLive, hintX: m.anchorRatioX, hintY: m.anchorRatioY, winRect: W });
          if (matched) { usedLive.add(matched); el = matched; }
          else parked = { x: W.x + 24, y: scrollBias === "up" ? W.y - 40 : W.y + W.h + 40, w: Math.min(260, W.w - 48), h: 24 };
        } else el = m.el && m.el.isConnected ? m.el : rootEl;
        let layout: MarkLayout;
        if (parked) layout = markLayout("line", parked, W, contentHead);
        else {
          const target = el ?? rootEl;
          const isWin = m.anchor === "win" || target === rootEl;
          const r = target.getBoundingClientRect();
          const kindAttr = target.getAttribute("data-link-kind"), field = target.matches(FIELD) || kindAttr === "field" || kindAttr === "media";
          const rawBox = boxOf(r), box = matched ? { ...rawBox, y: rawBox.y - wheelDy } : rawBox;
          layout = markLayout(markKind(isWin, box, W, field), box, W, contentHead);
        }
        const isLive = hasLiveBlocks && m.anchor !== "win" && Boolean(m.anchorText);
        if (!isLive || reduced || !layout.pin) smooth.delete(i);
        else {
          const rawMark = layout.mark, rawPin = layout.pin, prev = smooth.get(i);
          if (!prev || (rawMark !== null && !prev.mk)) smooth.set(i, { mx: rawMark ? rawMark.x : 0, my: rawMark ? rawMark.y : 0, px: rawPin.x, py: rawPin.y, mk: rawMark !== null });
          else {
            const tx = rawMark ? rawMark.x : prev.mx, ty = rawMark ? rawMark.y : prev.my, dmx = tx - prev.mx, dmy = ty - prev.my, dpx = rawPin.x - prev.px, dpy = rawPin.y - prev.py;
            if ((rawMark !== null && Math.hypot(dmx, dmy) > 360) || Math.hypot(dpx, dpy) > 360) { prev.mx = tx; prev.my = ty; prev.px = rawPin.x; prev.py = rawPin.y; }
            else {
              prev.mx += dmx * k; prev.my += dmy * k; prev.px += dpx * k; prev.py += dpy * k;
              if (Math.abs(dmx) > 0.3 || Math.abs(dmy) > 0.3 || Math.abs(dpx) > 0.3 || Math.abs(dpy) > 0.3) moving = true;
            }
            prev.mk = rawMark !== null;
            if (rawMark && layout.mark) layout = { ...layout, mark: { ...layout.mark, x: prev.mx, y: prev.my } };
            layout = { ...layout, pin: { x: prev.px, y: prev.py } };
          }
        }
        layouts.push(layout);
        if (i === s) anchor = layout.kind === "win" || !layout.pin ? { x: W.x, y: W.y + 22, w: W.w, h: 44 } : layout.mark ?? { x: layout.pin.x, y: layout.pin.y, w: 22, h: 22 };
      }
      const screen = { vw: window.innerWidth, vh: window.innerHeight, bottom: window.innerHeight - TASKBAR };
      const zoom = readZoom(), half = Math.round(28 * zoom);
      const tb = document.querySelector<HTMLElement>('[data-testid="desktop-companion-orb"] .trait-body')?.getBoundingClientRect();
      const dock = dockPlace(W, screen, tb && (tb.left !== 0 || tb.top !== 0) ? { x: tb.left - half, y: tb.top - half, w: half * 2, h: half * 2 } : null, bubbleScaleForZoom(zoom));
      const place = card ? cardPlace(W, anchor, cardH, dock, screen, layouts.flatMap((l) => (l?.pin ? [l.pin] : []))) : null;
      const kc = 1 - Math.pow(1 - 0.2, dt / 16.7);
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
      const draggingWin = isDraggingWindow(), baseZ = win.z;

      // Phase 2 — WRITE ONLY: apply what changed, never read geometry again.
      const markEls = refs.marks.current, pinEls = refs.pins.current;
      const edges = { up: 0, down: 0 };
      const placedPins: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < layouts.length; i++) {
        const layout = layouts[i], mk = markEls?.[i], pin = pinEls?.[i];
        setZIndex(mk, baseZ + 1); setZIndex(pin, baseZ + 2);
        if (!layout) {
          setVisible(mk, false); setVisible(pin, false);
          continue;
        }
        if (mk) {
          setData(mk, "kind", layout.kind);
          if (layout.mark) {
            put(mk, layout.mark.x - L.left, layout.mark.y - L.top);
            setWidth(mk, layout.mark.w); setHeight(mk, layout.mark.h);
            setVisible(mk, true);
          } else setVisible(mk, false);
        }
        if (pin) {
          if (!layout.pin) { setVisible(pin, false); }
          else {
            // Several places beyond the same edge or overlapping on the same line: nudge apart cleanly.
            const shift = layout.edge ? edges[layout.edge]++ * (PIN + 6) : 0;
            let px = Math.max(W.x + 6, Math.min(W.x + W.w - PIN - 6, layout.pin.x - shift));
            const py = layout.pin.y;
            for (let tries = 0; tries < 4 && placedPins.some((p) => Math.abs(p.x - px) < PIN + 4 && Math.abs(p.y - py) < PIN + 4); tries++) {
              px = Math.max(W.x + 6, px - (PIN + 6));
            }
            placedPins.push({ x: px, y: py });
            put(pin, px - L.left, py - L.top);
            setData(pin, "edge", layout.edge ?? "");
            setVisible(pin, true);
          }
        }
      }
      const dk = refs.dock.current;
      if (dk) {
        setZIndex(dk, baseZ + 2);
        put(dk, dkAt.x - L.left, dkAt.y - L.top);
        setWidth(dk, dock.w);
        setVisible(dk, true);
      }
      const sc = refs.scan.current;
      if (sc) {
        setZIndex(sc, baseZ + 1);
        put(sc, W.x - L.left, W.y + 36 - L.top);
        setWidth(sc, W.w);
        setVar(sc, "--rp-h", `${Math.max(0, W.h - 46)}px`);
        setVisible(sc, true);
      }
      if (card && place) {
        setZIndex(card, baseZ + 2);
        put(card, at.x - L.left, at.y - L.top);
        setWidth(card, place.w);
        setData(card, "side", place.side);
        if (place.arrow === null) setVar(card, "--rp-arrow", "");
        else setVar(card, "--rp-arrow", `${Math.min(Math.max(anchor.y + Math.min(anchor.h, 44) / 2 - at.y - 6, 14), cardH - 26)}px`);
        setVisible(card, true);
      }
      last = now;
      if (settling || draggingWin || moving) schedule();
    };

    const schedule = () => {
      if (stopped) return;
      if (!raf) raf = requestAnimationFrame(frame);
    };

    const win = linkWindowById(windowId), rootEl = win?.el ?? null;
    const ro = rootEl ? new ResizeObserver(schedule) : null;
    if (ro && rootEl) ro.observe(rootEl);
    const layerEl = refs.layer.current;
    if (ro && layerEl) ro.observe(layerEl);
    let watchedCard: Element | null = null;
    const watchCard = (card: HTMLDivElement | null) => {
      if (!ro || card === watchedCard) return; if (watchedCard) ro.unobserve(watchedCard);
      watchedCard = card; if (card) ro.observe(card);
    };
    const mo = new MutationObserver(schedule), tbEl = document.querySelector<HTMLElement>('[data-testid="desktop-companion-orb"] .trait-body');
    if (rootEl) mo.observe(rootEl, { attributes: true, attributeFilter: ["style", "data-maximized", "data-minimized", "class", "data-scroll-y"], childList: true, subtree: true });
    if (tbEl) mo.observe(tbEl, { attributes: true, attributeFilter: ["style"] });
    const onScroll = () => schedule();
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY > 0) scrollBias = "up"; else if (e.deltaY < 0) scrollBias = "down";
      if (rootEl && rootEl.querySelector(".wd-ch-live-blocks")) { const limit = winH || rootEl.clientHeight || 640; wheelDy = Math.max(-limit, Math.min(limit, wheelDy + e.deltaY)); }
      schedule();
    };
    if (rootEl) { rootEl.addEventListener("scroll", onScroll, { capture: true, passive: true }); rootEl.addEventListener("wheel", onWheel, { passive: true }); }
    const onResize = () => schedule(), onPointerDown = () => schedule(), onZoom = () => schedule();
    const onMove = (e: PointerEvent) => { if (e.buttons !== 0) schedule(); };
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    window.addEventListener(AVATAR_ZOOM_EVENT, onZoom);
    const wake = () => { watchCard(refs.card.current); schedule(); };
    scheduleRef.current = wake;
    wake();
    return () => {
      stopped = true; cancelAnimationFrame(raf);
      scheduleRef.current = () => {};
      ro?.disconnect(); mo.disconnect();
      if (rootEl) rootEl.removeEventListener("scroll", onScroll, { capture: true });
      if (rootEl) rootEl.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
      window.removeEventListener(AVATAR_ZOOM_EVENT, onZoom);
    };
  }, [windowId, refs, enabled]);

  // Marks or selection changed: wake once, even while the loop is asleep.
  useEffect(() => { if (enabled) scheduleRef.current(); }, [marks, sel, enabled]);
}

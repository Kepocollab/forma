/** Positions repères on a REAL macOS window (no DOM element): follows the OS rect published
 *  by the native window registry and pins marks to Accessibility block boxes. Shares the pure
 *  geometry rules of DOM windows so cards, dock and pins stay on-screen and inside the frame. */
import { useEffect, useRef } from "react";
import { AVATAR_ZOOM_EVENT, bubbleScaleForZoom, readZoom } from "@/components/companion/trait/avatarZoom";
import { cardPlace, dockPlace, markKind, markLayout, PIN, type Box, type MarkLayout } from "./repereGeometry";
import type { LiveMark } from "./useReperes";
import type { SyncRefs } from "./useRepereSync";
import { linkWindowById, subscribeWindowTargets } from "./windowTargets";

const TASKBAR = 48;
type Memo = Record<string, string>;

export function useRealRepereSync(windowId: string, marks: readonly LiveMark[], sel: number, refs: SyncRefs, enabled = true): void {
  const live = useRef({ marks, sel });
  live.current = { marks, sel };
  const wakeRef = useRef<() => void>(() => {});
  const settleRef = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let raf = 0, last = 0, stopped = false;
    let settleUntil = performance.now() + 1600;
    const at = { x: 0, y: 0, ready: false }, dkAt = { x: 0, y: 0, ready: false };
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const memo = new WeakMap<HTMLElement, Memo>();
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
      raf = 0; settleRef.current = 0;
      if (stopped) return;
      const win = linkWindowById(windowId), layer = refs.layer.current;
      if (!win || win.kind !== "real" || !layer) { hideAll(); return; }
      const L = layer.getBoundingClientRect();
      const W: Box = { x: win.rect.x, y: win.rect.y, w: win.rect.w, h: win.rect.h };
      if (W.w < 40 || W.h < 40) { hideAll(); return; }
      const dt = last ? Math.min(64, now - last) : 16;
      const card = refs.card.current;
      const cardH = card ? card.offsetHeight : 0;
      const { marks: list, sel: s } = live.current;
      const layouts: (MarkLayout | null)[] = [];
      let anchor: Box = { x: W.x, y: W.y + 22, w: W.w, h: 44 };
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (!m) { layouts.push(null); continue; }
        let layout: MarkLayout;
        if (m.anchor === "win" || !m.relBox) layout = markLayout("win", W, W);
        else {
          const rel = m.relBox;
          const x0 = Math.max(W.x + 2, W.x + rel.x), y0 = Math.max(W.y, W.y + rel.y);
          const x1 = Math.min(W.x + W.w - 2, W.x + rel.x + rel.w), y1 = Math.min(W.y + W.h, W.y + rel.y + rel.h);
          const box = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
          layout = markLayout(markKind(false, box, W, false), box, W, 38);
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

      // Phase 2 — WRITE ONLY.
      const markEls = refs.marks.current, pinEls = refs.pins.current, baseZ = win.z;
      const edges = { up: 0, down: 0 };
      const placedPins: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < layouts.length; i++) {
        const layout = layouts[i], mk = markEls?.[i], pin = pinEls?.[i];
        setZIndex(mk, baseZ + 1); setZIndex(pin, baseZ + 2);
        if (!layout) { setVisible(mk, false); setVisible(pin, false); continue; }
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
      if (settling || now < settleUntil) schedule();
    };

    const schedule = () => {
      if (stopped) return;
      if (!raf) raf = requestAnimationFrame(frame);
      settleRef.current = 1;
    };
    const onMove = (e: PointerEvent) => { if (e.buttons !== 0 || performance.now() < settleUntil) schedule(); };
    const onResize = () => schedule();
    const onZoom = () => schedule();
    const onTargets = () => { settleUntil = Math.max(settleUntil, performance.now() + 240); schedule(); };
    const offTargets = subscribeWindowTargets(onTargets);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    const layerEl = refs.layer.current;
    if (ro && layerEl) ro.observe(layerEl);
    let watchedCard: Element | null = null;
    const watchCard = (card: HTMLDivElement | null) => { if (!ro || card === watchedCard) return; if (watchedCard) ro.unobserve(watchedCard); watchedCard = card; if (card) ro.observe(card); };
    const tbEl = document.querySelector<HTMLElement>('[data-testid="desktop-companion-orb"] .trait-body');
    const mo = new MutationObserver(schedule);
    if (tbEl) mo.observe(tbEl, { attributes: true, attributeFilter: ["style"] });
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { capture: true, passive: true });
    window.addEventListener(AVATAR_ZOOM_EVENT, onZoom);
    const wake = () => {
      settleUntil = Math.max(settleUntil, performance.now() + 400);
      watchCard(refs.card.current);
      schedule();
    };
    wakeRef.current = wake;
    wake();
    return () => {
      stopped = true; cancelAnimationFrame(raf);
      wakeRef.current = () => {};
      offTargets(); ro?.disconnect(); mo.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove, { capture: true });
      window.removeEventListener(AVATAR_ZOOM_EVENT, onZoom);
    };
  }, [windowId, refs, enabled]);

  useEffect(() => {
    if (!enabled) return;
    settleRef.current = 1;
    wakeRef.current();
  }, [marks, sel, enabled]);
}

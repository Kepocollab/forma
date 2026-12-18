/** One controller for the desktop: hovering a window swells it; dropping links the avatar
 * to its surface; pulling up snaps the link. Windows are found in the page, so any works. */
import { useCallback, useEffect, useRef, useState } from "react";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import { LiquidSkin } from "./liquidSkin";
import { dropLinks, latchWindow, latchX, overSurface } from "./linkZone";
import type { LinkedWindowInfo, LinkPhase, Point, WinBox } from "./linkTypes";
import { linkWindowById, pickWindow, subscribeWindowTargets, surfaceColor, type LinkWindow } from "./windowTargets";
const DRAGGING = "[data-dragging-companion]";
const SLOT = '[data-testid="desktop-companion-orb"]';
const SNAP_LIFT = 70;   // pulled this far up from where it was grabbed, the neck breaks
const ABOVE = 130;      // while linked: how high the pointer may go before the neck breaks anyway
const NOTICE_MS = 450;  // the linked window changed: a reading ripple, at most this often
const actor = () => traitActorOf(document.querySelector(SLOT));
const dragging = () => document.querySelector(DRAGGING) !== null;
const bodyAt = (): Point | null => { const r = document.querySelector(`${SLOT} .trait-hit`)?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
const setLinkActive = (on: boolean) => { const root = document.documentElement; if (on) root.setAttribute("data-link-active", "true"); else root.removeAttribute("data-link-active"); };
const clearLinkStates = () => document.querySelectorAll<HTMLElement>("[data-link-state]").forEach((el) => { delete el.dataset.linkState; });
export interface LinkRefs {
  layer: HTMLDivElement | null; svg: SVGSVGElement | null; path: SVGPathElement | null;
  clip: SVGPathElement | null; bead: SVGCircleElement | null; hint: HTMLSpanElement | null;
  ring: HTMLDivElement | null;
}
export function useLinkController(enabled: boolean) {
  const refs = useRef<LinkRefs>({ layer: null, svg: null, path: null, clip: null, bead: null, hint: null, ring: null });
  const [phase, setPhaseState] = useState<LinkPhase>("idle");
  const [info, setInfo] = useState<LinkedWindowInfo | null>(null);
  const [gone, setGone] = useState(false);
  const phaseRef = useRef<LinkPhase>("idle");
  const target = useRef<string | null>(null);
  const skin = useRef<{ id: string; el: HTMLElement | null; s: LiquidSkin; base: WinBox } | null>(null);
  // blocked: the window just pulled off, until the gesture leaves it. grabY: where a linked avatar was picked up.
  // latched: the window whose hint showed during this drag; release anywhere links to it.
  const drag = useRef<{ on: boolean; x: number; y: number; blocked: string | null; grabY: number | null; latched: string | null }>({ on: false, x: 0, y: 0, blocked: null, grabY: null, latched: null });
  const markTarget = useCallback((w: LinkWindow | null, state: LinkPhase) => {
    const root = document.documentElement;
    if (!w) { delete root.dataset.linkTarget; delete root.dataset.linkKind; delete root.dataset.linkApp; return; }
    root.dataset.linkTarget = w.id;
    root.dataset.linkKind = w.kind;
    if (w.app) root.dataset.linkApp = w.app; else delete root.dataset.linkApp;
    if (w.el) { if (state === "idle") delete w.el.dataset.linkState; else w.el.dataset.linkState = state; }
  }, []);
  const setPhase = useCallback((next: LinkPhase) => {
    phaseRef.current = next; setPhaseState(next); setLinkActive(next === "linked");
    const w = linkWindowById(target.current);
    if (next === "linked") setGone(false);
    if (next === "idle") { clearLinkStates(); markTarget(null, next); }
    else markTarget(w, next);
    const ring = refs.current.ring;
    if (ring) ring.dataset.phase = w && w.kind === "real" ? next : "";
  }, [markTarget]);
  /** The skin of this window, placed around it; a new window gets a new skin. */
  const skinOn = useCallback((w: LinkWindow): { s: LiquidSkin; base: WinBox } | null => {
    const r = refs.current;
    if (!r.svg || !r.path || !r.layer) return null;
    let cur = skin.current;
    if (!cur || cur.id !== w.id || cur.el !== w.el || (w.el !== null && !w.el.isConnected)) {
      cur?.s.destroy();
      cur = { id: w.id, el: w.el, s: new LiquidSkin(w.el, r.path, r.svg, r.bead, r.clip), base: w.rect };
      skin.current = cur;
      r.svg.style.setProperty("--lk-fill", surfaceColor(w.el));
    }
    const base = cur.s.unscale(w.rect), L = r.layer.getBoundingClientRect();
    Object.assign(r.svg.style, { left: `${base.x - L.left - 60}px`, top: `${base.y - L.top - 110}px`,
      width: `${base.w + 120}px`, height: `${base.h + 170}px`, zIndex: String(w.z) });
    if (r.ring && !w.el) {
      Object.assign(r.ring.style, { left: `${base.x - L.left}px`, top: `${base.y - L.top}px`, width: `${base.w}px`, height: `${base.h}px`, borderRadius: `${w.radius}px`, zIndex: String(w.z) });
    }
    cur.s.resize(base.w, base.h, w.radius);
    cur.base = base;
    return cur;
  }, []);
  const infoOf = (w: LinkWindow, base: WinBox): LinkedWindowInfo => ({ id: w.id, title: w.title, box: base, z: w.z, kind: w.kind, ...(w.app ? { app: w.app } : {}) });
  const perchNow = useCallback((hop: boolean) => {
    const cur = skin.current, a = actor();
    if (!cur || !a) return;
    const p = cur.s.perch(), px = cur.base.x + p.x;
    const maximized = cur.el ? (cur.el.dataset.maximized === "true" || cur.base.y <= 56) : cur.base.y <= 4;
    const floor = cur.el ? 76 : 40;
    const py = maximized ? Math.max(84, cur.base.y + 84) : Math.max(floor, cur.base.y + p.y);
    if (hop) void a.perchAt(px, py); else a.follow(px, py);
  }, []);
  const unlink = useCallback((home: boolean, goneNow = false) => {
    if (goneNow) { skin.current?.s.destroy(); skin.current = null; target.current = null; setGone(true); }
    else skin.current?.s.snap();
    setPhase("idle"); setInfo(null);
    if (home) void actor()?.goHome();
  }, [setPhase]);
  // While a window is targeted, its skin follows it (moved, resized, maximised, closed) on
  // demand: observers and pointer moves wake one frame; nothing runs once it rests.
  useEffect(() => {
    if (!enabled || phase === "idle") return undefined;
    let raf = 0, lastZ: number | null = null, stopped = false;
    const run = () => {
      raf = 0;
      if (stopped) return;
      const w = linkWindowById(target.current);
      if (!w) {
        if (phaseRef.current === "linked") unlink(true, true);
        else { skin.current?.s.destroy(); skin.current = null; target.current = null; setPhase("idle"); }
        return;
      }
      const before = skin.current?.base, cur = skinOn(w);
      const moved = Boolean(before && cur && (Math.abs(before.x - cur.base.x) > 0.5 || Math.abs(before.y - cur.base.y) > 0.5 || Math.abs(before.w - cur.base.w) > 0.5 || Math.abs(before.h - cur.base.h) > 0.5));
      if (cur && phaseRef.current === "linked" && (moved || w.z !== lastZ)) {
        lastZ = w.z;
        perchNow(false); setInfo(infoOf(w, cur.base));
      }
      if (w.el?.dataset.morphing === "true") schedule(); // follow the maximise FLIP animation to its end
    };
    const schedule = () => { if (!stopped && !raf) raf = requestAnimationFrame(run); };
    const w = linkWindowById(target.current);
    const ro = w?.el ? new ResizeObserver(schedule) : null;
    const mo = new MutationObserver(schedule), closingObs = new MutationObserver(schedule), parentObs = new MutationObserver(schedule);
    if (w?.el) {
      ro?.observe(w.el);
      mo.observe(w.el, { attributes: true, attributeFilter: ["style", "data-maximized", "data-minimized", "class"] });
      closingObs.observe(w.el, { attributes: true, attributeFilter: ["data-closing"] });
      parentObs.observe(w.el.parentElement || document.body, { childList: true, subtree: false });
    }
    const offTargets = subscribeWindowTargets(schedule);
    const onMove = (e: PointerEvent) => { if (e.buttons !== 0) schedule(); };
    window.addEventListener("resize", schedule);
    window.addEventListener("pointermove", onMove, { passive: true });
    schedule();
    return () => {
      stopped = true; cancelAnimationFrame(raf);
      offTargets();
      ro?.disconnect(); mo.disconnect(); closingObs.disconnect(); parentObs.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pointermove", onMove);
    };
  }, [enabled, phase, skinOn, perchNow, unlink, setPhase]);

  // The linked window changes (new lines, a new page…): a small wave from under its feet, eyes on it.
  const linkedId = info?.id ?? null;
  useEffect(() => {
    if (phase !== "linked" || !linkedId) return undefined;
    const el = linkWindowById(linkedId)?.el;
    if (!el) return undefined;
    let last = 0, n = 0;
    const seen = new MutationObserver(() => {
      const now = performance.now();
      if (now - last < NOTICE_MS) return;
      last = now; n += 1; const cur = skin.current;
      if (cur) cur.s.ripple(cur.s.perch().x, 1.2);
      actor()?.gaze(((n * 37) % 100) / 100 - 0.5, 0.62);
    });
    seen.observe(el, { childList: true, subtree: true, characterData: true });
    return () => seen.disconnect();
  }, [phase, linkedId]);
  useEffect(() => {
    if (!enabled) return undefined;
    let raf = 0, flight = 0;
    const hintAt = (base: WinBox, lx: number, z: number) => {
      const h = refs.current.hint, L = refs.current.layer?.getBoundingClientRect();
      if (!h || !L) return;
      const right = lx < base.w - 220; // beside the avatar: right, or left near the right edge
      Object.assign(h.style, { left: `${base.x - L.left + (right ? lx + 46 : lx - 46)}px`, top: `${base.y - L.top + 52}px`, translate: right ? "0 0" : "-100% 0", zIndex: String(z + 1) });
    };
    /** The single rule: a window's surface under the avatar or the hand ⇒ it swells ⇒ a drop links. */
    const evaluate = () => {
      const d = drag.current, body = bodyAt(), ph = phaseRef.current;
      if (!body || ph === "linked") return;
      // A shown hint is a promise: the latched window stays hovered until release, wherever the pointer goes.
      const latchId = latchWindow(d.latched, null, d.blocked), held = latchId ? linkWindowById(latchId) : null;
      if (d.latched && !held) d.latched = null;
      if (held) {
        const cur = skinOn(held);
        if (!cur) return;
        target.current = held.id;
        const at = latchX(overSurface(body, held.rect, true) ? body.x : d.x, cur.base);
        cur.s.hover(at - cur.base.x); hintAt(cur.base, at - cur.base.x, held.z);
        if (ph !== "hover") setPhase("hover");
        return;
      }
      const pts: Point[] = d.on ? [body, { x: d.x, y: d.y }] : [body];
      const w = pickWindow(pts, ph === "hover" ? target.current : null);
      if (d.blocked && (!w || w.id !== d.blocked || (d.grabY !== null && d.grabY - d.y > SNAP_LIFT + 40))) d.blocked = null;
      if (w && w.id !== d.blocked) {
        if (target.current !== w.id) {
          if (ph === "hover") skin.current?.s.hover(null);
          const old = linkWindowById(target.current); if (old?.el) delete old.el.dataset.linkState;
          target.current = w.id;
          if (w.el) w.el.dataset.linkState = "hover";
          markTarget(w, "hover");
        }
        const cur = skinOn(w);
        if (!cur) return;
        const at = overSurface(body, w.rect, true) ? body.x : d.x;
        cur.s.hover(at - cur.base.x); hintAt(cur.base, at - cur.base.x, w.z);
        if (ph !== "hover") setPhase("hover");
        d.latched = latchWindow(d.latched, w.id, d.blocked);
      } else if (ph === "hover") { skin.current?.s.hover(null); setPhase("idle"); }
    };
    const loop = () => {
      raf = 0;
      if (!dragging()) { if (phaseRef.current === "hover") end(); return; }
      evaluate(); raf = requestAnimationFrame(loop);
    };
    const catchOn = (w: LinkWindow, x: number) => {
      target.current = w.id;
      const cur = skinOn(w); if (!cur) return;
      cur.s.land(x - cur.base.x, 1);
      setPhase("linked"); setInfo(infoOf(w, cur.base));
      // The avatar handles its own release first; the perch overrides its glide one frame later.
      requestAnimationFrame(() => perchNow(true));
    };
    const watchFlight = () => {
      cancelAnimationFrame(flight);
      const until = performance.now() + 750;
      const look = () => {
        flight = 0; const body = bodyAt();
        if (phaseRef.current !== "idle" || drag.current.on || !body) return;
        const w = pickWindow([body], null);
        if (w) { catchOn(w, body.x); return; }
        if (performance.now() < until) flight = requestAnimationFrame(look);
      };
      flight = requestAnimationFrame(look);
    };
    // A gesture ends once: hand release seen at the window, avatar release, or a lost drag flag.
    const end = (at?: Point) => {
      cancelAnimationFrame(raf); raf = 0;
      const d = drag.current, shown = phaseRef.current === "hover", latched = d.latched, blocked0 = d.blocked;
      if (!d.on && !shown && !latched) { d.on = false; return; }
      if (at) { d.x = at.x; d.y = at.y; }
      d.on = true;                                   // the release point counts in this last look
      const lockId = phaseRef.current !== "linked" ? latchWindow(latched, null, blocked0) : null;
      const lock = lockId ? linkWindowById(lockId) : null, cur0 = skin.current;
      if (lock && cur0 && cur0.id === lock.id) {     // hint shown: release anywhere links there, no clearing look
        d.on = false; d.blocked = null; d.grabY = null; d.latched = null;
        catchOn(lock, latchX(d.x, cur0.base)); return;
      }
      if (phaseRef.current !== "linked") evaluate();
      const ph = phaseRef.current, cur = skin.current, w = linkWindowById(target.current), body = bodyAt();
      const blocked = d.blocked;
      d.on = false; d.blocked = null; d.grabY = null; d.latched = null;  // every new gesture starts fresh
      if (ph === "linked") { if (cur) cur.s.land(d.x - cur.base.x, 0.4); requestAnimationFrame(() => perchNow(true)); return; }
      if (w && cur && w.id !== blocked && dropLinks(shown || ph === "hover", cur.s.A.v, true)) {
        catchOn(w, body && overSurface(body, w.rect, true) ? body.x : d.x); return;
      }
      if (phaseRef.current === "hover") { cur?.s.hover(null); setPhase("idle"); }
      // Thrown or let go early: the body still glides on. If it crosses a surface, that window catches it.
      if (!blocked) watchFlight();
    };
    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!dragging()) { d.on = false; return; }
      d.on = true; d.x = e.clientX; d.y = e.clientY;
      if (phaseRef.current === "linked") {
        const cur = skin.current, b = cur?.base;
        if (!cur || !b) return;
        if (d.grabY === null) d.grabY = e.clientY - 12;
        const pulled = d.grabY - e.clientY;
        const near = e.clientX >= b.x - 40 && e.clientX <= b.x + b.w + 40 && e.clientY >= b.y - ABOVE && e.clientY <= b.y + b.h;
        if (near && pulled < SNAP_LIFT) cur.s.stretch(e.clientX - b.x, Math.max(5, pulled + 18));
        else { d.blocked = target.current; d.latched = null; unlink(false); }
        return;
      }
      if (!raf) raf = requestAnimationFrame(loop);
    };
    // The pull is measured from the press itself, so even a quick flick upward breaks the link.
    const onDown = (e: PointerEvent) => { cancelAnimationFrame(flight); flight = 0; drag.current.grabY = phaseRef.current === "linked" ? e.clientY : null; };
    const onUp = (e: PointerEvent) => end({ x: e.clientX, y: e.clientY });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && phaseRef.current === "linked") unlink(true); };
    // The avatar's own drag flag: its appearance starts a gesture, its disappearance ends it,
    // even if the release never reached us (capture lost, focus change, hot reload…).
    const flag = new MutationObserver(() => {
      if (dragging()) { drag.current.on = true; if (!raf) raf = requestAnimationFrame(loop); }
      else if (drag.current.on || phaseRef.current === "hover") end();
    });
    flag.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-dragging-companion"] });
    window.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp, { capture: true });
    window.addEventListener("pointercancel", onUp, { capture: true });
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf); cancelAnimationFrame(flight); flag.disconnect();
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp, { capture: true });
      window.removeEventListener("pointercancel", onUp, { capture: true });
      window.removeEventListener("keydown", onKey);
    };
  }, [enabled, skinOn, setPhase, unlink, perchNow, markTarget]);
  // Leaving the desktop: the window gets its shape back, the avatar goes home.
  useEffect(() => () => {
    if (phaseRef.current === "linked") void actor()?.goHome();
    skin.current?.s.destroy(); skin.current = null;
    clearLinkStates(); setLinkActive(false);
    const root = document.documentElement;
    delete root.dataset.linkTarget; delete root.dataset.linkKind; delete root.dataset.linkApp;
    if (refs.current.ring) refs.current.ring.dataset.phase = "";
  }, []);
  /** A patch landed in the linked window: it takes the drop like a splash. */
  const splash = useCallback(() => { const cur = skin.current; if (cur) cur.s.land(cur.s.perch().x, 0.7); }, []);
  return { refs, phase, info, gone, unlink: () => unlink(true), splash };
}

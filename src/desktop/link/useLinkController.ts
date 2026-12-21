/** One controller for the desktop: hovering a window swells it; dropping links the avatar
 * to its surface; pulling up snaps the link. Windows are found in the page, so any works. */
import { useCallback, useEffect, useRef, useState } from "react";
import { clearLinkHint, clearLinkStates, clearOtherLinkStates, markLinkTarget, placeLinkHint, setLinkRootActive, type LinkDomRefs, type SkinEntry } from "./linkDom";
import { isEscapeBlockedByUi, shouldBreakLink } from "./linkPerch";
import { dropLinks, latchWindow, latchX, overSurface } from "./linkZone";
import type { LinkedWindowInfo, LinkPhase, Point, WinBox } from "./linkTypes";
import { EMPTY_LINK_DRAG, isTraitDragging, linkActor, linkedInfoOf, traitBodyAt, useLinkTracking, type LinkDragState } from "./useLinkTracking";
import { linkWindowById, pickWindow, type LinkWindow } from "./windowTargets";

export type LinkRefs = LinkDomRefs;

export function useLinkController(enabled: boolean) {
  const refs = useRef<LinkRefs>({ layer: null, svg: null, path: null, clip: null, bead: null, hint: null, ring: null });
  const [phase, setPhaseState] = useState<LinkPhase>("idle");
  const [info, setInfo] = useState<LinkedWindowInfo | null>(null);
  const [gone, setGone] = useState(false);
  const phaseRef = useRef<LinkPhase>("idle");
  const target = useRef<string | null>(null);
  const skin = useRef<SkinEntry | null>(null);
  const flightRef = useRef(0);
  // blocked: pulled-off window held for the whole drag (and excluded from watchFlight).
  // grabY: where a linked avatar was grabbed. latched: window whose hint showed in this drag.
  const drag = useRef<LinkDragState>({ ...EMPTY_LINK_DRAG });

  const cancelFlight = useCallback(() => {
    if (flightRef.current) { cancelAnimationFrame(flightRef.current); flightRef.current = 0; }
  }, []);

  const setPhase = useCallback((next: LinkPhase, knownWin?: LinkWindow | null) => {
    phaseRef.current = next; setPhaseState(next); setLinkRootActive(next === "linked");
    document.documentElement.dataset.linkPhase = next;
    const w = knownWin !== undefined ? knownWin : linkWindowById(target.current);
    if (next === "linked" || next === "hover") setGone(false);
    if (next === "idle") { clearLinkStates(); markLinkTarget(null, next); }
    else { clearOtherLinkStates(w?.el ?? null); markLinkTarget(w, next); }
    if (refs.current.ring) refs.current.ring.dataset.phase = w && w.kind === "real" ? next : "";
  }, []);

  const unlink = useCallback((home: boolean, goneNow = false) => {
    cancelFlight();
    if (goneNow) { skin.current?.s.destroy(); skin.current = null; target.current = null; setGone(true); }
    else skin.current?.s.snap();
    setPhase("idle", null); setInfo(null); clearLinkHint(refs.current.hint);
    if (home) void linkActor()?.goToNearestSafe();
  }, [cancelFlight, setPhase]);

  const linkedId = info?.id ?? null;
  const { invalidateLayer, readLayer, skinOn, perchNow } = useLinkTracking({
    enabled, phase, linkedId, refs, phaseRef, target, skin, getActor: linkActor, setPhase, setInfo, unlink, infoOf: linkedInfoOf,
  });

  // Flipping enabled=false (e.g. desktop exit burn) tears down any active link/skin immediately.
  useEffect(() => {
    if (enabled) return;
    cancelFlight(); drag.current = { ...EMPTY_LINK_DRAG };
    if (phaseRef.current !== "idle" || skin.current !== null || target.current !== null) {
      skin.current?.s.destroy(); skin.current = null; target.current = null;
      setPhase("idle", null); setInfo(null); setGone(false);
    }
    clearLinkHint(refs.current.hint);
  }, [enabled, cancelFlight, setPhase]);

  useEffect(() => {
    if (!enabled) return undefined;
    let raf = 0;
    const hintAt = (base: WinBox, lx: number, z: number) => placeLinkHint(refs.current.hint, readLayer(), base, lx, z);
    const applyHover = (w: LinkWindow, x: number, ph: LinkPhase): SkinEntry | null => {
      const cur = skinOn(w);
      if (!cur) return null;
      if (target.current !== w.id) {
        clearOtherLinkStates(w.el); target.current = w.id;
        if (w.el) w.el.dataset.linkState = "hover";
        markLinkTarget(w, "hover");
      }
      cur.s.hover(x - cur.base.x); hintAt(cur.base, x - cur.base.x, w.z);
      if (ph !== "hover") setPhase("hover", w);
      return cur;
    };
    const evaluate = () => {
      const d = drag.current, body = traitBodyAt(), ph = phaseRef.current;
      if (!body || ph === "linked") return;
      const latchId = latchWindow(d.latched, null, d.blocked);
      const held = latchId ? linkWindowById(latchId) : null;
      if (d.latched && !held) d.latched = null;
      if (held) {
        const cur = skinOn(held);
        if (!cur) return;
        const at = latchX(overSurface(body, held.rect, true) ? body.x : d.x, cur.base);
        applyHover(held, at, ph); return;
      }
      const w = pickWindow(d.on ? [body, { x: d.x, y: d.y }] : [body], ph === "hover" ? target.current : null);
      if (w && w.id !== d.blocked) {
        if (applyHover(w, overSurface(body, w.rect, true) ? body.x : d.x, ph)) d.latched = latchWindow(d.latched, w.id, d.blocked);
      } else if (ph === "hover") { skin.current?.s.hover(null); setPhase("idle", null); }
    };
    const loop = () => {
      raf = 0;
      if (phaseRef.current === "linked") return;
      if (!isTraitDragging()) { if (phaseRef.current === "hover") end(); return; }
      evaluate(); raf = requestAnimationFrame(loop);
    };
    const catchOn = (w: LinkWindow, x: number): boolean => {
      const cur = skinOn(w);
      if (!cur) return false;
      clearOtherLinkStates(w.el); target.current = w.id;
      cur.s.land(x - cur.base.x, 1); setPhase("linked", w); setInfo(linkedInfoOf(w, cur.base));
      queueMicrotask(() => perchNow(true));
      return true;
    };
    const watchFlight = (suppressId: string | null) => {
      cancelFlight();
      const until = performance.now() + 750;
      const look = () => {
        flightRef.current = 0;
        const body = traitBodyAt();
        if (phaseRef.current !== "idle" || drag.current.on || !body) return;
        const w = pickWindow([body], null);
        if (w && w.id !== suppressId) { catchOn(w, body.x); return; }
        if (performance.now() < until) flightRef.current = requestAnimationFrame(look);
      };
      flightRef.current = requestAnimationFrame(look);
    };
    const end = (at?: Point) => {
      cancelAnimationFrame(raf); raf = 0;
      const d = drag.current, shown = phaseRef.current === "hover", latched = d.latched, blocked0 = d.blocked;
      if (!d.on && !shown && !latched) { d.on = false; return; }
      if (at) { d.x = at.x; d.y = at.y; }
      d.on = true;
      const lockId = phaseRef.current !== "linked" ? latchWindow(latched, null, blocked0) : null;
      const lock = lockId ? linkWindowById(lockId) : null, cur0 = skin.current;
      if (lock && cur0 && cur0.id === lock.id) {
        drag.current = { ...EMPTY_LINK_DRAG };
        if (catchOn(lock, latchX(d.x, cur0.base))) return;
        if (phaseRef.current === "hover") { cur0.s.hover(null); setPhase("idle", null); }
        return;
      }
      if (phaseRef.current !== "linked") evaluate();
      const ph = phaseRef.current, cur = skin.current, w = linkWindowById(target.current), body = traitBodyAt(), blocked = d.blocked;
      drag.current = { ...EMPTY_LINK_DRAG };
      if (ph === "linked") { if (cur) cur.s.land(d.x - cur.base.x, 0.4); queueMicrotask(() => perchNow(true)); return; }
      if (w && cur && w.id !== blocked && dropLinks(shown || ph === "hover", cur.s.A.v, true)) {
        if (catchOn(w, body && overSurface(body, w.rect, true) ? body.x : d.x)) return;
      }
      if (phaseRef.current === "hover") { cur?.s.hover(null); setPhase("idle", null); }
      watchFlight(blocked);
    };
    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!isTraitDragging()) { d.on = false; return; }
      d.on = true; d.x = e.clientX; d.y = e.clientY;
      if (phaseRef.current === "linked") {
        const cur = skin.current, b = cur?.base;
        if (!cur || !b) return;
        if (d.grabY === null) d.grabY = e.clientY - 12;
        const explicitMaximized = cur.el ? cur.el.dataset.maximized === "true" : false;
        const { broke, near } = shouldBreakLink({ b, grabY: d.grabY, clientX: e.clientX, clientY: e.clientY, explicitMaximized });
        if (near && !broke) cur.s.stretch(e.clientX - b.x, Math.max(5, Math.abs(d.grabY - e.clientY) + 18));
        else { d.blocked = target.current; d.latched = null; unlink(false); }
        return;
      }
      if (!raf) raf = requestAnimationFrame(loop);
    };
    const onDown = (e: PointerEvent) => { invalidateLayer(); cancelFlight(); drag.current.grabY = phaseRef.current === "linked" ? e.clientY : null; };
    const onDrawDone = () => {
      if (phaseRef.current !== "linked") return;
      const w = linkWindowById(target.current);
      if (!w) { unlink(true, true); return; }
      const cur = skinOn(w);
      if (!cur) return;
      cur.s.land(cur.s.B.v, 0.45); perchNow(true);
    };
    const onLinkWindow = (ev: Event) => {
      const wantId = (ev as CustomEvent<{ id?: string }>).detail?.id ?? "explorer";
      cancelFlight();
      const deadline = performance.now() + 1800;
      let lastBox: WinBox | null = null;
      let stableFrames = 0;
      const tryLink = () => {
        flightRef.current = 0;
        if (!enabled || phaseRef.current === "linked") return;
        const w = linkWindowById(wantId);
        if (w && linkActor()) {
          const same = lastBox !== null
            && Math.abs(lastBox.x - w.rect.x) < 0.5 && Math.abs(lastBox.y - w.rect.y) < 0.5
            && Math.abs(lastBox.w - w.rect.w) < 0.5 && Math.abs(lastBox.h - w.rect.h) < 0.5;
          stableFrames = same ? stableFrames + 1 : 0;
          lastBox = w.rect;
          if (stableFrames >= 2 || performance.now() + 200 >= deadline) {
            catchOn(w, w.rect.x + w.rect.w * 0.5);
            return;
          }
        }
        if (performance.now() < deadline) flightRef.current = requestAnimationFrame(tryLink);
      };
      flightRef.current = requestAnimationFrame(tryLink);
    };
    const onUp = (e: PointerEvent) => end({ x: e.clientX, y: e.clientY });
    const onKey = (e: KeyboardEvent) => { if (!isEscapeBlockedByUi(e) && phaseRef.current === "linked") unlink(true); };
    const cancelDrag = () => {
      cancelAnimationFrame(raf); cancelFlight(); raf = 0;
      const d = drag.current;
      if (!d.on && !d.latched && phaseRef.current !== "hover") return;
      drag.current = { ...EMPTY_LINK_DRAG };
      if (phaseRef.current === "hover") { skin.current?.s.hover(null); setPhase("idle", null); }
    };
    const onBlur = () => { if (!isTraitDragging()) cancelDrag(); };
    const onVisibility = () => { if (document.hidden) cancelDrag(); };
    const flag = new MutationObserver(() => {
      if (isTraitDragging()) { drag.current.on = true; if (phaseRef.current !== "linked" && !raf) raf = requestAnimationFrame(loop); }
      else if (drag.current.on || phaseRef.current === "hover") end();
    });
    flag.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-dragging-companion"] });
    window.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp, { capture: true });
    window.addEventListener("pointercancel", cancelDrag, { capture: true });
    window.addEventListener("keydown", onKey); window.addEventListener("blur", onBlur);
    window.addEventListener("forma:draw-handoff-done", onDrawDone);
    window.addEventListener("forma:link-window", onLinkWindow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf); cancelFlight(); flag.disconnect();
      window.removeEventListener("pointerdown", onDown, { capture: true }); window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp, { capture: true }); window.removeEventListener("pointercancel", cancelDrag, { capture: true });
      window.removeEventListener("keydown", onKey); window.removeEventListener("blur", onBlur);
      window.removeEventListener("forma:draw-handoff-done", onDrawDone);
      window.removeEventListener("forma:link-window", onLinkWindow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, skinOn, setPhase, unlink, perchNow, readLayer, invalidateLayer, cancelFlight]);

  useEffect(() => () => {
    cancelFlight();
    if (phaseRef.current === "linked") void linkActor()?.goToNearestSafe();
    skin.current?.s.destroy(); skin.current = null;
    clearLinkStates(); setLinkRootActive(false); clearLinkHint(refs.current.hint);
    const root = document.documentElement;
    delete root.dataset.linkTarget; delete root.dataset.linkKind; delete root.dataset.linkApp; delete root.dataset.linkPhase;
    if (refs.current.ring) refs.current.ring.dataset.phase = "";
  }, [cancelFlight]);

  const splash = useCallback(() => { const cur = skin.current; if (cur) cur.s.land(cur.s.B.v, 0.7); }, []);
  return { refs, phase, info, gone, unlink: () => unlink(true), splash };
}

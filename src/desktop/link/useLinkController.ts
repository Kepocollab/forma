/** One controller for the desktop: hovering a window swells it; dropping links the avatar
 * to its surface; pulling up snaps the link. Windows are found in the page, so any works. */
import { useCallback, useEffect, useRef, useState } from "react";
import { clearLinkHint, clearLinkStates, clearOtherLinkStates, markLinkTarget, placeLinkHint, setLinkRootActive, type LinkDomRefs, type SkinEntry } from "./linkDom";
import { isEscapeBlockedByUi, shouldBreakLink } from "./linkPerch";
import { dropLinks, latchWindow, latchX, overSurface } from "./linkZone";
import type { LinkedWindowInfo, LinkPhase, Point, WinBox } from "./linkTypes";
import { EMPTY_LINK_DRAG, isRealTopFlushWindow, isTraitDragging, linkActor, linkedInfoOf, traitBodyAt, useLinkTracking, type LinkDragState } from "./useLinkTracking";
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
    const alive = !goneNow && Boolean(linkWindowById(target.current));
    if (goneNow || !alive) { skin.current?.s.destroy(); skin.current = null; if (goneNow) setGone(true); }
    else skin.current?.s.snap();
    target.current = null;
    if (refs.current.ring) refs.current.ring.dataset.phase = "";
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
    let raf = 0, gestureId = 0, endedGesture = 0, ending = false, dragCancelled = false;
    const armGesture = () => { if (gestureId === endedGesture) gestureId += 1; };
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
      const pts: Point[] = d.on ? [body, { x: d.x, y: d.y }] : [body];
      const candidate = pickWindow(pts, ph === "hover" ? target.current : null);
      const nextId = latchWindow(null, candidate?.id ?? null, d.blocked);
      const w = nextId && candidate?.id === nextId ? candidate : null;
      if (w) {
        const at = latchX(overSurface(body, w.rect, true) ? body.x : d.x, w.rect);
        applyHover(w, at, ph);
      } else if (ph === "hover") {
        skin.current?.s.hover(null); target.current = null; clearLinkHint(refs.current.hint); setPhase("idle", null);
      }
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
      linkActor()?.finishDragForLink(); if (phaseRef.current === "linked") perchNow(true);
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
      if (ending || gestureId === endedGesture) return;
      cancelAnimationFrame(raf); raf = 0;
      const d = drag.current, shown = phaseRef.current === "hover", blocked0 = d.blocked;
      if (!d.on && !shown) { d.on = false; endedGesture = gestureId; return; }
      ending = true;
      try {
        endedGesture = gestureId;
        const dropPt = at ?? traitBodyAt();
        if (dropPt) { d.x = dropPt.x; d.y = dropPt.y; }
        d.on = Boolean(dropPt);
        if (phaseRef.current !== "linked") evaluate();
        const ph = phaseRef.current, cur = skin.current, w = linkWindowById(target.current), body = traitBodyAt(), blocked = d.blocked ?? blocked0;
        drag.current = { ...EMPTY_LINK_DRAG };
        if (ph === "linked") {
          if (cur) cur.s.land(d.x - cur.base.x, 0.4);
          linkActor()?.finishDragForLink(); if (phaseRef.current === "linked") perchNow(true);
          return;
        }
        if (w && cur && cur.id === w.id && w.id !== blocked && dropLinks(ph === "hover", cur.s.A.v, true)) {
          const landX = latchX(body && overSurface(body, w.rect, true) ? body.x : d.x, cur.base);
          if (catchOn(w, landX)) return;
        }
        if (phaseRef.current === "hover") { cur?.s.hover(null); target.current = null; clearLinkHint(refs.current.hint); setPhase("idle", null); }
        watchFlight(blocked);
      } finally {
        ending = false;
      }
    };
    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!isTraitDragging()) { d.on = false; dragCancelled = false; return; }
      if (dragCancelled) return;
      armGesture();
      d.on = true; d.x = e.clientX; d.y = e.clientY;
      if (phaseRef.current === "linked") {
        const cur = skin.current, b = cur?.base;
        if (!cur || !b) return;
        if (d.grabY === null) d.grabY = e.clientY;
        const win = linkWindowById(target.current);
        const explicitMaximized = cur.el
          ? cur.el.dataset.maximized === "true"
          : isRealTopFlushWindow(win, b, window.innerHeight);
        const { broke, near } = shouldBreakLink({ b: win?.rawRect ?? b, grabY: d.grabY, clientX: e.clientX, clientY: e.clientY, explicitMaximized });
        if (near && !broke) cur.s.stretch(e.clientX - b.x, Math.max(5, Math.abs(d.grabY - e.clientY) + 18));
        else { d.blocked = target.current; d.latched = null; unlink(false); }
        return;
      }
      if (!raf) raf = requestAnimationFrame(loop);
    };
    const onDown = (e: PointerEvent) => { dragCancelled = false; invalidateLayer(); cancelFlight(); armGesture(); drag.current.grabY = phaseRef.current === "linked" ? e.clientY : null; };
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
      const desktopOn = () => document.documentElement.dataset.formaDesktop === "on";
      if (!enabled || !desktopOn()) return;
      cancelFlight();
      if (phaseRef.current === "linked") {
        if (target.current === wantId) { perchNow(true); return; }
        unlink(false);
      }
      const deadline = performance.now() + 1800;
      let lastBox: WinBox | null = null;
      let stableFrames = 0;
      const tryLink = () => {
        flightRef.current = 0;
        if (!enabled || !desktopOn()) return;
        if (phaseRef.current === "linked") {
          if (target.current === wantId) return;
          unlink(false);
        }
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
    const onUp = (e: PointerEvent) => {
      if (dragCancelled) { dragCancelled = false; drag.current = { ...EMPTY_LINK_DRAG }; return; }
      end({ x: e.clientX, y: e.clientY });
    };
    const cancelDrag = () => {
      cancelAnimationFrame(raf); cancelFlight(); raf = 0; endedGesture = gestureId;
      if (isTraitDragging()) dragCancelled = true;
      const d = drag.current;
      if (!d.on && !d.latched && phaseRef.current !== "hover") return;
      drag.current = { ...EMPTY_LINK_DRAG };
      if (phaseRef.current === "hover") { skin.current?.s.hover(null); target.current = null; clearLinkHint(refs.current.hint); setPhase("idle", null); }
    };
    const onKey = (e: KeyboardEvent) => {
      if (isEscapeBlockedByUi(e)) return;
      if (phaseRef.current === "linked") unlink(true);
      else if (phaseRef.current === "hover") cancelDrag();
    };
    const onBlur = () => cancelDrag();
    const onVisibility = () => { if (document.hidden) cancelDrag(); };
    const flag = new MutationObserver(() => {
      if (isTraitDragging()) {
        if (dragCancelled) return;
        armGesture(); drag.current.on = true; if (phaseRef.current !== "linked" && !raf) raf = requestAnimationFrame(loop);
      } else {
        if (dragCancelled) { dragCancelled = false; drag.current = { ...EMPTY_LINK_DRAG }; return; }
        if (drag.current.on || phaseRef.current === "hover") end();
      }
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

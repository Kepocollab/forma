import { useEffect, useId, useLayoutEffect, useRef, useState, type JSX, type MouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import "@/styles/trait.css";
import "@/styles/traitAccessories.css";
import { TraitFigure } from "./TraitFigure";
import type { TraitActor } from "./traitActor";
import { TraitSendActor } from "./traitSendActor";
import type { TraitBase, TraitCue } from "./traitCues";
import { TraitAccessoryDrawer } from "./accessories/accessoryDrawer";
import { getTraitOutfit, subscribeTraitOutfit } from "./accessories/traitOutfitStore";
import { usePanelPresence } from "@/components/studio/Popup";
import { AVATAR_MENU_EXIT_MS, AvatarSizeMenu } from "./AvatarSizeMenu";
import { applyAvatarZoomVar, readZoomStep, saveZoomStep, ZOOM_STEPS } from "./avatarZoom";

export interface TraitCompanionProps {
  base: TraitBase;
  /** A new object (new key) plays the reaction once. */
  cue?: TraitCue | null;
  /** free: drag anywhere inside `bounds`, then it walks home. leash: an elastic tug from its slot. */
  tether: "free" | "leash" | "stay";
  bounds?: string;
  label: string;
  expanded?: boolean;
  className?: string;
  testId?: string;
  actorRef?: RefObject<TraitActor | null>;
  /** First two clicks of a series, Enter or Space. Spam clicks (>= 3) only spin. */
  onActivate?: () => void;
  /** Native cover prewarm: paint the figure at rest before the actor's ready flag/effect runs. */
  prewarm?: boolean;
}

interface Press { id: number; x: number; y: number; held: boolean; moved: boolean; timer: number; }

const HOLD_MS = 240;
const DRAG_SLOP = 4;
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** The hand-drawn companion as one accessible button: hover, hold, drag, throw, click and spin. */
export function TraitCompanion({ base, cue, tether, bounds, label, expanded, className, testId, actorRef, onActivate, prewarm = false }: TraitCompanionProps): JSX.Element {
  const slotRef = useRef<HTMLButtonElement | null>(null);
  const actor = useRef<TraitActor | null>(null);
  const press = useRef<Press | null>(null);
  const suppressClick = useRef(false);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [menu, setMenu] = useState<{ body: HTMLElement; reach: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuPresent = usePanelPresence(menuOpen, AVATAR_MENU_EXIT_MS);
  const baseRef = useRef(base);
  baseRef.current = base;
  const finishPress = useRef<(id: number | null, cancelled: boolean) => void>(() => {});
  finishPress.current = (id, cancelled) => {
    const p = press.current;
    if (!p || (id !== null && p.id !== id)) return;
    press.current = null;
    window.clearTimeout(p.timer);
    if (p.moved || p.held) { suppressClick.current = true; void actor.current?.release(); }
    else if (cancelled) actor.current?.unpress();
  };
  const movePress = useRef<(id: number, x: number, y: number) => void>(() => {});
  movePress.current = (id, x, y) => {
    const p = press.current;
    if (!p || p.id !== id) return;
    if (!p.moved && Math.hypot(x - p.x, y - p.y) > DRAG_SLOP) {
      p.moved = true;
      window.clearTimeout(p.timer);
      if (!p.held) actor.current?.grab(p.x, p.y);
    }
    if (p.moved) actor.current?.move(x, y);
  };
  const [step, setStep] = useState(readZoomStep);
  const zoom = (next: number) => {
    const at = Math.max(0, Math.min(ZOOM_STEPS.length - 1, next));
    if (at === step) return;
    const scale = ZOOM_STEPS[at] ?? 1;
    setStep(at); saveZoomStep(at); applyAvatarZoomVar(scale);
    void actor.current?.zoomTo(scale);
  };

  useIsoLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;
    const next = new TraitSendActor(slot, { tether, bounds });
    actor.current = next;
    if (actorRef) actorRef.current = next;
    const initZoom = ZOOM_STEPS[readZoomStep()] ?? 1;
    applyAvatarZoomVar(initZoom);
    void next.zoomTo(initZoom, false);
    next.setBase(baseRef.current);
    next.start();
    const drawer = new TraitAccessoryDrawer(slot, {
      onPulse: () => { next.pulse(); },
      onWink: () => { next.cue("wink"); },
    });
    drawer.hydrate(getTraitOutfit());
    const offOutfit = subscribeTraitOutfit((action) => { void drawer.runAction(action); });
    const onMove = (e: PointerEvent): void => {
      drawer.pointCompass(e.clientX, e.clientY);
      if (press.current && (press.current.moved || press.current.held) && e.buttons === 0) { finishPress.current(e.pointerId, false); return; }
      movePress.current(e.pointerId, e.clientX, e.clientY);
    };
    const onWinUp = (e: PointerEvent): void => { finishPress.current(e.pointerId, false); };
    const onWinCancel = (e: PointerEvent): void => { finishPress.current(e.pointerId, true); };
    const onWinBlur = (): void => { finishPress.current(null, true); };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onWinUp);
    window.addEventListener("pointercancel", onWinCancel);
    window.addEventListener("blur", onWinBlur);
    slot.dataset.ready = "true";
    return () => {
      offOutfit();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onWinUp);
      window.removeEventListener("pointercancel", onWinCancel);
      window.removeEventListener("blur", onWinBlur);
      drawer.destroy();
      next.destroy();
      actor.current = null;
      if (actorRef) actorRef.current = null;
      const pending = press.current;
      if (pending) window.clearTimeout(pending.timer);
      press.current = null;
    };
  }, [tether, bounds, actorRef]);

  useEffect(() => { actor.current?.setBase(base); }, [base, tether, bounds]);
  useEffect(() => { if (cue) actor.current?.cue(cue.kind); }, [cue]);

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>): void {
    const current = actor.current;
    if (!current || !event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Uncaptured, the drag still follows moves over the companion. */ }
    const { clientX: x, clientY: y } = event;
    const timer = window.setTimeout(() => {
      const p = press.current;
      if (p && !p.moved) { p.held = true; current.grab(p.x, p.y); }
    }, HOLD_MS);
    press.current = { id: event.pointerId, x, y, held: false, moved: false, timer };
    current.press();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>): void {
    movePress.current(event.pointerId, event.clientX, event.clientY);
  }

  function finish(event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean): void {
    finishPress.current(event.pointerId, cancelled);
  }

  function onClick(event: MouseEvent<HTMLButtonElement>): void {
    if (suppressClick.current) { suppressClick.current = false; return; }
    const current = actor.current;
    if (event.detail === 0) { current?.nudge(); onActivate?.(); return; }
    const combo = current ? current.click() : 1;
    if (combo >= 1 && combo <= 2) onActivate?.();
  }

  return (
    <button ref={slotRef} type="button" className={className ? `trait-slot ${className}` : "trait-slot"}
      data-testid={testId} data-trait-base={base} data-prewarm={prewarm ? "true" : undefined} aria-label={label} aria-expanded={expanded}
      onClick={onClick} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onContextMenu={(e) => {
        e.preventDefault(); e.stopPropagation();
        const body = e.currentTarget.querySelector<HTMLElement>(".trait-body");
        if (body) {
          setMenu({ body, reach: e.currentTarget.offsetWidth * (ZOOM_STEPS[ZOOM_STEPS.length - 1] ?? 1) });
          setMenuOpen(true);
        }
      }}
      onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)}>
      <span className="trait-body" aria-hidden="true"><TraitFigure uid={uid} /></span>
      {menuPresent && menu && <AvatarSizeMenu open={menuOpen} body={menu.body} reach={menu.reach} canGrow={step < ZOOM_STEPS.length - 1} canShrink={step > 0}
        onGrow={() => zoom(step + 1)} onShrink={() => zoom(step - 1)} onClose={() => setMenuOpen(false)} />}
    </button>
  );
}

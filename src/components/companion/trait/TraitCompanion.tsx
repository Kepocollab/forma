import { useEffect, useId, useRef, type JSX, type MouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import "@/styles/trait.css";
import { TraitFigure } from "./TraitFigure";
import { TraitActor } from "./traitActor";
import type { TraitBase, TraitCue } from "./traitCues";

export interface TraitCompanionProps {
  base: TraitBase;
  /** A new object (new key) plays the reaction once. */
  cue?: TraitCue | null;
  /** free: drag anywhere inside `bounds`, then it walks home. leash: an elastic tug from its slot. */
  tether: "free" | "leash";
  bounds?: string;
  label: string;
  expanded?: boolean;
  className?: string;
  testId?: string;
  actorRef?: RefObject<TraitActor | null>;
  /** First click of a series, Enter or Space. Spam clicks only spin. */
  onActivate?: () => void;
}

interface Press { id: number; x: number; y: number; held: boolean; moved: boolean; timer: number; }

const HOLD_MS = 240;
const DRAG_SLOP = 4;

/** The hand-drawn companion as one accessible button: hover, hold, drag, throw, click and spin. */
export function TraitCompanion({ base, cue, tether, bounds, label, expanded, className, testId, actorRef, onActivate }: TraitCompanionProps): JSX.Element {
  const slotRef = useRef<HTMLButtonElement | null>(null);
  const actor = useRef<TraitActor | null>(null);
  const press = useRef<Press | null>(null);
  const suppressClick = useRef(false);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  useEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;
    const next = new TraitActor(slot, { tether, bounds });
    actor.current = next;
    if (actorRef) actorRef.current = next;
    next.start();
    slot.dataset.ready = "true";
    return () => {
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
    const p = press.current;
    if (!p || p.id !== event.pointerId) return;
    if (!p.moved && Math.hypot(event.clientX - p.x, event.clientY - p.y) > DRAG_SLOP) {
      p.moved = true;
      window.clearTimeout(p.timer);
      if (!p.held) actor.current?.grab(p.x, p.y);
    }
    if (p.moved) actor.current?.move(event.clientX, event.clientY);
  }

  function finish(event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean): void {
    const p = press.current;
    if (!p || p.id !== event.pointerId) return;
    press.current = null;
    window.clearTimeout(p.timer);
    if (p.moved || p.held) { suppressClick.current = true; void actor.current?.release(); }
    else if (cancelled) actor.current?.unpress();
  }

  function onClick(event: MouseEvent<HTMLButtonElement>): void {
    if (suppressClick.current) { suppressClick.current = false; return; }
    const current = actor.current;
    if (event.detail === 0) { current?.nudge(); onActivate?.(); return; }
    if ((current ? current.click() : 1) === 1) onActivate?.();
  }

  return (
    <button ref={slotRef} type="button" className={className ? `trait-slot ${className}` : "trait-slot"}
      data-testid={testId} data-trait-base={base} aria-label={label} aria-expanded={expanded}
      onClick={onClick} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)} onLostPointerCapture={(e) => finish(e, true)}>
      <span className="trait-body" aria-hidden="true"><TraitFigure uid={uid} /></span>
    </button>
  );
}

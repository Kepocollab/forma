import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Minus, Plus, Undo2 } from "lucide-react";
import { dialQuantity, turnQuantity, type DialQuantity } from "./dialQuantity";
import { DialFace } from "./DialFace";
import "@/styles/dial.css";

interface Props {
  fr: boolean;
  phrase: string;
  interrupted?: boolean;
  caret?: number;
  onAdjust: (next: string, from: number) => void;
  onPreview: (next?: string) => void;
  onDragChange?: (dragging: boolean) => void;
}

type Turn = {
  pointer: number;
  x: number;
  y: number;
  centerX: number;
  centerY: number;
  angle: number | null;
  sweep: number;
  ticks: number;
  moved: boolean;
  basePhrase: string;
  source: DialQuantity | undefined;
};

// A point on the tilted rim advances the dial by one turn per revolution.
function angleAt(x: number, y: number) {
  const a = 0.594 * x + 0.555 * y;
  const b = -0.315 * x + 0.9 * y;
  return (Math.atan2(b, a) * 180) / Math.PI;
}

export function WorkshopMark({ fr, phrase, caret, interrupted, onAdjust, onPreview, onDragChange }: Props) {
  const control = useRef<HTMLButtonElement>(null);
  const hand = useRef<Turn | null>(null);
  const wheelAcc = useRef(0);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [undo, setUndo] = useState<{ before: string; after: string; from: number }>();
  const [rotation, setRotation] = useState(0);
  const moved = useRef(false);

  const q = interrupted ? undefined : dialQuantity(phrase, caret);
  const activeSource = hand.current ? hand.current.source : q;
  const activePhrase = hand.current ? hand.current.basePhrase : phrase;
  const turns = preview ?? 0;
  const visible = turns && activeSource
    ? dialQuantity(turnQuantity(activePhrase, activeSource, turns), activeSource.from)
    : activeSource;
  const canUndo = !!undo && undo.after === phrase;

  const onPreviewRef = useRef(onPreview);
  const onAdjustRef = useRef(onAdjust);
  const onDragChangeRef = useRef(onDragChange);
  onPreviewRef.current = onPreview;
  onAdjustRef.current = onAdjust;
  onDragChangeRef.current = onDragChange;

  const liveRef = useRef({ q, phrase, interrupted });
  liveRef.current = { q, phrase, interrupted };

  function cancelDrag() {
    const held = hand.current;
    if (!held) return;
    hand.current = null;
    moved.current = true;
    onDragChangeRef.current?.(false);
    if (control.current?.hasPointerCapture?.(held.pointer)) {
      try { control.current.releasePointerCapture(held.pointer); } catch { /* ignore */ }
    }
    setPreview(null);
    onPreviewRef.current();
  }

  // Only cancel an active drag on window blur / hidden tab — NEVER on textarea preview updates.
  useLayoutEffect(() => {
    const hidden = () => { if (document.hidden) cancelDrag(); };
    window.addEventListener("blur", cancelDrag);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", cancelDrag);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  useLayoutEffect(() => {
    if (interrupted && hand.current) cancelDrag();
  }, [interrupted]);

  function change(ticks: number) {
    const target = liveRef.current.q;
    const base = liveRef.current.phrase;
    if (!target || ticks === 0) return;
    const next = turnQuantity(base, target, ticks);
    if (next === base) return;
    setUndo({ before: base, after: next, from: target.from });
    onAdjustRef.current(next, target.from);
  }

  // Free mouse wheel scrolling over the dial spins it smoothly without scrolling the page.
  useEffect(() => {
    const node = control.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (liveRef.current.interrupted) return;
      event.preventDefault();
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : -event.deltaX;
      wheelAcc.current += delta;
      const steps = Math.trunc(wheelAcc.current / 28);
      if (steps === 0) return;
      wheelAcc.current -= steps * 28;
      const ticks = -steps;
      if (liveRef.current.q) change(ticks);
      else setRotation((r) => r + 6 * ticks);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);

  function reset() {
    if (!canUndo) return;
    setUndo(undefined);
    onAdjustRef.current(undo.before, undo.from);
    control.current?.focus({ preventScroll: true });
  }

  function lift(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0 || hand.current) return;
    const box = e.currentTarget.getBoundingClientRect();
    const axleBox = e.currentTarget.querySelector<SVGGElement>(".fk-axle")?.getBoundingClientRect();
    const x = e.clientX, y = e.clientY;
    const centerX = axleBox && axleBox.width > 0 ? axleBox.left + axleBox.width * 0.5 : box.left + box.width * 0.5;
    const centerY = axleBox && axleBox.height > 0 ? axleBox.top + axleBox.height * 0.5 : box.top + box.height * 0.438;
    const angle = Math.hypot(x - centerX, y - centerY) < box.width * 0.095 ? null : angleAt(x - centerX, y - centerY);
    moved.current = false;
    hand.current = { pointer: e.pointerId, x, y, centerX, centerY, angle, moved: false, sweep: 0, ticks: 0, basePhrase: phrase, source: q };
    onDragChangeRef.current?.(true);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { hand.current = null; onDragChangeRef.current?.(false); }
  }

  function move(e: PointerEvent<HTMLButtonElement>) {
    const h = hand.current;
    if (!h || h.pointer !== e.pointerId) return;
    const dx = e.clientX - h.x, dy = e.clientY - h.y;
    if (!h.moved && Math.hypot(dx, dy) < 4) return;
    h.moved = true;
    moved.current = true;
    if (h.angle === null) h.sweep = (Math.abs(dx) >= Math.abs(dy) ? dx : -dy) * 0.8;
    else {
      const next = angleAt(e.clientX - h.centerX, e.clientY - h.centerY);
      h.sweep += ((next - h.angle + 540) % 360) - 180;
      h.angle = next;
    }
    const ticks = Math.round(h.sweep / 6);
    if (ticks !== h.ticks) {
      h.ticks = ticks;
      if (h.source) onPreviewRef.current(turnQuantity(h.basePhrase, h.source, ticks));
      setPreview(ticks);
    }
  }

  function commit(e: PointerEvent<HTMLButtonElement>) {
    const h = hand.current;
    if (!h || h.pointer !== e.pointerId) return;
    hand.current = null;
    onDragChangeRef.current?.(false);
    setPreview(null);
    onPreviewRef.current();
    if (control.current?.hasPointerCapture?.(h.pointer)) {
      try { control.current.releasePointerCapture(h.pointer); } catch { /* ignore */ }
    }
    if (!h.moved) return;
    if (h.source) {
      const next = turnQuantity(h.basePhrase, h.source, h.ticks);
      if (next !== h.basePhrase) {
        setUndo({ before: h.basePhrase, after: next, from: h.source.from });
        onAdjustRef.current(next, h.source.from);
      }
    } else if (h.ticks !== 0) {
      setRotation((r) => r + 6 * h.ticks);
    }
  }

  function keys(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "Escape" && hand.current) { cancelDrag(); e.preventDefault(); return; }
    if (!q || hand.current) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && canUndo) { e.preventDefault(); reset(); return; }
    const step: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 };
    if (step[e.key]) { e.preventDefault(); change(step[e.key]!); }
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); change(e.key === "Home" ? -q.units : q.max - q.units); }
  }

  const idle = fr ? "Déplier la molette" : "Open the dial";
  const tip = fr ? "Écris un montant ou une durée pour l’ajuster ici." : "Type an amount or a duration to adjust it here.";
  const position = useRef(30);
  const aim = visible ? (visible.units % 60) * 6 : 30 + rotation + turns * 6;
  const motion = aim + 360 * Math.round((position.current - aim) / 360);
  useLayoutEffect(() => { position.current = motion; }, [motion]);

  const displayInk = activeSource?.ink;
  const rotate = { "--mark-spin": `${motion}deg`, "--mark-ink": displayInk ? `var(--ink-${displayInk})` : "transparent" } as CSSProperties;

  return (
    <div className="fk-object"
      data-active={!!activeSource} data-focus={!!phrase} data-interrupted={!!interrupted}>
      <button ref={control} type="button" className="fs-workshop-mark forma-focus-glow" data-testid="workshop-object" style={rotate}
        disabled={interrupted} aria-hidden={interrupted || undefined} data-held={preview !== null} data-open={!interrupted && !activeSource && open}
        role={activeSource ? "spinbutton" : undefined} aria-pressed={activeSource ? undefined : open}
        aria-label={activeSource ? (fr ? "Quantité dans la demande" : "Quantity in the prompt") : idle}
        aria-description={activeSource ? (fr
          ? "Tourne ou utilise les flèches. Choisis une autre quantité dans ta phrase pour la régler."
          : "Turn or use the arrows. Select another quantity in your request to adjust it.") : undefined}
        aria-valuemin={activeSource ? 0 : undefined} aria-valuemax={activeSource ? activeSource.max / activeSource.scale : undefined}
        aria-valuenow={visible ? visible.units / visible.scale : undefined} aria-valuetext={visible?.label}
        onPointerDown={lift} onPointerMove={move} onPointerUp={commit} onPointerCancel={commit} onLostPointerCapture={commit} onKeyDown={keys}
        onClick={(e) => { if (!moved.current || e.detail === 0) { if (activeSource) change(1); else setOpen(!open); } moved.current = false; }}>
        <DialFace label={visible?.label} />
      </button>
      <div className="fk-tools">
        {activeSource ? (
          <>
            <button type="button" className="forma-press forma-focus-glow" data-testid="dial-minus" disabled={activeSource.units === 0}
              aria-label={fr ? "Diminuer" : "Decrease"} onClick={() => change(-1)}><Minus size={17} /></button>
            <output aria-live="polite">
              <span aria-hidden="true">{fr ? "Tourne pour ajuster" : "Turn to adjust"}</span>
              <span className="sr-only">{visible?.label}</span>
            </output>
            <button type="button" className="forma-press forma-focus-glow" data-testid="dial-plus" disabled={activeSource.units === activeSource.max}
              aria-label={fr ? "Augmenter" : "Increase"} onClick={() => change(1)}><Plus size={17} /></button>
            <button type="button" className="forma-press forma-focus-glow" data-testid="dial-reset" disabled={!canUndo} onClick={reset}
              aria-label={fr ? "Annuler le réglage" : "Undo adjustment"}><Undo2 size={17} /></button>
          </>
        ) : !interrupted ? (
          open ? <span role="status">{tip}</span> : (
            <span className="text-[12px] text-[var(--fg-muted)]">{fr ? "Choisis une phrase ou écris un chiffre" : "Pick a phrase or type a number"}</span>
          )
        ) : null}
      </div>
    </div>
  );
}

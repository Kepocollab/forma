import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { Schedule } from "./schedule";
import { dragMinutes, visibleSlots } from "./timeline";

interface TrackProps {
  result: Schedule;
  index: number;
  minutes: number;
  adjustable: boolean;
  label: string;
  split: boolean;
  span: number;
  onDrag: (extent: number | null) => void;
  onMinutes: (minutes: number) => void;
}

/** One true-time lane. While dragging, coordinates stay anchored to the initial time window. */
export function DayTrack({ result, index, minutes, label, adjustable, split, span, onDrag, onMinutes }: TrackProps) {
  const grip = useRef<{ x: number; width: number; minutes: number; end: number } | null>(null);
  const position = (time: number) => Math.min(100, Math.max(0, ((time - result.start) / span) * 100));
  const clip = (start: number, end: number, radius: number) => ({
    clipPath: `inset(0 ${100 - position(end)}% 0 ${position(start)}% round ${radius}px)`,
  });
  const slots = visibleSlots(result, index);
  const end = slots.at(-1)?.end ?? result.start;

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!adjustable || event.button !== 0 || !event.isPrimary) return;
    const track = event.currentTarget;
    const width = track.getBoundingClientRect().width;
    if (!width) return;
    track.setPointerCapture(event.pointerId);
    grip.current = { x: event.clientX, width, end, minutes };
    onDrag(span);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = grip.current;
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const next = start.end + (event.clientX - start.x) * span / start.width;
    const value = dragMinutes(start.end, start.minutes, next, split ? result.busy : []);
    if (value !== minutes) onMinutes(value);
  }
  function stop(event: PointerEvent<HTMLDivElement>) {
    if (!grip.current) return;
    const was = grip.current;
    grip.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (event.type === "pointercancel") onMinutes(was.minutes);
    onDrag(null);
  }
  function step(event: KeyboardEvent<HTMLDivElement>) {
    if (!adjustable) return;
    const delta = event.shiftKey ? 5 : 1;
    const changes: Record<string, number> = {
      ArrowRight: delta, ArrowUp: delta, ArrowLeft: -delta, ArrowDown: -delta,
      PageUp: 15, PageDown: -15, Home: 1 - minutes, End: 1440 - minutes,
    };
    const by = changes[event.key];
    if (by === undefined) return;
    event.preventDefault();
    onMinutes(Math.min(1440, Math.max(1, minutes + by)));
  }
  const drag = adjustable ? {
    role: "slider", tabIndex: 0, "aria-label": label, "aria-valuemin": 1, "aria-valuemax": 1440,
    "aria-valuenow": minutes, "aria-valuetext": `${minutes} min`,
    onPointerDown: begin, onPointerMove: move, onPointerUp: stop,
    onPointerCancel: stop, onLostPointerCapture: stop, onKeyDown: step,
  } : {};
  return (
    <div {...drag} className="dy-track">
      {result.busy.map((block, i) => <span className="dy-busy" key={i} style={clip(block.start, block.end, 0)} />)}
      {slots.map((slot, i) => <span className="dy-interval" data-late={slot.late} key={i} style={clip(slot.start, slot.end, 5)} />)}
      {result.deadline !== null && <span className="dy-pin" style={{ transform: `translateX(${position(result.deadline)}%)` }} />}
      {adjustable && <span className="dy-grip" style={{ transform: `translateX(${position(end)}%)` }} />}
    </div>
  );
}

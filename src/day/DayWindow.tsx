import { clock } from "./clock";
import type { Schedule } from "./schedule";

interface Props {
  plan: Schedule;
  fr: boolean;
  onStart: (time: string) => void;
  onDeadline: (time: string) => void;
}

/** The first empty row is a real time window, replaced by the user's first task. */
export function DayWindow({ plan, fr, onStart, onDeadline }: Props) {
  const { start, deadline, busy } = plan;
  const percent = (minute: number) => 100 * minute / 1439;
  const mask = (from: number, to: number) => `inset(0 ${100 - percent(to)}% 0 ${percent(from)}% round 6px)`;
  return (
    <div className="dy-day-rail">
      <div className="dy-day-ticks" aria-hidden="true">
        {["00", "06", "12", "18", "24"].map((hour) => <span key={hour}>{hour}</span>)}
      </div>
      <div className="dy-day-slots" aria-hidden="true">
        <span className="dy-free" style={{ clipPath: mask(start, deadline) }} />
        {busy.map(({ start: a, end: b }, i) => <span key={i} className="dy-unavailable" style={{ clipPath: mask(a, b) }} />)}
      </div>
      <input aria-label={fr ? "Ajuster le début" : "Adjust start"} aria-valuetext={clock(start)}
        type="range" min={0} max={1439} value={start} onChange={(e) => onStart(clock(Math.min(deadline - 1, e.target.valueAsNumber)))} />
      <input aria-label={fr ? "Ajuster la limite" : "Adjust deadline"} aria-valuetext={clock(deadline)}
        type="range" min={0} max={1439} value={deadline} onChange={(e) => onDeadline(clock(Math.max(start + 1, e.target.valueAsNumber)))} />
    </div>
  );
}

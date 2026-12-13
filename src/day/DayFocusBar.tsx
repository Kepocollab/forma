import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";

interface DayFocusBarProps {
  fr: boolean;
  nextTaskLabel?: string;
}

function nowClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Compact live focus timer anchored to the next unfinished task in DayPlanner. */
export function DayFocusBar({ fr, nextTaskLabel }: DayFocusBarProps) {
  const [presetMin, setPresetMin] = useState<15 | 25>(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [clockText, setClockText] = useState(nowClock);

  useEffect(() => {
    const id = window.setInterval(() => setClockText(nowClock()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  function selectPreset(minutes: 15 | 25) {
    setRunning(false);
    setPresetMin(minutes);
    setSecondsLeft(minutes * 60);
  }

  return (
    <div className="dy-focus-bar" data-testid="day-focus-bar" data-running={running || undefined}>
      <div className="dy-focus-meta">
        <span className="dy-focus-now">{fr ? `Maintenant ${clockText}` : `Now ${clockText}`}</span>
        {nextTaskLabel ? <span className="dy-focus-task">{nextTaskLabel}</span> : null}
      </div>
      <div className="dy-focus-controls">
        {([15, 25] as const).map((min) => (
          <button key={min} type="button" className="dy-preset forma-press" aria-pressed={presetMin === min}
            onClick={() => selectPreset(min)}>
            {min}m
          </button>
        ))}
        <span className="dy-focus-clock tabular-nums" data-testid="day-focus-clock">{formatTimer(secondsLeft)}</span>
        <button type="button" data-testid="day-focus-toggle" className="dy-focus-btn forma-press"
          aria-label={running ? (fr ? "Pause" : "Pause") : (fr ? "Démarrer le focus" : "Start focus")}
          onClick={() => {
            if (secondsLeft === 0) setSecondsLeft(presetMin * 60);
            setRunning((r) => !r);
          }}>
          {running ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
          <span>{running ? (fr ? "Pause" : "Pause") : (fr ? "Focus" : "Focus")}</span>
        </button>
        {secondsLeft !== presetMin * 60 && (
          <button type="button" data-testid="day-focus-reset" className="dy-focus-reset forma-press"
            aria-label={fr ? "Réinitialiser le minuteur" : "Reset timer"}
            onClick={() => selectPreset(presetMin)}>
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

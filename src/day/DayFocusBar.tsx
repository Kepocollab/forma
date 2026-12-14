import { Check, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";

interface DayFocusBarProps {
  fr: boolean;
  workspaceId?: string;
  nextTaskLabel?: string;
  onMarkDone?: () => void;
}

interface FocusSnapshot {
  presetMin: 15 | 25;
  running: boolean;
  endAtMs: number | null;
  remainingSec: number;
  completed: boolean;
}

const STORAGE_PREFIX = "forma-day-focus-v1:";

function defaultSnapshot(presetMin: 15 | 25 = 25): FocusSnapshot {
  return { presetMin, running: false, endAtMs: null, remainingSec: presetMin * 60, completed: false };
}

function readFocus(workspaceId?: string): FocusSnapshot {
  if (!workspaceId || typeof window === "undefined") return defaultSnapshot();
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return defaultSnapshot();
    const parsed = JSON.parse(raw) as Partial<FocusSnapshot>;
    const presetMin: 15 | 25 = parsed.presetMin === 15 ? 15 : 25;
    if (parsed.running && typeof parsed.endAtMs === "number" && Number.isFinite(parsed.endAtMs)) {
      const left = Math.max(0, Math.ceil((parsed.endAtMs - Date.now()) / 1000));
      if (left <= 0) return { presetMin, running: false, endAtMs: null, remainingSec: 0, completed: true };
      return { presetMin, running: true, endAtMs: parsed.endAtMs, remainingSec: left, completed: false };
    }
    const maxSec = presetMin * 60;
    const sec = typeof parsed.remainingSec === "number" && Number.isFinite(parsed.remainingSec)
      ? Math.max(0, Math.min(maxSec, Math.round(parsed.remainingSec))) : maxSec;
    return { presetMin, running: false, endAtMs: null, remainingSec: sec, completed: sec === 0 && Boolean(parsed.completed) };
  } catch {
    return defaultSnapshot();
  }
}

function writeFocus(workspaceId: string | undefined, next: FocusSnapshot): void {
  if (!workspaceId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${workspaceId}`, JSON.stringify(next));
  } catch {
    /* Ignore storage quota errors in ephemeral/private contexts. */
  }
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
export function DayFocusBar({ fr, workspaceId, nextTaskLabel, onMarkDone }: DayFocusBarProps) {
  const [focus, setFocus] = useState<FocusSnapshot>(() => readFocus(workspaceId));
  const [clockText, setClockText] = useState(nowClock);

  useEffect(() => {
    setFocus(readFocus(workspaceId));
  }, [workspaceId]);

  useEffect(() => {
    const id = window.setInterval(() => setClockText(nowClock()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!focus.running || focus.endAtMs === null) return;
    const endAt = focus.endAtMs;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      if (left <= 0) {
        const done: FocusSnapshot = { presetMin: focus.presetMin, running: false, endAtMs: null, remainingSec: 0, completed: true };
        writeFocus(workspaceId, done);
        setFocus(done);
      } else {
        setFocus((prev) => (prev.remainingSec === left ? prev : { ...prev, remainingSec: left }));
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [focus.running, focus.endAtMs, focus.presetMin, workspaceId]);

  function commit(next: FocusSnapshot) {
    writeFocus(workspaceId, next);
    setFocus(next);
  }

  function selectPreset(minutes: 15 | 25) {
    commit(defaultSnapshot(minutes));
  }

  function toggleTimer() {
    if (focus.running) {
      const left = focus.endAtMs !== null ? Math.max(0, Math.ceil((focus.endAtMs - Date.now()) / 1000)) : focus.remainingSec;
      commit({ presetMin: focus.presetMin, running: false, endAtMs: null, remainingSec: left, completed: left === 0 });
      return;
    }
    const sec = focus.remainingSec > 0 ? focus.remainingSec : focus.presetMin * 60;
    commit({ presetMin: focus.presetMin, running: true, endAtMs: Date.now() + sec * 1000, remainingSec: sec, completed: false });
  }

  return (
    <div className="dy-focus-bar" data-testid="day-focus-bar" data-running={focus.running || undefined}>
      <div className="dy-focus-meta">
        {focus.completed && focus.remainingSec === 0 ? (
          <span className="dy-focus-status" role="status" data-testid="day-focus-status">
            {fr ? "Session terminée" : "Focus complete"}
          </span>
        ) : (
          <span className="dy-focus-now">{fr ? `Maintenant ${clockText}` : `Now ${clockText}`}</span>
        )}
        {nextTaskLabel ? (
          onMarkDone ? (
            <div className="dy-focus-task-row">
              <span className="dy-focus-task" title={nextTaskLabel} aria-live="polite" aria-atomic="true">
                <span className="dy-focus-kicker">{fr ? "À suivre" : "Up next"} · </span>{nextTaskLabel}
              </span>
              <button type="button" data-testid="day-focus-mark-done" className="dy-focus-done forma-press"
                aria-label={fr ? `Terminer ${nextTaskLabel}` : `Mark ${nextTaskLabel} done`}
                onClick={onMarkDone}>
                <Check size={14} aria-hidden="true" />
                <span>{fr ? "Terminer" : "Mark done"}</span>
              </button>
            </div>
          ) : <span className="dy-focus-task" title={nextTaskLabel}>{nextTaskLabel}</span>
        ) : null}
      </div>
      <div className="dy-focus-controls">
        {([15, 25] as const).map((min) => (
          <button key={min} type="button" className="dy-preset forma-press" aria-pressed={focus.presetMin === min}
            onClick={() => selectPreset(min)}>
            {min} min
          </button>
        ))}
        <span className="dy-focus-clock tabular-nums" data-testid="day-focus-clock">{formatTimer(focus.remainingSec)}</span>
        <button type="button" data-testid="day-focus-toggle" className="dy-focus-btn forma-press"
          aria-label={focus.running ? (fr ? "Pause" : "Pause") : (fr ? "Démarrer le focus" : "Start focus")}
          onClick={toggleTimer}>
          {focus.running ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
          <span>{focus.running ? (fr ? "Pause" : "Pause") : (fr ? "Focus" : "Focus")}</span>
        </button>
        {focus.remainingSec !== focus.presetMin * 60 && (
          <button type="button" data-testid="day-focus-reset" className="dy-focus-reset forma-press"
            aria-label={fr ? "Réinitialiser le minuteur" : "Reset timer"}
            onClick={() => selectPreset(focus.presetMin)}>
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

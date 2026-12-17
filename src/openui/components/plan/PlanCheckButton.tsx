import { useOpticalWave } from "@/hooks/useOpticalWave";
import type { PlanLang, ScheduledTask, TaskStatus } from "@/plan/planTypes";

export interface PlanCheckButtonProps {
  task: Pick<ScheduledTask, "id" | "name" | "status">;
  lang: PlanLang;
  readOnly?: boolean;
  onToggle: (next: TaskStatus) => void;
  compact?: boolean;
  label?: string;
  className?: string;
}

/**
 * Unmistakable 1-click completion checkbox used uniformly across all 6 ProjectPlan views
 * and the bottom selected-task bar. Stops pointer/mouse propagation so it never triggers drags.
 */
export function PlanCheckButton({
  task,
  lang,
  readOnly = false,
  onToggle,
  compact = false,
  label,
  className = "",
}: PlanCheckButtonProps) {
  const done = task.status === "done";
  const wave = useOpticalWave("positive");
  const fr = lang === "fr";
  const ariaLabel = fr
    ? done
      ? `Marquer ${task.name} à faire`
      : `Marquer ${task.name} comme terminé`
    : done
      ? `Mark ${task.name} as to do`
      : `Mark ${task.name} as done`;

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={ariaLabel}
      disabled={readOnly}
      data-plan-no-drag="true"
      data-compact={compact ? "true" : undefined}
      data-checked={done ? "true" : "false"}
      className={`fp-check forma-wave-row forma-press ${className}`.trim()}
      onPointerDown={(event) => {
        event.stopPropagation();
        wave.onPointerDown(event);
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (readOnly) return;
        const next: TaskStatus = done ? "todo" : "done";
        wave.trigger(event, next === "done" ? "positive" : "signal");
        onToggle(next);
      }}
    >
      <span className={`fp-check-box${done ? " forma-tick-pop" : ""}`} aria-hidden="true" data-checked={done ? "true" : "false"}>
        <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path
            d="M2.5 6.2 L4.8 8.4 L9.5 3.6"
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={done ? "forma-tick-draw" : "forma-tick"}
          />
        </svg>
      </span>
      {label ? <span className="fp-check-label">{label}</span> : null}
    </button>
  );
}

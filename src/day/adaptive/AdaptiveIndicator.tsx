import "@/styles/adaptiveWorkspace.css";
import { taskRepresentationCount } from "@/entities/dispatcher";
import type { EntityGraph } from "@/entities/types";

export interface AdaptiveIndicatorProps {
  graph: EntityGraph;
  lang: "fr" | "en";
}

function formatPlannedHours(totalMinutes: number, lang: "fr" | "en"): string {
  if (totalMinutes <= 0) return lang === "fr" ? "0 h" : "0h";
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return lang === "fr" ? `${hours} h` : `${hours}h`;
  return `${hours}h${String(mins).padStart(2, "0")}`;
}

export function AdaptiveIndicator({ graph, lang }: AdaptiveIndicatorProps) {
  const card = graph.visuals.layout.cards.find((c) => c.kind === "indicator");
  const visible = card ? card.visible : graph.visuals.layout.showProgressIndicator;
  if (!visible) return null;

  const fr = lang === "fr";
  const totalTasks = graph.tasks.length;
  const doneTasks = graph.tasks.filter((t) => t.status === "done").length;
  const ratio = totalTasks > 0 ? doneTasks / totalTasks : 0;
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - ratio);

  const plannedMinutes = graph.timeBlocks.reduce((sum, b) => sum + Math.max(0, b.endMin - b.startMin), 0);
  const multiLinkedCount = graph.tasks.filter((t) => taskRepresentationCount(graph, t.id) > 1).length;

  return (
    <section
      className="ad-panel ad-ind-card"
      data-testid="adaptive-indicator"
      aria-label={fr ? "Indicateur de progression" : "Progress indicator"}
    >
      <div className="ad-ind-body">
        <svg
          width="48"
          height="48"
          viewBox="0 0 48 48"
          className="ad-ind-ring shrink-0"
          role="img"
          aria-label={fr ? `${doneTasks} sur ${totalTasks} tâches terminées` : `${doneTasks} of ${totalTasks} tasks completed`}
        >
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke="var(--line-strong)"
            strokeWidth="4"
          />
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke={doneTasks > 0 && doneTasks === totalTasks ? "var(--positive)" : "var(--signal)"}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform="rotate(-90 24 24)"
            className="ad-ind-arc"
          />
          <text
            x="24"
            y="24"
            textAnchor="middle"
            dominantBaseline="central"
            fill="var(--fg)"
            fontSize="12"
            fontWeight="620"
            className="tabular-nums"
          >
            {Math.round(ratio * 100)}%
          </text>
        </svg>

        <div className="ad-ind-stats">
          <div className="ad-ind-stat">
            <span className="ad-ind-val tabular-nums">{doneTasks}/{totalTasks}</span>
            <span className="ad-ind-lbl">{fr ? "Terminées" : "Completed"}</span>
          </div>
          <div className="ad-ind-stat">
            <span className="ad-ind-val tabular-nums">{formatPlannedHours(plannedMinutes, lang)}</span>
            <span className="ad-ind-lbl">{fr ? "Planifiées" : "Planned"}</span>
          </div>
          <div className="ad-ind-stat">
            <span className="ad-ind-val tabular-nums">{multiLinkedCount}</span>
            <span className="ad-ind-lbl">{fr ? "Liées" : "Linked"}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

import type { PlanLang, PlanView, TaskStatus } from "@/plan/planTypes";

export interface PlanLabels {
  release: string;
  finish: string;
  views: Record<PlanView, string>;
  view: string;
  purposes: Record<PlanView, string>;
  lanes: Record<TaskStatus, string>;
  doneCount: (n: number, total?: number) => string;
  days: (n: number) => string;
  daysShort: (n: number) => string;
  deltaLong: (n: number) => string;
  onTrack: string;
  targetDate: string;
  slackText: (slack: number | null) => string;
  markDone: string;
  markedDone: string;
  milestone: string;
  previousStep: string;
  nextStep: string;
  shorter: string;
  longer: string;
  dragHint: string;
  resizeHint: string;
  laneHint: string;
  milestoneHint: (other: string) => string;
  sceneLabel: string;
  invalidPlan: string;
}

const FR: PlanLabels = {
  release: "Sortie prévue",
  finish: "Fin prévue",
  views: { diagram: "Diagramme", planning: "Planning", blocks: "Blocs", kanban: "Kanban", calendar: "Calendrier", mindmap: "Carte mentale" },
  view: "Vue",
  purposes: { diagram: "Dépendances", planning: "Délais", blocks: "Durées", kanban: "Avancement", calendar: "Dates", mindmap: "Liens" },
  lanes: { todo: "À faire", doing: "En cours", done: "Terminé" },
  doneCount: (n, total) => (total !== undefined ? `${n} / ${total} terminé${n > 1 ? "s" : ""}` : `${n} ${n > 1 ? "tâches terminées" : "tâche terminée"}`),
  days: (n) => (n === 1 ? "1 jour" : `${n} jours`),
  daysShort: (n) => `${n} j`,
  deltaLong: (n) => {
    if (n === 0) return "";
    const abs = Math.abs(n);
    return `${n > 0 ? "+" : "−"}${abs} ${abs === 1 ? "jour" : "jours"}`;
  },
  onTrack: "Dans les temps",
  targetDate: "Date cible",
  slackText: (slack) => (slack === null ? "Jalon" : slack === 0 ? "Critique" : slack === 1 ? "1 j de marge" : `${slack} j de marge`),
  markDone: "Terminer",
  markedDone: "Terminé",
  milestone: "Jalon",
  previousStep: "Étape précédente",
  nextStep: "Étape suivante",
  shorter: "Raccourcir d’un jour",
  longer: "Allonger d’un jour",
  dragHint: "flèches pour modifier",
  resizeHint: "glisser pour ajuster la durée",
  laneHint: "flèches gauche et droite pour déplacer",
  milestoneHint: (other) => `passer en ${other.toLowerCase()}`,
  sceneLabel: "Dépendances du projet",
  invalidPlan: "Planning invalide",
};

const EN: PlanLabels = {
  release: "Planned launch",
  finish: "Planned finish",
  views: { diagram: "Diagram", planning: "Schedule", blocks: "Blocks", kanban: "Kanban", calendar: "Calendar", mindmap: "Mind map" },
  view: "View",
  purposes: { diagram: "Dependencies", planning: "Deadlines", blocks: "Duration", kanban: "Progress", calendar: "Dates", mindmap: "Links" },
  lanes: { todo: "To do", doing: "Doing", done: "Done" },
  doneCount: (n, total) => (total !== undefined ? `${n} / ${total} done` : `${n} ${n === 1 ? "task done" : "tasks done"}`),
  days: (n) => (n === 1 ? "1 day" : `${n} days`),
  daysShort: (n) => `${n} d`,
  deltaLong: (n) => {
    if (n === 0) return "";
    const abs = Math.abs(n);
    return `${n > 0 ? "+" : "−"}${abs} ${abs === 1 ? "day" : "days"}`;
  },
  onTrack: "On track",
  targetDate: "Target date",
  slackText: (slack) => (slack === null ? "Milestone" : slack === 0 ? "Critical" : slack === 1 ? "1 day slack" : `${slack} days slack`),
  markDone: "Mark done",
  markedDone: "Done",
  milestone: "Milestone",
  previousStep: "Previous stage",
  nextStep: "Next stage",
  shorter: "One day shorter",
  longer: "One day longer",
  dragHint: "arrow keys to edit",
  resizeHint: "drag to resize duration",
  laneHint: "left and right arrows to move",
  milestoneHint: (other) => `switch to ${other.toLowerCase()}`,
  sceneLabel: "Project dependencies",
  invalidPlan: "Invalid plan",
};

export function planLabels(lang: PlanLang): PlanLabels {
  return lang === "fr" ? FR : EN;
}

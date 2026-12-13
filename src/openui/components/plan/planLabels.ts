import type { PlanLang, PlanView, TaskStatus } from "@/plan/planTypes";

export interface PlanLabels {
  release: string;
  finish: string;
  views: Record<PlanView, string>;
  view: string;
  purposes: Record<PlanView, string>;
  lanes: Record<TaskStatus, string>;
  doneCount: (n: number) => string;
  days: (n: number) => string;
  blockLegend: string;
  previousStep: string;
  nextStep: string;
  shorter: string;
  longer: string;
  dragHint: string;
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
  purposes: { diagram:"Dépendances", planning:"Délais", blocks:"Durées", kanban:"Avancement", calendar:"Dates", mindmap:"Liens" },
  lanes: { todo: "À faire", doing: "En cours", done: "Terminé" },
  doneCount: (n) => `${n} ${n > 1 ? "tâches terminées" : "tâche terminée"}`,
  days: (n) => (n === 1 ? "1 jour" : `${n} jours`),
  blockLegend: "1 bloc = 1 jour",
  previousStep: "Étape précédente",
  nextStep: "Étape suivante",
  shorter: "Raccourcir d’un jour",
  longer: "Allonger d’un jour",
  dragHint: "flèches pour modifier",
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
  purposes: { diagram:"Dependencies", planning:"Deadlines", blocks:"Duration", kanban:"Progress", calendar:"Dates", mindmap:"Links" },
  lanes: { todo: "To do", doing: "Doing", done: "Done" },
  doneCount: (n) => `${n} ${n === 1 ? "task done" : "tasks done"}`,
  days: (n) => (n === 1 ? "1 day" : `${n} days`),
  blockLegend: "1 block = 1 day",
  previousStep: "Previous stage",
  nextStep: "Next stage",
  shorter: "One day shorter",
  longer: "One day longer",
  dragHint: "arrow keys to edit",
  laneHint: "left and right arrows to move",
  milestoneHint: (other) => `switch to ${other.toLowerCase()}`,
  sceneLabel: "Project dependencies",
  invalidPlan: "Invalid plan",
};

export function planLabels(lang: PlanLang): PlanLabels {
  return lang === "fr" ? FR : EN;
}

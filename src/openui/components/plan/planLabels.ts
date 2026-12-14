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
  /** One plain-human verdict, never a cryptic fragment. */
  verdictLate: (n: number) => string;
  verdictEarly: (n: number) => string;
  verdictOnTarget: string;
  verdictComputed: string;
  /** One calm, restrained gesture hint per perspective. */
  gestures: Record<PlanView, string>;
  /** Live consequence of a duration edit, in plain words. */
  evalDays: (name: string, days: number, date: string) => string;
  /** Live consequence of a status edit, with the running completion count. */
  evalStatus: (name: string, status: TaskStatus, done: number, total: number) => string;
  durationGroup: string;
  /** Poka-yoke: what to do when a drag stops at the visible scale. */
  stepHint: string;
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
  verdictLate: (n) => `${n} ${n === 1 ? "jour" : "jours"} de retard sur la cible`,
  verdictEarly: (n) => `${n} ${n === 1 ? "jour" : "jours"} d’avance sur la cible`,
  verdictOnTarget: "Pile sur la cible",
  verdictComputed: "Fin calculée d’après les durées",
  gestures: {
    diagram: "Tire le bord d’une barre pour ajuster la durée · Clic pour inspecter.",
    planning: "Tire le bord d’une barre pour ajuster la durée · Coche pour valider.",
    blocks: "Tire le haut d’une colonne pour changer sa durée, ou coche pour valider.",
    kanban: "Glisse une carte d’une colonne à l’autre, ou coche pour valider.",
    calendar: "Clique un bloc pour le sélectionner, ou coche pour valider.",
    mindmap: "Coche une tâche pour la valider, ou clique pour la sélectionner.",
  },
  evalDays: (name, days, date) => `${name} : ${days} j · Livraison le ${date}`,
  evalStatus: (name, status, done, total) => `${name} ${status === "done" ? "terminée" : status === "doing" ? "en cours" : "à refaire"} (${done}/${total})`,
  durationGroup: "Durée",
  stepHint: "Utilise + pour aller plus loin",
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
  verdictLate: (n) => `${n} ${n === 1 ? "day" : "days"} behind target`,
  verdictEarly: (n) => `${n} ${n === 1 ? "day" : "days"} ahead of target`,
  verdictOnTarget: "Right on target",
  verdictComputed: "Finish computed from task durations",
  gestures: {
    diagram: "Drag any bar edge to resize · Click to inspect.",
    planning: "Drag a bar edge to resize · Check to complete.",
    blocks: "Drag a column top to resize duration, or check off a task.",
    kanban: "Drag a card between columns, or check it off.",
    calendar: "Click a block to select it, or check it off.",
    mindmap: "Check a task to complete it, or click to select.",
  },
  evalDays: (name, days, date) => `${name}: ${days} d · Finish ${date}`,
  evalStatus: (name, status, done, total) => `${name} ${status === "done" ? "done" : status === "doing" ? "in progress" : "reopened"} (${done}/${total})`,
  durationGroup: "Duration",
  stepHint: "Use + to go further",
};

export function planLabels(lang: PlanLang): PlanLabels {
  return lang === "fr" ? FR : EN;
}

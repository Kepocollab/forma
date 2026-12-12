import { editManualProject, type ManualProject } from "./manualProject";
import { iconForName } from "./planNames";
import { schedulePlan } from "./planSchedule";
import type { PlanLang, PlanTaskSpec, PlanSchedule } from "./planTypes";

/** A real, editable local project; nothing is persisted just by trying it. */
export function launchTrial(lang: PlanLang): ManualProject & { baseline: PlanSchedule } {
  const fr = lang === "fr";
  const task = (id: string, name: string, days: number, after: string[], fixed = false): PlanTaskSpec =>
    ({ id, name, days, after, fixed, status: "todo", icon: iconForName(name) });
  const start = "2027-05-15";
  const tasks = [
    task("brief", fr ? "Cadrage" : "Brief", 2, []),
    task("prototype", "Prototype", 5, ["brief"]),
    task("tests", "Tests", 3, ["prototype"]),
    task("film", "Film", 6, ["brief"]),
    task("launch", fr ? "Sortie" : "Launch", 1, ["tests", "film"], true),
  ];
  const baseline = schedulePlan(start, tasks);
  const project = editManualProject({
    lang, start, tasks, title: fr ? "Lancement de l’appli" : "App launch",
    view: "blocks", selected: "prototype", order: [],
  });
  if (!project || !baseline.ok) throw new Error("Invalid launch project");
  return { ...project, baseline: baseline.schedule };
}

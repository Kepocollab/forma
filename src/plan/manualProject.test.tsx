import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "@/engine/openuiParser";
import { sanitizeStateSnapshot } from "@/engine/workspaceStore";
import { FormaHostContext } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";
import { ManualProjectForm } from "@/openui/components/plan/ManualProjectForm";
import {
  buildEmptyProject, editManualProject, eligibleParents, isManualProject, manualProjectSummary,
  projectEditTiming, type ManualPlan,
} from "./manualProject";
import { readPlanFromCode } from "./planCode";
import { buildPlanProgram } from "./planProgram";
import { planRefine } from "./planRefine";
import { PLAN_VIEWS, type PlanLang } from "./planTypes";

const now = new Date(2027, 4, 1, 0, 5);
const empty: ManualPlan = {
  title: "Lancement", start: "2027-05-01", tasks: [], lang: "fr", selected: "", order: [], view: "planning",
};
const first = { name: "Recherche", days: 2, status: "done" as const, after: [] };
const second = { name: "Film", days: 5, status: "doing" as const, after: ["recherche"] };

function read(project: ReturnType<typeof editManualProject>, state: Record<string, unknown> = {}) {
  if (!project) throw new Error("Missing manual project");
  const parsed = parseFormaProgram(project.code);
  expect(parsed.meta).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
  expect(parsed.stateDeclarations).toEqual(sanitizeStateSnapshot(project.initialState));
  const result = readPlanFromCode(project.code, { ...project.initialState, ...state });
  if (!result) throw new Error("Invalid ProjectPlan");
  return { ...result, order: String(project.initialState.$order || "").split(",").filter(Boolean) };
}

function renderBlank(lang: PlanLang, readOnly: boolean) {
  const host = {
    workspaceId: "test", run: null, progress: null, stop() {}, regenerate() {}, readOnly,
    manualProject: { title: "À la une", commit: () => true },
  };
  return renderToStaticMarkup(
    <FormaHostContext.Provider value={host}>
      <Renderer response={buildEmptyProject(lang, now).code} library={formaLibrary} />
    </FormaHostContext.Provider>,
  );
}

describe("blank project", () => {
  it.each(["fr", "en"] as const)("starts on the local calendar day in %s without placeholders", (lang) => {
    const project = buildEmptyProject(lang, now);
    expect(isManualProject(project.code)).toBe(true);
    expect(project.title).toBe(lang === "fr" ? "Nouveau projet" : "New project");
    expect(read(project)).toMatchObject({ title: project.title, start: "2027-05-01", tasks: [], lang, selected: "" });
    expect(manualProjectSummary(project.code, project.initialState)).toBe(lang === "fr" ? "Ajouter une première tâche" : "Add a first task");
    const html = renderBlank(lang, false);
    expect(html).toContain(lang === "fr" ? "Nom du projet" : "Project name");
    expect(html).toContain(lang === "fr" ? "Première tâche" : "First task");
    expect(html).toContain('value="À la une"');
    expect(html).toContain('type="date"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain(lang === "fr" ? "Sam 1 mai 2027" : "Sat May 1 2027");
    expect(html).not.toContain('aria-busy="true"');
  });

  it("keeps locked projects static and generated projects out of the editor", () => {
    const html = renderBlank("fr", true);
    expect(html).toContain("À la une");
    expect(html).not.toMatch(/<input|<button|aria-busy="true"/);
    const code = buildPlanProgram(empty);
    expect(isManualProject(code)).toBe(false);
    expect(manualProjectSummary(code, {})).toBe("");
    expect(renderToStaticMarkup(<Renderer response={code} library={formaLibrary} />)).not.toContain("Nom du projet");
  });
});

describe("editing a project across its views", () => {
  it("previews the actual task window and resulting finish before touching the plan", () => {
    const a = read(editManualProject(empty, first));
    const preview = projectEditTiming(a, second);
    expect(preview).toEqual({ start: "2027-05-03", end: "2027-05-07", release: "2027-05-07" });
    expect(a.tasks).toHaveLength(1);
    const b = read(editManualProject(a, second));
    expect(b.baseline).toEqual(preview?.release);
    expect(projectEditTiming(b, { ...first, id: "recherche", days: 3 })).toEqual({
      start: "2027-05-01", end: "2027-05-03", release: "2027-05-08",
    });
    expect(projectEditTiming(b, { ...first, id: "recherche", after: ["film"] })).toBeNull();
    expect(projectEditTiming(empty, { ...first, name: " " })).toBeNull();
    const html = renderToStaticMarkup(
      <ManualProjectForm plan={{ ...b, selected: "recherche" }} mode="edit" commit={() => true} cancel={() => {}} />,
    );
    expect(html).toContain("1 – 2 mai");
    expect(html).toContain("7 mai");
  });

  it("renames a blank project and dates a chain with real statuses and live durations", () => {
    const renamed = read(editManualProject({ ...empty, title: 'Création "A", [B]', start: "2027-05-04" }));
    expect(renamed.title).toBe('Création "A", [B]');
    const a = read(editManualProject(renamed, first));
    const b = editManualProject(a, second);
    expect(read(b)).toMatchObject({ selected: "film", baseline: "2027-05-10" });
    if (!b) throw new Error("No saved project");
    expect(manualProjectSummary(b.code, {})).toBe("1/2 · Fin le 10 mai");
    expect(manualProjectSummary(b.code, { $dFilm: 7, $sFilm: "done" })).toBe("2/2 · Fin le 12 mai");
    expect(planRefine(b.code, "Allonge le film de 2 jours")).toMatchObject({ kind: "state", changes: { $dFilm: 7 } });
  });

  it.each(PLAN_VIEWS)("keeps %s, stable task ids, dependency links, order and prior changes", (view) => {
    const a = read(editManualProject(empty, first));
    const plan = read(editManualProject(a, second), { $dFilm: 6, $sFilm: "done" });
    const updated = read(editManualProject({ ...plan, view, order: ["film", "recherche"] },
      { ...first, id: "recherche", name: "Audit", days: 4, status: "doing" }));
    expect(updated).toMatchObject({ selected: "recherche", view, order: ["film", "recherche"], baseline: "2027-05-10" });
    expect(updated.tasks).toMatchObject([{ id: "recherche", name: "Audit", days: 4, status: "doing" },
      { id: "film", days: 6, after: ["recherche"], status: "done" }]);
  });

  it("rejects invalid dates, impossible durations, missing dependencies and cycles", () => {
    for (const days of [0, -1, 1.4, 366, NaN]) expect(editManualProject(empty, { ...first, days })).toBeNull();
    expect(editManualProject({ ...empty, start: "2027-02-29" })).toBeNull();
    expect(editManualProject({ ...empty, start: "9999-12-31" }, first)).toBeNull();
    expect(editManualProject(empty, { ...first, name: "  " })).toBeNull();
    expect(editManualProject(empty, second)).toBeNull();
    const a = read(editManualProject(empty, first));
    const b = read(editManualProject(a, second));
    const c = read(editManualProject(b, { ...first, name: "Montage", after: ["film"] }));
    expect(eligibleParents(c.tasks, "recherche")).toEqual([]);
    expect(eligibleParents(c.tasks, "film").map((task) => task.id)).toEqual(["recherche"]);
    expect(editManualProject(c, { ...first, id: "recherche", after: ["montage"] })).toBeNull();
  });

  it("preserves brackets in the project title when adding a task by text", () => {
    const project = editManualProject({ ...empty, title: "Lancement [A]" }, first);
    if (!project) throw new Error("Missing project");
    const next = planRefine(project.code, "Ajoute une tâche film de 4 jours après la recherche");
    if (next?.kind !== "code") throw new Error("Missing patch");
    expect(parseFormaProgram(next.code).meta).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    expect(readPlanFromCode(next.code)).toMatchObject({
      title: "Lancement [A]", tasks: [{ name: "Recherche" }, { name: "Film", days: 4, after: ["recherche"] }],
    });
  });

  it("keeps a parallel overlap until the corresponding parent is detached", () => {
    const a = read(editManualProject(empty, first));
    const b = read(editManualProject(a, second));
    const tasks = b.tasks.map((task) => task.id === "film" ? { ...task, overlaps: { recherche: 1 } } : task);
    const same = editManualProject({ ...b, tasks }, { ...second, id: "film", name: "Captation" });
    expect(read(same).baseline).toBe("2027-05-06");
    expect(same?.initialState.$oFilm).toBe("recherche:1");
    const detached = editManualProject({ ...b, tasks }, { ...second, id: "film", after: [] });
    expect(read(detached).baseline).toBe("2027-05-05");
    expect(detached?.initialState.$oFilm).toBe("");
  });

  it("retains ideas, removes only related links, and returns to a real blank project", () => {
    const a = read(editManualProject(empty, first));
    const b = read(editManualProject(a, second));
    const ideas = [{ id: "film-idea-1", parent: "film", label: 'Scénario "final"' }];
    const withIdeas = editManualProject({ ...b, ideas, view: "mindmap" }, { remove: "recherche" });
    const onlyFilm = read(withIdeas);
    expect(withIdeas?.code).toContain("PlanIdea(");
    expect(withIdeas?.initialState.$sRecherche).toBeUndefined();
    expect(onlyFilm).toMatchObject({ order: ["film"], selected: "film", tasks: [{ after: [] }] });
    const last = editManualProject({ ...onlyFilm, ideas }, { remove: "film" });
    expect(read(last)).toMatchObject({ tasks: [], selected: "", order: [] });
    expect(last?.code).not.toContain("PlanIdea(");
  });

  it("avoids collisions on duplicate or numeric names while preserving user text", () => {
    const a = read(editManualProject(empty, { ...first, name: "A1" }));
    const b = read(editManualProject(a, { ...first, name: "A 1" }));
    const c = read(editManualProject(b, { ...first, name: "A1" }));
    const d = read(editManualProject(c, { ...first, name: 'Budget $, "A" & B' }));
    expect(d.tasks.map((task) => task.name)).toEqual(["A1", "A 1", "A1", 'Budget $, "A" & B']);
    expect(new Set(d.tasks.map((task) => task.daysVar)).size).toBe(4);
  });
});

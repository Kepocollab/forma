import { createParser } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { isPlanPrompt, parsePlanPrompt } from "./planPrompt";
import { buildPlanProgram } from "./planProgram";
import { planRefine } from "./planRefine";
import { readPlanFromCode } from "./planCode";
import { schedulePlan } from "./planSchedule";
import { buildStoryboardProgram, isStoryboardPrompt, parseStoryboardPrompt, shotBoundaries, storyboardProgress } from "./storyboard";

export const FR_PROMPT =
  "Planifie mon lancement à partir du 1er mai 2027. Cadrage 2 jours, prototype 5 jours puis tests 3 jours. Après le cadrage, prépare aussi un film de 6 jours en parallèle. Lance seulement après les tests et le film.";
export const EN_PROMPT =
  "Plan my launch starting June 3, 2027. Research 3 days, design 4 days then QA 2 days. After research, also prepare a 5-day video in parallel. Launch only after QA and the video.";
const TODAY = "2026-12-12";

function summary(prompt: string) {
  const plan = parsePlanPrompt(prompt, TODAY);
  if (!plan) throw new Error("no plan");
  return plan.tasks.map((task) => `${task.name}:${task.days}:${task.after.join("+")}${task.fixed ? ":fixed" : ""}`);
}

describe("parsePlanPrompt", () => {
  it("reads the French launch brief exactly", () => {
    const plan = parsePlanPrompt(FR_PROMPT, TODAY);
    expect(plan?.lang).toBe("fr");
    expect(plan?.start).toBe("2027-05-01");
    expect(summary(FR_PROMPT)).toEqual([
      "Cadrage:2:", "Prototype:5:cadrage", "Tests:3:prototype", "Film:6:cadrage", "Sortie:1:tests+film:fixed",
    ]);
    const result = plan && schedulePlan(plan.start, plan.tasks);
    expect(result?.ok && result.schedule.release).toBe("2027-05-11");
  });

  it("reads an English rephrasing with other numbers and an inverted noun", () => {
    const plan = parsePlanPrompt(EN_PROMPT, TODAY);
    expect(plan?.lang).toBe("en");
    expect(plan?.start).toBe("2027-06-03");
    expect(summary(EN_PROMPT)).toEqual([
      "Research:3:", "Design:4:research", "QA:2:design", "Video:5:research", "Launch:1:qa+video:fixed",
    ]);
    const result = plan && schedulePlan(plan.start, plan.tasks);
    expect(result?.ok && result.schedule.release).toBe("2027-06-12");
  });

  it("accepts seven tasks on two branches, weeks, statuses and a year-less date", () => {
    const prompt = "Projet atelier dès le 30 avril : recherche 3 jours, puis maquette 1 semaine puis développement 10 jours, puis recette 4 jours. Après la recherche, rédaction du contenu 6 jours puis traduction 2 jours en parallèle. Livraison après la recette et la traduction. La recherche est terminée.";
    const plan = parsePlanPrompt(prompt, TODAY);
    expect(plan?.start).toBe("2027-04-30");
    expect(plan?.tasks.length).toBe(7);
    expect(plan?.tasks.find((task) => task.id === "maquette")?.days).toBe(7);
    expect(plan?.tasks.find((task) => task.id === "recherche")?.status).toBe("done");
    const result = plan && schedulePlan(plan.start, plan.tasks);
    expect(result?.ok).toBe(true);
  });

  it("gates plan prompts away from other starters", () => {
    expect(isPlanPrompt(FR_PROMPT)).toBe(true);
    expect(isPlanPrompt(EN_PROMPT)).toBe(true);
    expect(isPlanPrompt("Plan my week")).toBe(false);
    expect(isPlanPrompt("Plan a 3-day trip to Lisbon, 2 days in Porto")).toBe(false);
    expect(isPlanPrompt("Prépare un storyboard de 15 secondes pour présenter Forma")).toBe(false);
  });
});

describe("plan program", () => {
  const parser = createParser(formaLibrary.toJSONSchema(), "Surface");
  it("validates with zero errors, unresolved refs or orphans", () => {
    for (const prompt of [FR_PROMPT, EN_PROMPT]) {
      const plan = parsePlanPrompt(prompt, TODAY);
      if (!plan) throw new Error("no plan");
      const result = parser.parse(buildPlanProgram(plan));
      expect(result.meta.errors).toEqual([]);
      expect(result.meta.unresolved).toEqual([]);
      expect(result.meta.orphaned).toEqual([]);
      expect(result.root?.typeName).toBe("Surface");
    }
  });

  it("round-trips through the code reader and refines in place", () => {
    const plan = parsePlanPrompt(FR_PROMPT, TODAY);
    if (!plan) throw new Error("no plan");
    const code = buildPlanProgram(plan);
    const read = readPlanFromCode(code);
    expect(read?.selected).toBe("prototype");
    expect(read?.baseline).toBe("2027-05-11");
    expect(read?.scale).toBe(8);
    expect(planRefine(code, "Ajoute un jour aux tests")).toEqual({ kind: "state", changes: { $dTests: 4, $selected: "tests" } });
    expect(planRefine(code, "Add 2 days to the prototype", { $dPrototype: 6 })).toEqual({ kind: "state", changes: { $dPrototype: 8, $selected: "prototype" } });
    expect(planRefine(code, "Passe en planning")).toEqual({ kind: "state", changes: { $view: "planning" } });
    expect(planRefine(code, "Montre le kanban")).toEqual({ kind: "state", changes: { $view: "kanban" } });
    expect(planRefine(code, "Marque le prototype comme terminé")).toEqual({ kind: "state", changes: { $sPrototype: "done" } });
    expect(planRefine(code, "Ajoute 2 jours à la sortie")?.kind).toBe("error");
    expect(planRefine(code, "Ajoute une tâche Revue de 2 jours après le vernissage")).toMatchObject({ kind: "error" });
    const added = planRefine(code, "Ajoute une tâche Revue de 2 jours après les tests");
    expect(added?.kind).toBe("code");
    if (added?.kind === "code") {
      const reread = readPlanFromCode(added.code);
      expect(reread?.tasks.map((task) => task.id)).toEqual(["cadrage", "prototype", "tests", "film", "revue", "sortie"]);
      expect(reread?.tasks.at(-1)?.after).toEqual(["revue", "film"]);
      expect(parser.parse(added.code).meta.errors).toEqual([]);
    }
  });
});

describe("storyboard", () => {
  it("builds three shots 0–3, 3–9, 9–15 s for the reference request", () => {
    const prompt = "Prépare un storyboard de 15 secondes pour présenter Forma";
    expect(isStoryboardPrompt(prompt)).toBe(true);
    const story = parseStoryboardPrompt(prompt);
    expect(story.title).toBe("Forma en 15 s");
    expect(story.label).toBe("Film de lancement");
    expect(story.shots.map((shot) => [shot.title, shot.start, shot.end, shot.kind])).toEqual([
      ["La demande", 0, 3, "prompt"], ["Le diagramme", 3, 9, "diagram"], ["Le planning", 9, 15, "schedule"],
    ]);
    const code = buildStoryboardProgram(story);
    expect(storyboardProgress(code)).toEqual({ done: 3, total: 3 });
    expect(storyboardProgress(code.split("\n").slice(0, 3).join("\n"))).toEqual({ done: 1, total: 3 });
  });

  it("varies with the request", () => {
    const story = parseStoryboardPrompt("Make a 30 second storyboard in 4 shots to introduce Pocket Chef");
    expect(story.lang).toBe("en");
    expect(story.title).toBe("Pocket Chef in 30 s");
    expect(story.shots.length).toBe(4);
    expect(shotBoundaries(30, 4)).toEqual([0, 6, 14, 22, 30]);
    const short = shotBoundaries(3, 6);
    expect(short).toHaveLength(7);
    expect(short.at(-1)).toBe(3);
    expect(short.slice(1).every((time, i) => time > short[i]!)).toBe(true);
    expect(story.shots[0]?.caption).toBe("Introduce Pocket Chef");
  });
});

describe("multi-task status refine", () => {
  it("applies one status per clause to every task it names", () => {
    const parsed = parsePlanPrompt(FR_PROMPT, "2026-12-12");
    if (!parsed) throw new Error("plan not parsed");
    const code = buildPlanProgram(parsed);
    const result = planRefine(code, "Le cadrage est terminé, le prototype et le film sont en cours");
    expect(result).toEqual({ kind: "state", changes: { $sCadrage: "done", $sPrototype: "doing", $sFilm: "doing" } });
    expect(planRefine(code, "Cadrage done, prototype and film in progress")).toEqual(result);
  });
});

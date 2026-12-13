import { describe, expect, it } from "vitest";
import { parseFollowUpMessage, parseProjectBrief } from "@/context/impact/briefParser";
import { readPlanFromCode } from "./planCode";
import { buildPlanProgram } from "./planProgram";
import { parsePlanPrompt } from "./planPrompt";
import { planRefine } from "./planRefine";
import type { PlanLang, PlanTaskSpec } from "./planTypes";

const TODAY = "2027-04-20";
const english = "Inventory 2 days, then Cutting 3 days and Polishing 4 days in parallel, then Packing 2 days after Cutting and Polishing.";
const french = "Inventaire 2 jours, puis Découpe 3 jours et Polissage 4 jours en parallèle, puis Emballage 2 jours après Découpe et Polissage.";

function row(id: string, name: string, days: number, after: string[]): PlanTaskSpec {
  return { id, name, days, after, status: "todo", icon: "circle-dot", fixed: false };
}

function fixture(lang: PlanLang) {
  const fr = lang === "fr";
  const tasks = [
    row("inventory", fr ? "Inventaire" : "Inventory", 2, []),
    row("cutting", fr ? "Découpe" : "Cutting", 3, ["inventory"]),
    row("inspection", "Inspection", 4, ["inventory"]),
    row("packing", fr ? "Emballage" : "Packing", 5, ["cutting", "inspection"]),
    row("cleanup", fr ? "Nettoyage" : "Cleanup", 2, ["cutting"]),
  ];
  return { tasks, code: buildPlanProgram({ title: "Fictional workshop", start: TODAY, lang, tasks }) };
}

describe("typed plan commands preserve the named tasks", () => {
  it.each([
    [english, ["inventory", "cutting", "polishing", "packing"]],
    [french, ["inventaire", "decoupe", "polissage", "emballage"]],
  ] as const)("preserves both branches and waits for both named predecessors: %s", (prompt, [start, left, right, end]) => {
    expect(parsePlanPrompt(prompt, TODAY)?.tasks.map(task => [task.id, task.days, task.after])).toEqual([
      [start, 2, []], [left, 3, [start]], [right, 4, [start]], [end, 2, [left, right]],
    ]);
  });

  it("keeps the English task name before assigning the next duration", () => {
    const plan = parsePlanPrompt("Plan: a 2-day Survey followed by a 4-day Trial, then a 3-day Review after Trial.", TODAY);
    expect(plan?.tasks.map(task => [task.id, task.days, task.after])).toEqual([
      ["survey", 2, []], ["trial", 4, ["survey"]], ["review", 3, ["trial"]],
    ]);
  });

  it("does not consume a task's duration while masking an unrelated ISO date", () => {
    const plan = parsePlanPrompt("Start 2027-05-03. Cutting 3 days then Sanding 2 days.", TODAY);
    expect(plan?.start).toBe("2027-05-03");
    expect(plan?.tasks.map(task => [task.id, task.days])).toEqual([["cutting", 3], ["sanding", 2]]);
  });

  it.each([
    "Inventaire 2 jours puis découpe de 3 à 5 jours puis contrôle 1 jour.",
    "Inventory 2 days then cutting for 3–5 days then inspection 1 day.",
  ])("does not turn an unresolved duration interval into a fixed-duration plan: %s", prompt => {
    expect(parsePlanPrompt(prompt, TODAY)).toBeNull();
  });

  it.each([
    ["en", "Add varnishing for 2 days after Cutting.", "varnishing"],
    ["fr", "Ajoute vernissage de 2 jours après la Découpe.", "vernissage"],
  ] as const)("an added task never increases the duration of its predecessor: %s", (lang, instruction, id) => {
    const { code } = fixture(lang);
    const live = { $dCutting: 9 };
    const added = planRefine(code, instruction, live);
    expect(added?.kind).toBe("code");
    if (added?.kind !== "code") return;
    const next = readPlanFromCode(added.code, live);
    expect(next?.tasks.find(task => task.id === id)).toMatchObject({ days: 2, after: ["cutting"] });
    expect(next?.tasks.find(task => task.id === "cutting")?.days).toBe(9);
    expect(added.changes).not.toHaveProperty("$dCutting");
  });

  it.each([
    ["en", "Add a task Proof for 2 days between Cutting and Packing.", "proof"],
    ["fr", "Ajoute une tâche Vérification de 2 jours entre Découpe et Emballage.", "verification"],
  ] as const)("inserts between two named tasks without removing a shared dependency: %s", (lang, instruction, id) => {
    const { code } = fixture(lang);
    const added = planRefine(code, instruction, { $dCutting: 9 });
    expect(added?.kind).toBe("code");
    if (added?.kind !== "code") return;
    const next = readPlanFromCode(added.code, { $dCutting: 9 });
    expect(next?.tasks.find(task => task.id === id)).toMatchObject({ days: 2, after: ["cutting"] });
    expect(next?.tasks.find(task => task.id === "packing")).toMatchObject({ days: 5, after: [id, "inspection"] });
    expect(next?.tasks.find(task => task.id === "cleanup")?.after).toEqual(["cutting"]);
    expect(next?.tasks.find(task => task.id === "cutting")?.days).toBe(9);
  });

  it.each([
    ["en", "Change Cutting from 3 days to 8 days.", "Does Cutting take 8 days?"],
    ["fr", "Passe la durée de Découpe de 3 jours à 8 jours.", "Est-ce que Découpe dure 8 jours ?"],
  ] as const)("applies an explicit new duration but never writes an inquiry: %s", (lang, correction, question) => {
    const { code } = fixture(lang);
    expect(planRefine(code, correction)).toMatchObject({ kind: "state", changes: { $dCutting: 8 } });
    expect(planRefine(code, question)?.kind ?? "none").toMatch(/^(?:none|error)$/);
  });
});

describe("separate input path: a sourced project brief", () => {
  it.each([
    ["Inventory 2 days. Cutting 3 days and Polishing 4 days in parallel after Inventory. Packing 2 days after Cutting and Polishing.",
      ["inventory", "cutting", "polishing", "packing"]],
    ["Inventaire 2 jours. Découpe 3 jours et Polissage 4 jours en parallèle après Inventaire. Emballage 2 jours après Découpe et Polissage.",
      ["inventaire", "decoupe", "polissage", "emballage"]],
  ] as const)("does not lose the second task in the same sourced sentence: %s", (brief, [start, left, right, end]) => {
    const parsed = parseProjectBrief(brief);
    expect(parsed.tasks.map(task => [task.id, task.days, task.after])).toEqual([
      [start, 2, []], [left, 3, [start]], [right, 4, [start]], [end, 2, [left, right]],
    ]);
    for (const id of [left, right]) expect(brief).toContain(parsed.quotesByTaskId[id]);
  });

  it.each([
    ["en", "Add a 2-day task for polishing after Cutting."],
    ["fr", "Ajoute une tâche de polissage de 2 jours après Découpe."],
  ] as const)("never interprets adding a sourced task as a delay of its predecessor: %s", (lang, excerpt) => {
    const parsed = parseFollowUpMessage(excerpt, fixture(lang).tasks, { lang });
    expect(parsed.kind).not.toBe("delay");
  });
});

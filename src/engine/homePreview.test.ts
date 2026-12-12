import { describe, expect, it } from "vitest";
import { previewOf } from "./homePreview";
import { quickStart } from "./quickStart";
import { supportsLocalPrompt } from "./scenarios";
import { buildEmptyDay } from "@/day/program";
import { buildEmptyProject } from "@/plan/manualProject";

const now = new Date(2026, 11, 12, 8);
const base = { patchCount: 0, updatedAt: 1, id: "local", scenarioId: "test" };

describe("Getting started without an example", () => {
  it.each([
    ["Planifie ma journée", "day"], ["Préparer ma journée !", "day"], ["Organize my day", "day"],
    ["Suivre mes dépenses", "ledger"], ["Mes comptes du mois", "ledger"], ["Track expenses", "ledger"],
    ["Mon projet", "project"], ["Plan a project", "project"], ["Comparer des devis", "quotes"], ["Compare quotes", "quotes"],
  ])("%s opens the matching blank tool", (text, id) => {
    expect(quickStart(text)).toBe(id);
  });
  it.each(["Plan my week", "Simulate income", "Plan my day from 3pm. Read 40 min", "Compare Nova vs Atlas", "Mon projet de voyage"])(
    "%s keeps all details", text => expect(quickStart(text)).toBeUndefined());
  it("does not turn unrelated text into a made-up daily planner", () => {
    expect(supportsLocalPrompt("What is the capital of Ireland?")).toBe(false);
    expect(supportsLocalPrompt("Fais une aquarelle")).toBe(false);
    for (const prompt of ["Compare Nova vs Atlas", "plan my week", "Compare cities", "Simulate income", "Rent or buy", "Plan a half marathon"]) {
      expect(supportsLocalPrompt(prompt)).toBe(true);
    }
  });
  it("makes hours and completed work recognizable", () => {
    const { initialState, ...day } = buildEmptyDay("fr", now);
    const state = { ...initialState, $dayTasks: "30 Préparation|120 Montage" };
    const ws = { ...base, ...day, state };
    const card = previewOf(ws, "fr", now);
    expect(card.primary).toBe("6 h 30 de marge");
    expect(card.secondary).toBe("Aujourd’hui · Fin 11:30");
    expect(card.chart?.type).toBe("day");
    expect(previewOf({ ...ws, state: { ...state, $dayTasks: "30!2026-12-12 Préparation|120 Montage" } }, "fr", now).primary).toBe("2 h restantes");
  });
  it("shows a real next step for a blank project", () => {
    const { initialState, ...project } = buildEmptyProject("fr");
    expect(previewOf({ ...base, ...project, state: initialState }, "fr", now).primary).toBe("Ajouter une tâche");
  });
});

import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "./openuiParser";
import { buildNotebookProgram, isNotebookIntent } from "./notebookIntent";

describe("NotebookBoard intent routing (direct & ambiguous)", () => {
  it("matches direct notebook/notes requests in FR and EN", () => {
    for (const p of [
      "Ouvre un notebook",
      "Je veux un carnet quadrillé",
      "Créer un cahier de notes",
      "Open a scratchpad",
      "I need a dotted notepad to take notes",
    ]) {
      expect(isNotebookIntent(p), p).toBe(true);
    }
  });

  it("matches ambiguous writing, brain-dump, meeting-prep, and study prompts without saying notebook", () => {
    for (const p of [
      "J'ai plein d'idées en vrac à poser",
      "Besoin de vider ma tête",
      "Aide-moi à préparer ma réunion de demain",
      "Je dois rédiger un brouillon de discours",
      "Un endroit pour écrire librement",
      "Give me a blank page to jot down my thoughts",
      "Brain dump for my upcoming talk",
      "Prep for my interview tomorrow",
      "Notes de cours sur l'architecture",
    ]) {
      expect(isNotebookIntent(p), p).toBe(true);
    }
  });

  it("never hijacks structured tools (comparisons, budgets, Gantt, floorplans, maps, laptops)", () => {
    for (const p of [
      "Compare Paris vs Lyon vs Bordeaux",
      "Mon budget mensuel de 2500 €",
      "Plan de pièce de 20 m² avec canapé",
      "Choisir un MacBook ou ThinkPad 32 Go RAM",
      "Carte itinéraire Lyon Marseille",
      "Galerie photos de Kyoto",
    ]) {
      expect(isNotebookIntent(p), p).toBe(false);
    }
  });

  it("produces 0-error root-first OpenUI Lang 1.0 programs validated by createParser", () => {
    for (const prompt of [
      "Préparer ma réunion produit",
      "Brain dump in dotted paper",
      "Vider ma tête sur une page vierge",
    ]) {
      const built = buildNotebookProgram(prompt);
      const lines = built.code.split("\n");
      expect(lines[0], `${prompt}: root must be line 1`).toBe("root = Surface([nb])");
      expect(lines[1]).toBe('$notebook = ""');
      expect(lines[2]).toMatch(/^nb = NotebookBoard\(/);
      const parsed = parseFormaProgram(built.code);
      expect(parsed.meta.errors, `${prompt}: ${JSON.stringify(parsed.meta.errors)}`).toHaveLength(0);
      expect(parsed.meta.unresolved).toEqual([]);
      expect(parsed.meta.orphaned).toEqual([]);
      expect(built.code).toContain("NotebookBoard(");
    }
  });

  it("allows explicit notebook/notes prompts mentioning MacBook or currency in FR and EN", () => {
    for (const p of [
      "carnet de notes sur mon MacBook M3",
      "Bloc-notes pour mes specs MacBook 1800€",
      "Prise de notes sur les tarifs €1500",
      "notebook about MacBook prices €1500",
      "Scratchpad for MacBook M3 $1999 comparison notes",
      "Take notes about laptop budgets $1200",
    ]) {
      expect(isNotebookIntent(p), p).toBe(true);
    }
    for (const prompt of ["carnet de notes sur mon MacBook M3", "notebook about MacBook prices €1500"]) {
      const built = buildNotebookProgram(prompt);
      const parsed = parseFormaProgram(built.code);
      expect(parsed.meta.errors, prompt).toEqual([]);
      expect(built.code, prompt).toContain("NotebookBoard(");
    }
  });

  it("never forces checklist prompts into NotebookBoard so ChecklistBoard can handle them (FR & EN)", () => {
    for (const p of [
      "fais une checklist",
      "Checklist de déploiement production",
      "Crée une checklist de voyage",
      "make a checklist",
      "Build a launch checklist for release",
      "Pre-flight checklist for onboarding",
    ]) {
      expect(isNotebookIntent(p), p).toBe(false);
    }
  });
});

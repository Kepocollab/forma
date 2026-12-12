import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "@/engine/openuiParser";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { planRefine } from "./planRefine";
import { resolvePlanScenario } from "./planScenario";

const PROMPT = "Planifie mon lancement à partir du 1er mai 2027. Cadrage 2 jours, prototype 5 jours puis tests 3 jours. Après le cadrage, prépare aussi un film de 6 jours en parallèle. Lance seulement après les tests et le film.";
const base = resolvePlanScenario(PROMPT, "2027-04-01")!.code;

function apply(code: string, instruction: string): string {
  const result = planRefine(code, instruction);
  if (!result || result.kind !== "code") throw new Error(`no code result for ${instruction}`);
  return applyStateOverridesToCode(result.code, result.changes);
}

describe("mind map ideas (extension 1)", () => {
  it("grows three ideas under Film, shows the mind map and keeps a valid program", () => {
    const code = apply(base, "Développe la branche Film en trois idées");
    const ideas = code.split("\n").filter((line) => line.includes("= PlanIdea("));
    expect(ideas).toHaveLength(3);
    expect(ideas.every((line) => line.includes('"film"'))).toBe(true);
    expect(code).toContain('$iFilm1 = "Scénario"');
    expect(code).toMatch(/ProjectPlan\(.*\[iFilm1, iFilm2, iFilm3\]\)$/m);
    expect(code).toContain('$view = "mindmap"');
    const meta = parseFormaProgram(code).meta;
    expect(meta.errors).toEqual([]);
    expect(meta.unresolved).toEqual([]);
    expect(meta.orphaned).toEqual([]);
    // Ideas never move dates: same durations and statuses as before.
    expect(code).toContain("$dFilm = 6");
  });

  it("keeps existing ideas, ids and renames, and never reuses a label", () => {
    const once = apply(base, "Développe la branche Film en trois idées").replace('$iFilm2 = "Tournage"', '$iFilm2 = "Plan séquence"');
    const twice = apply(once, "Développe encore la branche Film en deux idées");
    expect(twice).toContain('$iFilm2 = "Plan séquence"');
    expect(twice).toMatch(/\[iFilm1, iFilm2, iFilm3, iFilm4, iFilm5\]\)$/m);
    expect(twice.match(/= PlanIdea\(/g)).toHaveLength(5);
    expect(parseFormaProgram(twice).meta.errors).toEqual([]);
  });

  it("works in English and refuses an unknown branch without touching the plan", () => {
    const code = apply(base, "Expand the Prototype branch into four ideas");
    expect(code.match(/= PlanIdea\("prototype-idea-\d", "prototype"/g)).toHaveLength(4);
    const short = base.replace(/, \$order\)$/m, ")");
    const padded = apply(short, "Développe la branche Film en trois idées");
    expect(padded).toMatch(/ProjectPlan\(.*, null, \[iFilm1, iFilm2, iFilm3\]\)$/m);
    expect(parseFormaProgram(padded).meta.errors).toEqual([]);
    const missing = planRefine(base, "Développe la branche Marketing en trois idées");
    expect(missing?.kind).toBe("error");
  });
});

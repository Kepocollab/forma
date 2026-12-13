import { describe, expect, it } from "vitest";
import { previewMove, suggestSlots, validateSlots } from "./assignments";
import { assignmentProgram, assignmentRefine, assignmentRequest, parseAssignmentIntent } from "./program";
import { resolveLocalScenario } from "@/engine/scenarios";
import { validateOpenUiProgram } from "@/engine/liveRepair";

const prompt = "On est huit, deux tables de quatre. Participants : Inès, Sami, Léa, Tao, Maé, Lou, Nino et Zoé. Inès et Sami veulent être ensemble. Léa et Nino doivent être séparés. Aide-moi à placer les gens.";

describe("assignment as a reusable composition", () => {
  it("uses only the supplied people and retains real rules", () => {
    const spec = parseAssignmentIntent(prompt)!;
    expect(spec.people).toHaveLength(8);
    expect(spec.rules.map(rule => rule.relation)).toEqual(["together", "apart"]);
    const found = suggestSlots(spec, spec.people, {});
    expect(found.kind).toBe("ok");
    if (found.kind !== "ok") return;
    expect(Object.keys(found.value)).toHaveLength(8);
    expect(validateSlots(spec, found.value)).toBeNull();
    const [ines, sami] = spec.people;
    expect(found.value[ines!.id]).toBe(found.value[sami!.id]);
  });

  it("rejects a conflicting exchange and permits a valid one without mutating the tool", () => {
    const spec = parseAssignmentIntent(prompt)!;
    const [ines, sami, lea, tao, mae, lou, nino, zoe] = spec.people;
    const a = spec.groups[0]!.id, b = spec.groups[1]!.id;
    const slots = Object.fromEntries([ines, sami, lea, tao, mae, lou, nino, zoe].map((p, i) => [p!.id, i < 4 ? a : b]));
    expect(validateSlots(spec, previewMove(slots, lea!.id, b, lou!.id))).toMatchObject({ type: "rule", relation: "apart" });
    expect(validateSlots(spec, previewMove(slots, lea!.id, b, nino!.id))).toBeNull();
    expect(slots[lea!.id]).toBe(a);
  });

  it("can request missing names instead of filling the table with made-up people", () => {
    const spec = parseAssignmentIntent("On est huit, deux tables de quatre. Inès et Sami veulent être ensemble. Aide-moi à placer les gens.")!;
    expect(spec.people).toHaveLength(2);
    expect(suggestSlots(spec, spec.people, {})).toEqual({ kind: "incomplete" });
  });

  it("adds a field in place and the same composition transfers to staffing", () => {
    const code = assignmentProgram(prompt)!.code;
    const edited = assignmentRefine(code, "Ajoute le choix du menu pour chaque personne.")!;
    expect(edited).toContain("Menu");
    expect(edited).toContain("Inès");
    expect(edited).toContain('$assignments = ""');
    const teams = assignmentProgram("Split me into two teams of two. People: Alex, Lee, Jo and Rey. Alex and Lee should be together.");
    expect(teams?.code).toContain("AssignmentBoard(");
    expect(validateOpenUiProgram(edited).errors).toEqual([]);
  });
});

describe("pair rules in ordinary language", () => {
  const fr = "On est quatre. Répartis-nous sur deux tables de deux. Participants : Ana, Bob, Cal et Dan. ";
  const en = "Seat four people at two tables of two. People: Ana, Bob, Cal and Dan. ";
  it.each([
    [fr, "Ana et Bob ne doivent pas être ensemble.", "apart"],
    [fr, "Ana et Bob doivent rester séparés.", "apart"],
    [fr, "Ana et Bob ne veulent pas être séparés.", "together"],
    [fr, "Ana et Bob doivent rester ensemble.", "together"],
    [en, "Ana and Bob must not be together.", "apart"],
    [en, "Ana and Bob should stay apart.", "apart"],
    [en, "Ana and Bob can't sit together.", "apart"],
    [en, "Ana and Bob must not be separated.", "together"],
    [en, "Ana and Bob must sit together.", "together"],
  ] as const)("enforces %s%s", (base, clause, relation) => {
    const spec = parseAssignmentIntent(base + clause)!;
    expect(spec.people.map(p => p.name)).toEqual(["Ana", "Bob", "Cal", "Dan"]);
    expect(spec.rules).toEqual([{ a: "person-1", b: "person-2", relation }]);
    const found = suggestSlots(spec, spec.people, {});
    expect(found.kind).toBe("ok");
    if (found.kind === "ok") {
      expect(found.value["person-1"] === found.value["person-2"]).toBe(relation === "together");
      expect(validateSlots(spec, found.value)).toBeNull();
    }
  });
  it.each([
    fr + "Ana et Bob ne doivent pas forcément être ensemble.",
    fr + "Ana et Luc veulent être ensemble.",
    fr + "Ne mets pas Ana avec Bob.",
    fr + "Sépare Ana de Bob.",
    en + "Keep Ana apart from Bob.",
    en + "Bob only at table two.",
    fr + "Cal prend le côté fenêtre.",
    fr + "Les deux premiers sur des tables différentes.",
    en + "The first two need different tables.",
    fr + "Un seul adulte par groupe.",
    en + "Ana and Bob do not have to be together.",
    en + "Ana and Bob can be together.",
    en + "Ana and Bob should be together or apart.",
  ])("does not claim to solve an unclear constraint: %s", prompt => {
    expect(parseAssignmentIntent(prompt)).toBeNull();
    expect(assignmentRequest(prompt)).toMatchObject({ issue: expect.any(String) });
    const result = resolveLocalScenario({ prompt });
    expect(result.id).toBe("assignment");
    expect(result.code).toMatch(/Précise|Name the two/);
    expect(result.code).not.toContain("AssignmentBoard(");
  });
});

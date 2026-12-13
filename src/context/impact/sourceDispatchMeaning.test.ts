import { describe, expect, it } from "vitest";
import { readCsvSource, updateCsvSelectedColumns } from "@/context/sources/csvReader";
import { analyzeSourcesForWorkspace } from "./sourceDispatcher";

function csv(rawText: string, prompt = "", chosen?: number[]) {
  const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "draft", title: "Sample.csv", rawText, sizeBytes: rawText.length });
  return {
    workspaceId: "draft", requestId: "csv-intent", prompt, sources: [source],
    excerpts: chosen ? [updateCsvSelectedColumns(source, excerpts[0]!, chosen)] : excerpts,
  };
}

const offers = "Prestataire;Impression EUR;Livraison EUR;Délai jours\nAtlas;21;4;2\nNova;19;3;4";
const exercise = "Activité;Durée en minutes;Statut\nMarche;10;Terminé\nMobilité;15;À faire";

describe("CSV intent without invented domains or currencies", () => {
  it.each([
    ["Pigment;Impression (ml);Volume\nIndigo;12;24\nOcre;18;36", ""],
    ["Plant;Support;Quantity\nFern;4;4\nMint;9;9", "Compare plant quantities"],
    ["Nom;Impression;Prix EUR\nIndigo;12;24\nOcre;18;36", "Compare les volumes des pigments"],
    ["Offre;Prix\nAtlas;21\nNova;19", "Comparer les devis"],
    ["Pigment;Total\nIndigo;12\nOcre;18", "Quels sont mes totaux ?"],
    ["Session;Quantité\nPrints;12\nVolumes;18", ""],
    ["Objet;Durée (s);Statut\nClip A;12;Prêt\nClip B;18;Prêt", ""],
    ["Tag;Note\nIndigo;20 min\nOcre;30 min", "Que contient ce fichier ?"],
    ["Nom;Note\nAlpha;Estimation en EUR\nBeta;Estimation sans montant", "Lire les notes"],
  ])("keeps a plain table untyped: %s", (rawText, prompt) => {
    expect(analyzeSourcesForWorkspace(csv(rawText, prompt))).toMatchObject({ mode: "generic", domain: "generic" });
  });

  it("does not let the excluded price justify casting volume as money", () => {
    const args = csv("Fournisseur;Prix EUR;Impression (ml)\nIndigo;55;12\nOcre;45;18", "", [0, 2]);
    const result = analyzeSourcesForWorkspace(args);
    expect(result).toMatchObject({ mode: "generic", domain: "generic", combinedText: "Fournisseur;Impression (ml)\nIndigo;12\nOcre;18" });
  });

  it("rebuilds a generic CSV preview from selection, not stale text with an excluded cell", () => {
    const args = csv("Pigment;Volume (ml);Secret interne\nIndigo;12;HIDDEN-CELL", "", [0, 1]);
    const source = args.sources[0]!;
    const result = analyzeSourcesForWorkspace({ ...args, excerpts: args.excerpts.map(e => ({ ...e, text: source.rawText! })) });
    expect(result).toMatchObject({ mode: "generic", combinedText: "Pigment;Volume (ml)\nIndigo;12" });
  });

  it("does not let an excluded activity name and duration turn labeled quantities into minutes", () => {
    const args = csv("Nom;Quantité;Activité;Durée en minutes\nIndigo;12;Marche;10\nOcre;18;Course;20", "Examiner mon stock", [0,1]);
    expect(analyzeSourcesForWorkspace(args)).toMatchObject({ mode: "generic", domain: "generic" });
  });

  it.each([
    [offers, "Montre les colonnes sélectionnées dans un tableau"],
    [offers, "Sort these rows by the supplier name"],
    [exercise, "Filtre le tableau par statut sans créer de suivi"],
  ])("respects an explicit table request even for a familiar file: %s", (rawText, prompt) => {
    expect(analyzeSourcesForWorkspace(csv(rawText, prompt))).toMatchObject({ mode: "generic", domain: "generic" });
  });

  it.each([
    [offers, "Ne compare pas les devis. Montre seulement le tableau."],
    [offers, "Don't compare the quotes; only show the rows."],
    [exercise, "Don't track the sessions. Just show the columns."],
  ])("does not confuse a negated operation with intent", (rawText, prompt) => {
    expect(analyzeSourcesForWorkspace(csv(rawText, prompt))).toMatchObject({ mode: "generic", domain: "generic" });
  });

  it("compares the exact priced columns without monetizing related quantities", () => {
    const result = analyzeSourcesForWorkspace(csv("Prestataire;Prix EUR;Impression (ml)\nAtlas;21;12\nNova;19;18", "Comparer les devis"));
    if (result.mode !== "create" || result.domain !== "quotes") throw new Error("Expected a real comparison");
    expect(result.surface.table.costColumns).toEqual([{ col: 1, header: "Prix EUR" }]);
    expect(result.surface.table.offers.map(row => row.totalCents)).toEqual([2100, 1900]);
  });

  it("keeps real quote imports working without a prescribed prompt", () => {
    const result = analyzeSourcesForWorkspace(csv(offers));
    if (result.mode !== "create" || result.domain !== "quotes") throw new Error("Expected a real comparison");
    expect(result.surface.table.offers.map(row => [row.name, row.totalCents, row.deliveryDays])).toEqual([["Atlas", 2500, 2], ["Nova", 2200, 4]]);
  });

  it.each([
    ['"Prestataire";"Total livraison comprise £";"Délai jours"\n"Atlas";"21";"2"\n"Nova";"19";"4"', "Comparer les devis sous 3 jours"],
    ['"Supplier";"Total incl delivery £";"Arrival days"\n"Atlas";"21";"2"\n"Nova";"19";"4"', "Compare quotes within 3 days"],
  ])("keeps the exact CSV from the manual-offer form, including the selected currency", (rawText, prompt) => {
    const result = analyzeSourcesForWorkspace(csv(rawText, prompt));
    if (result.mode !== "create" || result.domain !== "quotes") throw new Error("Expected comparison of manually entered offers");
    expect(result.surface.table.currency).toBe("£");
    expect(result.surface.initialState.$maxDays).toBe(3);
    expect(result.surface.table.offers.map(row => row.totalCents)).toEqual([2100, 1900]);
  });

  it("keeps a genuine activity workflow and its known and checked durations", () => {
    const result = analyzeSourcesForWorkspace(csv(exercise));
    if (result.mode !== "create" || result.domain !== "activity") throw new Error("Expected an activity tracker");
    expect([result.surface.totalMinutes, result.surface.doneMinutes]).toEqual([25, 10]);
  });

  it("keeps statement data local and recognizes an invalid genuine statement without inventing a tool", () => {
    const input = "Date;Libellé;Montant EUR\n01/11/2026;Magasin test;-20";
    const statement = analyzeSourcesForWorkspace(csv(input));
    expect(statement).toMatchObject({ mode: "create", domain: "ledger" });
    if (statement.mode === "create") expect(statement.surface.code).not.toContain("Magasin test");
    expect(analyzeSourcesForWorkspace(csv(input.replace("-20", "?")))).toMatchObject({ mode: "attention", domain: "ledger" });
  });

  it("does not turn a measured quantity with dates into a bank ledger", () => {
    const input = "Date;Nom;Montant (ml)\n01/11/2026;Indigo;12\n02/11/2026;Ocre;18";
    expect(analyzeSourcesForWorkspace(csv(input))).toMatchObject({ mode: "generic", domain: "generic" });
  });

  it("does not treat an unrelated CSV as refreshed offers while a comparison is open", () => {
    const initial = analyzeSourcesForWorkspace(csv(offers));
    if (initial.mode !== "create" || initial.domain !== "quotes") throw new Error("Expected a real comparison");
    const next = csv("Pigment;Impression (ml)\nIndigo;12\nOcre;18");
    expect(analyzeSourcesForWorkspace({
      ...next, incomingSourceId: next.sources[0]?.id, currentCode: initial.surface.code, currentState: initial.surface.initialState,
    })).toMatchObject({ mode: "generic", domain: "generic" });
  });
});


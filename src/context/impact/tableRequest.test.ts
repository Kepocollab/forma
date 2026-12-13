import { describe, expect, it } from "vitest";
import { readCsvSource } from "@/context/sources/csvReader";
import { singleWorkingSelection, requestsPlainTable } from "./tableRequest";

function csv() {
  return readCsvSource({ ownerWorkspaceId: "draft", title: "Teintes.csv", sizeBytes: 52,
    rawText: "Pigment;Volume;Interne\nOutremer;12 ml;Secret\nGarance;2 ml;Secret" });
}

describe("Opening a file as a working table is a deliberate, narrow action", () => {
  it.each(["Ouvre ce fichier en tableau modifiable.", "Affiche uniquement ce tableau", "Je voudrais un tableau éditable",
    "Make this CSV an editable table", "Show this spreadsheet", "Open a working copy of this CSV", "Ouvrir le CSV"])
    ("recognizes an unqualified table request: %s", message => expect(requestsPlainTable(message)).toBe(true));

  it.each(["", "Montre seulement la première colonne", "Compare ces offres sous forme de tableau",
    "Ne crée pas de tableau.", "Make a table and remove duplicates", "Ouvre ce tableau avec de nouveaux prix.",
    "Filtre les volumes de 12 à 17 ml", "Ouvre ce CSV et enregistre-le", "tableau de bord", "Open a blank table"])
    ("never discards edits or constraints: %s", message => expect(requestsPlainTable(message)).toBe(false));

  it("never chooses a document or its columns for the person", () => {
    const { source, excerpts } = csv();
    const excerpt = excerpts[0]!;
    expect(singleWorkingSelection([source], excerpts)).toEqual({ source, excerpt });
    expect(singleWorkingSelection([source, source], excerpts)).toBeNull();
    expect(singleWorkingSelection([source], [excerpt, excerpt])).toBeNull();
    expect(singleWorkingSelection([source], [{ ...excerpt, selected:false }])).toBeNull();
    expect(singleWorkingSelection([source], [{ ...excerpt, sourceId:"another" }])).toBeNull();
    expect(singleWorkingSelection([source], [{ ...excerpt, includedColumns:[] }])).toBeNull();
    expect(singleWorkingSelection([{ ...source, ownerWorkspaceId:"other" }], excerpts)).toBeNull();
    expect(singleWorkingSelection([{ ...source, availability:"error" }], excerpts)).toBeNull();
    expect(singleWorkingSelection([{ ...source, kind:"text" }], excerpts)).toBeNull();
  });
});

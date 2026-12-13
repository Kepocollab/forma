import { describe, expect, it } from "vitest";
import { requestedGestures, validateGestures } from "./gestureIntent";
import { validateOpenUiProgram } from "./liveRepair";
import { validateRequestFidelity } from "./requestFidelity";

function table(columns: string[], rows: string[][], id = "table"): string {
  const names = rows.map((_, index) => id + "Row" + (index + 1));
  return [
    "root = Surface([" + id + "])",
    id + " = DataTable(\"Original records\", " + JSON.stringify(columns) + ", [" + names.join(", ") + "])",
    ...rows.map((row, index) => names[index] + ' = TableRow("model-' + (index + 1) + '", ' + JSON.stringify(row) + ")"),
  ].join("\n");
}

const panels = "Fais un tableau pour noter ces mesures, puis laisse-moi trier.\nP-A — Épaisseur : 14 mm; P-B — Épaisseur : 41 mm.";
const workshopHeaders = ["Pigment", "Référence", "Épaisseur (mm)"];
const workshopRows = [["Indigo", "P-A", "14"], ["Indigo", "P-B", "41"]];
const recording = "Create an editable inventory table.\nReel A — Recorded duration: 46 s.";
const kitchen = "Crée un tableau de pesées.\nFarine — Masse mesurée : 120 g.";
const invoices = "Display these recorded values in a table.\nCT-12 — Quoted cost: 180 EUR.";

describe("request fidelity in a valid ordinary OpenUI data table", () => {
  it("reports measurements swapped across two explicit references even when their names are identical", () => {
    const validButWrong = table(workshopHeaders, [["Indigo", "P-A", "41"], ["Indigo", "P-B", "14"]]);
    expect(validateOpenUiProgram(validButWrong).ok).toBe(true);
    expect(validateGestures(requestedGestures(panels), validButWrong)).toEqual([]);
    const issues = validateRequestFidelity(panels, validButWrong);
    expect(issues).toHaveLength(2);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "value", row: "P-A", field: "Épaisseur", expected: "14 mm" }),
      expect.objectContaining({ kind: "value", row: "P-B", field: "Épaisseur", expected: "41 mm" }),
    ]));
  });

  it("ignores an unrelated output column, but catches the changed amount in the explicit column", () => {
    const wrong = table(["Ingrédient", "Portion théorique", "Masse mesurée"], [["Farine", "40 g", "102 g"]]);
    expect(validateOpenUiProgram(wrong).ok).toBe(true);
    expect(validateRequestFidelity(kitchen, wrong)).toEqual([
      expect.objectContaining({ kind: "value", row: "Farine", field: "Masse mesurée", expected: "120 g", observed: "102 g" }),
    ]);
  });

  it("rejects an explicitly recorded duration rendered as a mass, even if the digits were copied", () => {
    const wrong = table(["Reel", "Recorded duration"], [["Reel A", "46 g"]]);
    expect(validateOpenUiProgram(wrong).ok).toBe(true);
    expect(validateRequestFidelity(recording, wrong)).toEqual([
      expect.objectContaining({ kind: "unit", row: "Reel A", field: "Recorded duration", expected: "46 s", observed: "46 g" }),
    ]);
  });

  it("detects a non-equivalent conversion when both units are known", () => {
    const wrong = table(["Reel", "Recorded duration (min)"], [["Reel A", "46"]]);
    expect(validateRequestFidelity(recording, wrong)).toEqual([
      expect.objectContaining({ kind: "value", row: "Reel A", expected: "46 s" }),
    ]);
  });

  it("compares a literal cost in the same currency without assuming a foreign exchange rate", () => {
    const wrong = table(["Reference", "Quoted cost"], [["CT-12", "108 EUR"]]);
    expect(validateRequestFidelity(invoices, wrong)).toEqual([
      expect.objectContaining({ kind: "value", row: "CT-12", expected: "180 EUR" }),
    ]);
  });

  it.each([
    ["columns and input records may be reordered", panels, table(["Épaisseur (mm)", "Référence", "Pigment"], [["41", "P-B", "Indigo"], ["14", "P-A", "Indigo"]])],
    ["unit conversions can be equivalent", panels, table(["Référence", "Épaisseur (cm)"], [["P-A", "1,4"], ["P-B", "4.1"]])],
    ["a rounded conversion is not proof of an error", recording, table(["Reel", "Recorded duration (min)"], [["Reel A", "0.8"]])],
    ["a different currency is not provably wrong absent a rate", invoices, table(["Reference", "Quoted cost"], [["CT-12", "197 USD"]])],
    ["derived metrics do not substitute for the specified field", kitchen, table(["Ingrédient", "Estimation", "Masse mesurée"], [["Farine", "102 g", "120 g"]])],
    ["do not treat the nearest sounding heading as the same measure", kitchen, table(["Ingrédient", "Masse estimée"], [["Farine", "102 g"]])],
    ["ambiguous duplicate visible records are not identities", panels, table(workshopHeaders, [["Indigo", "P-A", "41"], ["Bleu", "P-A", "14"]])],
    ["ambiguous duplicate headings are not fields", recording, table(["Reel", "Recorded duration", "Recorded duration"], [["Reel A", "46 g", "46 s"]])],
    ["conflicting input values do not establish a fact", recording + "\nReel A — Recorded duration: 60 s.", table(["Reel", "Recorded duration"], [["Reel A", "12 s"]])],
    ["freeform numbers and a similar record do not establish a scoped fact", "We had 46 seconds in total. Show a table of the first one.", table(["Reel", "Recorded duration"], [["Reel A", "5 s"]])],
    ["a range is not an exact fact", "Recording works in a range.\nReel A — Recorded duration: 40–50 s.", table(["Reel", "Recorded duration"], [["Reel A", "44 s"]])],
    ["an output range or a compound duration is not a literal we can compare", recording, table(["Reel", "Recorded duration"], [["Reel A", "0 min 46 s"]])],
    ["a component symbol alone is not visible evidence of identity", recording, table(["Reel", "Recorded duration"], [["Other reel", "46 g"]]).replace("model-1", "Reel A")],
    ["a cell without a comparable unit is not a contradiction", recording, table(["Reel", "Recorded duration"], [["Reel A", "9"]])],
    ["a hidden table may not contradict the visible result", recording, table(["Reel", "Recorded duration"], [["Reel A", "46 s"]]) + "\n" + table(["Reel", "Recorded duration"], [["Reel A", "46 g"]], "hidden").split("\n").slice(1).join("\n")],
    ["two visible candidate tables are ambiguous, even if one sounds persuasive", recording, table(["Reel", "Recorded duration"], [["Reel A", "46 s"]]).replace("[table]", "[table, forecast]") + "\n" + table(["Reel", "Recorded duration"], [["Reel A", "46 g"]], "forecast").split("\n").slice(1).join("\n")],
    ["a match in a free-text note is not a declared row identity", recording, table(["Reel", "Note", "Recorded duration"], [["Different reel", "Reel A", "46 g"]])],
    ["an example inside a quoted prompt is not the user's recorded fact", "Only reproduce the layout of this example.\n> Reel A — Recorded duration: 46 s.", table(["Reel", "Recorded duration"], [["Reel A", "46 g"]])],
    ["a comparison example in a fenced block is not an assertion", "Only reproduce the layout.\n```example\nReel A — Recorded duration: 46 s.\n```", table(["Reel", "Recorded duration"], [["Reel A", "46 g"]])],
    ["mixed orders of magnitude in the same display column are ambiguous", panels, table(workshopHeaders, [["Indigo", "P-A", "1.4 cm"], ["Indigo", "P-B", "4.1 cm"]])],
    ["an ambiguous locale separator does not establish the number", "Record this thickness.\nP-A — Épaisseur : 1,234 mm.", table(workshopHeaders, [["Indigo", "P-A", "3"]] )],
    ["missing data is not a diagnosed contradiction", panels, table(workshopHeaders, workshopRows.slice(0, 1))],
    ["no explicit request fact means no blank refusal", "", table(["Reel", "Recorded duration"], [["Reel A", "46 g"]])],
  ] as const)("abstains when %s", (_reason, prompt, output) => {
    expect(validateRequestFidelity(prompt, output)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { normalizeOpenUiSyntax, validateOpenUiProgram } from "./liveRepair";
import { readRefineProgram } from "./refineLists";

const prefix = "root = Surface([table])\ntable = DataTable(\"Échantillons\", [\"Réf\", \"Lecture\"], [row])\n";
const tableWith = (id: string, value: string) => prefix + "row = TableRow(" + id + ", [\"Calibre\", " + value + "])";

function expectRow(code: string, id: string, value: string) {
  const normalized = normalizeOpenUiSyntax(code);
  expect(validateOpenUiProgram(normalized)).toEqual({ ok: true, errors: [] });
  const node = readRefineProgram(normalized).get("row")?.node;
  expect(node?.k === "Comp" && node.args[0]).toEqual({ k: "Str", v: id });
  expect(node?.k === "Comp" && node.args[1]).toEqual({ k: "Arr", els: [{ k: "Str", v: "Calibre" }, { k: "Str", v: value }] });
  expect(normalizeOpenUiSyntax(normalized)).toBe(normalized);
}

describe("normalizeOpenUiSyntax preserves user values, not just valid syntax", () => {
  it("preserves the apostrophe in both a stable row identifier and a readable label", () => {
    const id = "cœur-d’obsidienne";
    const value = "Retirer l’anneau d’Obsidienne aujourd’hui.";
    const code = tableWith(JSON.stringify(id), JSON.stringify(value));
    expect(normalizeOpenUiSyntax(code)).toBe(code);
    expectRow(code, id, value);
  });

  it("keeps typographic quotes literal even beside escaped ASCII quotes and a backslash", () => {
    const value = "Démonstration : « “miroir” » ; écrire \"bord\" \\ noyau.";
    const code = tableWith("\"A1\"", JSON.stringify(value));
    expect(normalizeOpenUiSyntax(code)).toBe(code);
    expectRow(code, "A1", value);
  });

  it("understands already-valid straight single quotes without rewriting escapes or curly apostrophes", () => {
    const raw = "'L’anneau \\'A\\' — «rayon»'";
    const code = tableWith("'A2'", raw);
    expect(normalizeOpenUiSyntax(code)).toBe(code);
    expectRow(code, "A2", "L’anneau 'A' — «rayon»");
  });

  it("repairs matched malformed delimiters and preserves different nested quote pairs", () => {
    const value = " Anneau “miroir” d’Azur ";
    expectRow(tableWith("“A3”", "«" + value + "»"), "A3", value);
  });

  it("finds the delimiter after an apostrophe inside a curly single-quoted value", () => {
    const value = "l’angle — 14 mm ; 1,20 €";
    expectRow(tableWith("‘A4’", "‘" + value + "’"), "A4", value);
  });

  it("keeps nested curly double quotes that precede a comma in the value", () => {
    const value = "Peser “Quartz”, puis noter la masse.";
    expectRow(tableWith("“A5”", "“" + value + "”"), "A5", value);
  });

  it("does not remove a literal semicolon or spaces at the end of a pending streamed string", () => {
    const fragment = prefix + "row = TableRow(\"A6\", [\"Calibre\", \"La valeur « juste » ;  ";
    expect(normalizeOpenUiSyntax(fragment)).toBe(fragment);
    const complete = fragment + "\"]) ; \t";
    expectRow(complete, "A6", "La valeur « juste » ;  ");
  });

  it("keeps the values and whitespace of escaped newlines, dates, units, and prices", () => {
    const value = " 03/04/2026 — 14,05 mm \t 39,90 €\nいただきます ;  ";
    const code = tableWith("\"A7\"", JSON.stringify(value));
    expect(normalizeOpenUiSyntax(code + " ; \t")).toBe(code);
    expectRow(code, "A7", value);
  });

  it("still repairs plain paired curly and guillemet delimiters in an enveloped payload", () => {
    const code = tableWith("“A8”", "«Silex»");
    const wrapped = "]]>openui:content?libraryVersion=forma-slow-burn\n" + code + " ; \n]]>openui:end";
    expect(normalizeOpenUiSyntax(wrapped)).toBe(tableWith("\"A8\"", "\"Silex\""));
    expectRow(wrapped, "A8", "Silex");
  });

  it("does not invent an outer closer or strip punctuation from unfinished typographic text", () => {
    const fragment = prefix + "row = TableRow(\"A9\", [\"Calibre\", «Le mot “Quartz” ;  ";
    expect(normalizeOpenUiSyntax(fragment)).toBe(fragment);
  });

  it("preserves a long literal containing thousands of paired marks, escape sequences and spaces", () => {
    const value = "L’anneau “mirroir”, \\".repeat(1800) + "  ".repeat(1200);
    const code = tableWith("\"A10\"", "«" + value.replace(/\\/g, "\\\\") + "»");
    expectRow(code, "A10", value);
  });
});

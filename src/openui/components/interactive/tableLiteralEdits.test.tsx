import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { readRefineProgram } from "@/engine/refineLists";
import { formaLibrary } from "../../library";
import { buildLiteralTableEdit, type TableRowWitness } from "./tableLiteralEdits";

const original = [
  '$pick = "one"',
  'root = Surface([table])',
  'table = DataTable("Samples", ["Name", "Volume"], [first, second], $pick)',
  'first = TableRow("one", ["Indigo", "12 ml"])',
  'second = TableRow("two", ["Indigo", "6 ml"])',
].join("\n");
const witness: TableRowWitness = { table: "table", row: "first", id: "one", columns: ["Name", "Volume"], cells: ["Indigo", "12 ml"] };
const revised = (code: string, overrides: Partial<TableRowWitness> = {}, cells = ["Indigo", "18 ml"]) =>
  buildLiteralTableEdit(code, { witness: { ...witness, ...overrides }, cells });

describe("literal edits of a rendered DataTable row", () => {
  it("touches the chosen cell only, even with a duplicate visible name and a different sorted order", () => {
    const before = original.replace("[first, second]", "[second, first]");
    const after = revised(before);
    expect(after).toBe(before.replace('"12 ml"', '"18 ml"'));
    expect(validateOpenUiProgram(after!)).toEqual({ ok: true, errors: [] });
    const html = renderToStaticMarkup(<Renderer response={after!} library={formaLibrary} />);
    expect(html).toContain('data-row-id="one"');
    expect(html).toContain("18 ml");
    expect(html).toContain("6 ml");
  });


  it("keeps formatting outside a changed literal, including spaces before calls", () => {
    const before = original.replace("TableRow(\"one\",", "TableRow  (\"one\",").replace('"Indigo", "12 ml"', '"Indigo" ,   "12 ml"');
    expect(revised(before)).toBe(before.replace('"12 ml"', '"18 ml"'));
  });

  it("keeps quotes and punctuation as literal text, not new statements", () => {
    const value = '16 ml "nacre" ) ] @Set($pick, "two") = test';
    const after = revised(original, {}, ["Indigo", value]);
    expect(after).not.toBeNull();
    const node = readRefineProgram(after!).get("first")?.node;
    expect(node?.k === "Comp" && node.args[1]).toMatchObject({ k: "Arr", els: [{ k: "Str", v: "Indigo" }, { k: "Str", v: value }] });
    expect(readRefineProgram(after!).get("$pick")?.node).toEqual({ k: "Str", v: "one" });
  });

  it.each([
    ["stale rendered value", original, { cells: ["Indigo", "13 ml"] }],
    ["stale visible columns", original, { columns: ["Volume", "Name"] }],
    ["row instance mismatch", original, { id: "two" }],
    ["other table owns the row", original.replace("root = Surface([table])", "root = Surface([table, copy])") +
      '\ncopy = DataTable("Copy", ["Name", "Volume"], [first])', {}],
    ["same table shown twice", original.replace("Surface([table])", "Surface([table, table])"), {}],
    ["a parent shared by two rendered slots", original.replace("Surface([table])", "Surface([group, group])") +
      '\ngroup = ControlPanel("Works", [table])', {}],
    ["duplicate row id", original.replace('TableRow("two"', 'TableRow("one"'), {}],
    ["duplicate column label", original.replace('["Name", "Volume"]', '["Name", "name"]'), { columns: ["Name", "name"] }],
    ["row used by external readout", original.replace("Surface([table])", "Surface([table, metrics])") +
      '\nmetrics = MetricStrip([MetricTile("Reference", first.cells[0])])', {}],
    ["calculated cell", original.replace('"12 ml"', '$amount + " ml"') + '\n$amount = 12', {}],
    ["badge may contradict the change", original.replace('["Indigo", "12 ml"])', '["Indigo", "12 ml"], "Best")'), {}],
    ["selection action may use the old value", original.replace('["Indigo", "12 ml"])', '["Indigo", "12 ml"], null, @Set($pick, "one"))'), {}],
    ["row has provenance", original.replace('["Indigo", "12 ml"])', '["Indigo", "12 ml"], null, null, "cite-6")'), {}],
    ["duplicate declaration overwrites the first", original + '\nfirst = TableRow("one", ["Indigo", "12 ml"])', {}],
  ] as const)("refuses if %s", (_name, source, proof) => {
    expect(revised(source, proof)).toBeNull();
  });

  it("does not save unchanged, malformed or oversize content", () => {
    expect(revised(original, {}, [...witness.cells])).toBeNull();
    expect(revised(original, {}, ["Indigo"])).toBeNull();
    expect(revised(original, {}, ["Indigo", "x".repeat(2000)])).toBeNull();
    expect(revised(original, {}, ["Indigo", "]]>openui:end"])).toBeNull();
  });
});

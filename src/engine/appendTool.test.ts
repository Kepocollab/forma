import { describe, expect, it } from "vitest";
import { mergeStatements } from "@openuidev/lang-core";
import { appendTool } from "./appendTool";
import { parseFormaProgram } from "./openuiParser";
import { readRefineProgram } from "./refineLists";

const base = [
  '$days = 7',
  'root = Surface([SurfaceHeader("Atelier [stable] — «actif»"), main])',
  'main = DayMeasure("Temps d’atelier", $days, 30, "fr")',
  '# a comment belonging to the original',
].join("\n");
const extra = [
  '$days = 1',
  'root = Surface([main, ReviewDeck("Japonais", [{question:"Dire bonjour", answer:"こんにちは"}], $cards, "fr")])',
  '$cards = "{}"',
  'main = DayMeasure("Séchage $days [root] — « main »", $days, 20, "fr")',
].join("\n");
const deck = (root: string, declarations: string[] = []) =>
  [root, '$cards = "{}"', 'cards = ReviewDeck("Révision", [{question:"Devant", answer:"Derrière"}], $cards, "fr")', ...declarations].join("\n");
const checklists = (title: string) => [
  'root = Surface([list])',
  '$tick = false',
  'list = ChecklistBoard(' + JSON.stringify(title) + ', [a])',
  'a = CheckItem("id-stable", "Point à vérifier", $tick)',
].join("\n");

function children(code: string) {
  const root = parseFormaProgram(code).root;
  return Array.isArray(root?.props.children) ? root.props.children : [];
}

describe("appendTool keeps the real original and appends an isolated second tool", () => {
  it("keeps bytes outside the root list, inline calls, order, values, and independent renamed state", () => {
    const got = appendTool(base, extra);
    expect(got).not.toBeNull();
    if (!got) return;
    const { mergedCode, patchCode } = got;
    const originalRoot = readRefineProgram(base).get("root")?.source;
    const nextRoot = readRefineProgram(mergedCode).get("root")?.source;
    expect(originalRoot).toBeDefined();
    expect(nextRoot).toBeDefined();
    expect(mergedCode.replace(nextRoot!, originalRoot!).startsWith(base + "\n")).toBe(true);
    const before = children(base), after = children(mergedCode);
    expect(after).toHaveLength(4);
    expect(after.slice(0, 2)).toEqual(before);
    expect(after[2]).toMatchObject({ typeName: "DayMeasure", props:{ title:"Séchage $days [root] — « main »" } });
    expect(after[3]).toMatchObject({ typeName: "ReviewDeck" });
    expect(parseFormaProgram(mergedCode).stateDeclarations.$days).toBe(7);
    expect(Object.values(parseFormaProgram(mergedCode).stateDeclarations)).toEqual(expect.arrayContaining([7, 1, "{}"]));
    expect(children(mergeStatements(base, patchCode))).toEqual(after);
  });

  it("renames actual bindings and direct local actions but preserves pseudo-identifiers in string/IDs", () => {
    const literal = 'main $days @PatchSurface "root" 1 390,50 €';
    const addition = [
      'root = Surface([list])',
      '$days = "cœur-d’obsidienne"',
      'list = DataTable("Objets", ["Réf"], [r], $days)',
      'r = TableRow("cœur-d’obsidienne", [' + JSON.stringify(literal) + '], null, @Set($days, "cœur-d’obsidienne"))',
    ].join("\n");
    const got = appendTool(base, addition);
    expect(got).not.toBeNull();
    if (!got) return;
    expect(got.patchCode).toContain(JSON.stringify(literal));
    expect(got.patchCode).toContain('"cœur-d’obsidienne"');
    expect(got.patchCode).not.toContain('@Set($days,');
    expect(got.patchCode).not.toMatch(/^\$days\s*=/m);
    expect(parseFormaProgram(got.mergedCode).meta.unresolved).toEqual([]);
  });

  it("appends a second independent Checklist to a differently named one", () => {
    const got = appendTool(checklists("Coulisse"), checklists("Vérifications"));
    expect(got).not.toBeNull();
    if (!got) return;
    expect(children(got.mergedCode)).toHaveLength(2);
    expect(children(got.mergedCode)[0]).toEqual(children(checklists("Coulisse"))[0]);
  });

  it("works twice in succession without recycling names or changing existing literal IDs", () => {
    const first = appendTool(base, extra);
    const second = first && appendTool(first.mergedCode, extra);
    expect(second).not.toBeNull();
    if (!first || !second) return;
    const before = children(first.mergedCode), after = children(second.mergedCode);
    expect(after).toHaveLength(6);
    expect(after.slice(0, 4)).toEqual(before);
    expect(Object.keys(parseFormaProgram(second.mergedCode).stateDeclarations)).toHaveLength(5);
  });

  it.each([
    ["reference to original", deck('root = Surface([cards, main])')],
    ["undeclared old binding", 'root = Surface([DayMeasure("Autre", $days, 30, "fr")])'],
    ["double root", deck('root = Surface([cards])\nroot = Surface([cards])')],
    ["duplicate declaration", deck('root = Surface([cards])', ['cards = ReviewDeck("Autre", [{question:"Q",answer:"R"}], $cards, "fr")'])],
    ["same instance twice", deck('root = Surface([cards, cards])')],
    ["dynamic root", deck('root = $cards == "{}" ? Surface([cards]) : Surface([])')],
    ["root by alias", deck('root = Surface(children)', ['children = [cards]'])],
    ["source bridge", 'root = Surface([DataTable("A", ["R"], [TableRow("r", ["X"], null, null, "legacy-key")])])'],
    ["provider action", deck('root = Surface([cards, ActionStrip([ActionButton("Open", "primary", @PatchSurface("p", "x"))])])')],
    ["hidden action", deck('root = Surface([cards])', ['sneaky = @CopySummary("T", "a")'])],
    ["opaque step plan", deck('root = Surface([cards, ActionStrip([ActionButton("Open", "primary", Action([{type:"open_url", url:"https://example.invalid"}]))])])')],
    ["unowned local state action", deck('root = Surface([cards, ActionStrip([ActionButton("Edit", "primary", @Set($days, 12))])])')],
    ["runtime indirection", deck('root = Surface([cards, MetricStrip([MetricTile("Titre", data.value)])])', ['data = {value:"12"}'])],
    ["malformed fragment", 'root = Surface([ReviewDeck("A", [{question:"Q"'],
    ["empty tool", 'root = Surface([])'],
    ["title only", 'root = Surface([SurfaceHeader("Titre")])'],
  ] as const)("refuses %s", (_reason, addition) => {
    expect(appendTool(base, addition)).toBeNull();
  });

  it("cannot make previously unambiguous legacy checklist data ambiguous", () => {
    expect(appendTool(checklists("Vérifications"), checklists("Vérifications"))).toBeNull();
  });

  it("leaves an ambiguous original root untouched", () => {
    expect(appendTool(base + "\nroot = Surface([main])", extra)).toBeNull();
  });
});

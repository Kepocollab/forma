import { describe, expect, it } from "vitest";
import { getReviewDeckEditWitness } from "./reviewDeckWitness";

const deck = 'left = ReviewDeck("Notes", [{question:"De l’encre ?",answer:"Un pigment."}], $left, "fr")';
const other = 'right = ReviewDeck("Notes", [{question:"Du papier ?",answer:"Des fibres."}], $right, "fr")';
const states = ['$left = ""', '$right = "{}"'];
const simple = (root = "root = Surface([left])", declarations = states) =>
  [root, ...declarations, deck].join("\n");

describe("a mounted ReviewDeck owns a unique writable state slot", () => {
  it("accepts an ordinary direct binding and returns its exact stable address", () => {
    expect(getReviewDeckEditWitness(simple(), "left")).toEqual({ statementId: "left", field: "$left", initial:"" });
  });

  it("does not infer ownership from titles when two independently bound decks have the same title", () => {
    const program = simple("root = Surface([left,right])") + "\n" + other;
    expect(getReviewDeckEditWitness(program, "left")).toMatchObject({ field: "$left" });
    expect(getReviewDeckEditWitness(program, "right")).toMatchObject({ field: "$right" });
  });

  it("recognizes a unique path through named render containers, not through string contents", () => {
    const program = simple("root = Surface([headline,grid])") + [
      '', 'headline = SurfaceHeader("Référence écrite : left et $left")',
      'grid = SectionGrid("2", [panel])', 'panel = ControlPanel("Révision", [left])',
    ].join("\n");
    expect(getReviewDeckEditWitness(program, "left")).toEqual({ statementId: "left", field: "$left", initial:"" });
  });

  it("accepts a valid literal JSON object initializer rather than demanding an empty field", () => {
    const prior = JSON.stringify(JSON.stringify({ i:1, known:[0], missed:[] }));
    expect(getReviewDeckEditWitness(simple(undefined, ['$left = '+prior]), "left")).toMatchObject({ field: "$left" });
  });

  it.each([
    ["unnamed statement", simple(), undefined],
    ["synthetic inline statement identifier", 'root = Surface([ReviewDeck("Notes", [{question:"Q",answer:"R"}], $left, "fr")])\n$left = ""', "root.0"],
    ["literal state instead of writable binding", simple().replace("$left, \"fr\"", '"", "fr"'), "left"],
    ["missing binding declaration", simple(undefined, []), "left"],
    ["duplicate binding declaration", simple(undefined, [...states, '$left = "{}"']), "left"],
    ["duplicate deck declaration, even with exactly equal source", simple() + "\n" + deck, "left"],
    ["duplicate root", simple() + "\nroot = Surface([left])", "left"],
    ["a binding initialized from another binding", simple(undefined, ['$left = $right', '$right = ""']), "left"],
    ["a nonstring state", simple(undefined, ['$left = 4']), "left"],
    ["a string that cannot initialize deck state losslessly", simple(undefined, ['$left = "not JSON"']), "left"],
    ["an array rather than an object state", simple(undefined, ['$left = "[]"']), "left"],
    ["two decks writing the same state", simple("root = Surface([left,right])") + "\n" + other.replace("$right", "$left"), "left"],
    ["a hidden deck or a hidden state alias still writing the slot", simple() + "\n" + other.replace("$right", "$left"), "left"],
    ["a dormant nondeck state reference", simple() + "\n$alias = $left", "left"],
    ["a named deck is orphaned even when the text names it", simple("root = Surface([headline])") + '\nheadline = SurfaceHeader("left / $left")', "left"],
    ["the same deck is mounted twice", simple("root = Surface([left,left])"), "left"],
    ["an ancestor is mounted twice", simple("root = Surface([panel,panel])") + '\npanel = ControlPanel("Révision", [left])', "left"],
    ["the deck is reached from two separate containers", simple("root = Surface([panel,grid])") + '\npanel = ControlPanel("Révision", [left])\ngrid = SectionGrid("2", [left])', "left"],
    ["a runtime alias is not a witnessed declaration", simple("root = Surface([alias])") + "\nalias = left", "left"],
    ["a non-render path through an action cannot witness a deck", simple("root = Surface([banner])") +
      '\nbanner = SurfaceHeader("Heading", left)', "left"],
  ] as const)("refuses %s", (_case, program, id) => {
    expect(getReviewDeckEditWitness(program, id)).toBeNull();
  });
});

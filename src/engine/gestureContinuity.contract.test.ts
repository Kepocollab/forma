import { describe, expect, it } from "vitest";
import { assignmentProgram, assignmentRefine } from "@/composition/program";
import { instrumentRequest } from "@/composition/instruments";
import { placeProgramFromPrompt } from "@/geography/program";
import { requestedGestures, validateGestures } from "./gestureIntent";
import { guardDestructivePatch, validateOpenUiProgram } from "./liveRepair";

const seat = "Seat four people at two tables of two. People: Ava, Lee, Jo and Kai. Ava and Lee must sit together.";
const map = "Show Lyon and Grenoble on a map.";
const review = "Flashcards: Sun = Soleil; Moon = Lune.";
const summary = [
  "root = Surface([heading, chart])",
  'heading = SurfaceHeader("Overview", "Interactive")',
  'chart = ProjectionChart("Progress", [0, 1, 2], "3 days", null, [0, 1, 2], "$")',
].join("\n");

function generated(prompt: string) {
  const result = instrumentRequest(prompt);
  if (!result || "issue" in result) throw new Error("Missing instrument fixture for: " + prompt);
  return result.code;
}

function patchFor(code: string, name: string) {
  const line = code.split("\n").find(statement => statement.startsWith(name + " = "));
  if (!line) throw new Error("Missing statement for: " + name);
  return line;
}

describe("OpenUI gesture acceptance, not merely parser validation", () => {
  it.each([
    [seat, assignmentProgram(seat)?.code],
    [map, placeProgramFromPrompt(map)?.code],
  ] as const)("rejects a decorative trend as the answer to %s", (prompt, proper) => {
    if (!proper) throw new Error("Missing valid reference program for: " + prompt);
    expect(validateOpenUiProgram(proper).ok).toBe(true);
    expect(validateOpenUiProgram(summary).ok).toBe(true);
    const intent = requestedGestures(prompt);
    expect(validateGestures(intent, proper)).toEqual([]);
    expect(validateGestures(intent, summary)).not.toEqual([]);
  });

  it.each([
    "Where is my biggest budget expense? Show the trend.",
    "Où est la plus grosse dépense de mon budget ? Montre l’évolution.",
  ])("does not mistake an analytical question for a place: %s", prompt => {
    expect(requestedGestures(prompt)?.places ?? null).toBeNull();
    expect(validateGestures(requestedGestures(prompt), summary)).toEqual([]);
  });

  it.each([
    "Fais une carte de révision avec le mot élan.",
    "Fais une carte de visite pour mon atelier.",
    "Fais une carte mentale sur les formes de nuages.",
    "Make a mind map of the forms of clouds.",
  ])("does not confuse other meanings of carte/map with geography: %s", prompt => {
    expect(requestedGestures(prompt)?.places ?? null).toBeNull();
    expect(placeProgramFromPrompt(prompt)).toBeNull();
  });

  it("uses the study-card deck, not a geographic map, for a supplied French pair", () => {
    const prompt = "Crée une carte de révision : Soleil = Sun.";
    const code = generated(prompt);
    expect(code).toContain("ReviewDeck(");
    expect(requestedGestures(prompt)?.places ?? null).toBeNull();
    expect(validateGestures(requestedGestures(prompt), code)).toEqual([]);
  });

  it("shows a clearly requested map before a decorative chart", () => {
    const places = placeProgramFromPrompt(map)?.code;
    if (!places) throw new Error("Missing map fixture");
    const chart = patchFor(summary, "chart");
    const first = places.replace("Surface([places])", "Surface([places, chart])") + "\n" + chart;
    const second = places.replace("Surface([places])", "Surface([chart, places])") + "\n" + chart;
    expect(validateOpenUiProgram(first).ok).toBe(true);
    expect(validateOpenUiProgram(second).ok).toBe(true);
    expect(validateGestures(requestedGestures(map), first)).toEqual([]);
    expect(validateGestures(requestedGestures(map), second)).not.toEqual([]);
  });

  it.each([
    "Show a chart of the values 0, 1, 2 first, then show Lyon and Grenoble on a map.",
    "Affiche d’abord un graphique des valeurs 0, 1, 2, puis montre Lyon et Grenoble sur une carte.",
  ])("honors the explicit chart-then-map order and does not treat the chart clause as a location: %s", prompt => {
    const places = placeProgramFromPrompt(map)?.code;
    if (!places) throw new Error("Missing map fixture");
    const chartFirst = places.replace("Surface([places])", "Surface([chart, places])") + "\n" + patchFor(summary, "chart");
    expect(validateOpenUiProgram(chartFirst).ok).toBe(true);
    const intent = requestedGestures(prompt);
    expect(intent?.places?.names).toEqual(["Lyon", "Grenoble"]);
    expect(validateGestures(intent, chartFirst)).toEqual([]);
  });

  it("does not turn a sales chart into a day measure when days refer to an unrelated sentence", () => {
    const prompt = "Show a vertical bar chart of weekly sales. I leave in seven days. Add a caption to the chart.";
    expect(requestedGestures(prompt)?.vertical ?? false).toBe(false);
    expect(validateGestures(requestedGestures(prompt), summary)).toEqual([]);
  });

  it("does not allow reviewing a card to overwrite the photo annotations in the same workspace", () => {
    const prompt = "Add pins to a photo and make flashcards: Sun = Soleil; Moon = Lune.";
    const code = generated(prompt);
    const intent = requestedGestures(prompt);
    expect(code).toContain("root = Surface([review, markup])");
    expect(validateGestures(intent, code)).toEqual([]);
    const shared = code
      .split("\n").filter(line => !line.startsWith("$marks = ")).join("\n")
      .replace("$marks,", "$deckState,");
    expect(validateOpenUiProgram(shared).ok).toBe(true);
    expect(validateGestures(intent, shared)).not.toEqual([]);
  });
});

describe("OpenUI refinement preserves the user's working instrument", () => {
  it("allows adding a card, but not silently changing the pair that existing progress is attached to", () => {
    const currentCode = generated(review);
    const line = patchFor(currentCode, "review");
    const append = line.replace("}],", '}, {question: "Cloud", answer: "Nuage"}],');
    expect(append).not.toBe(line);
    const instruction = "Add a flashcard for Cloud = Nuage.";
    const safe = guardDestructivePatch({ currentCode, patchCode: append, instruction });
    expect(validateOpenUiProgram(safe.mergedCode).ok).toBe(true);
    expect(safe.shouldRepair).toBe(false);

    const overwrite = append.replace("Moon", "Star");
    const candidate = guardDestructivePatch({ currentCode, patchCode: overwrite, instruction });
    expect(validateOpenUiProgram(candidate.mergedCode).ok).toBe(true);
    expect(candidate.shouldRepair).toBe(true);
  });

  it("allows explicit edits to an existing pair and a precisely named removal", () => {
    const currentCode = generated(review);
    const line = patchFor(currentCode, "review");
    const replace = guardDestructivePatch({
      currentCode, patchCode: line.replace("Lune", "La lune"),
      instruction: "Change the answer on the Moon card to La lune.",
    });
    expect(validateOpenUiProgram(replace.mergedCode).ok).toBe(true);
    expect(replace.shouldRepair).toBe(false);

    const named = guardDestructivePatch({
      currentCode, patchCode: line.replace(', {question: "Moon", answer: "Lune"}', ""),
      instruction: "Remove card Moon.",
    });
    expect(validateOpenUiProgram(named.mergedCode).ok).toBe(true);
    expect(named.shouldRepair).toBe(false);
    expect(named.mergedCode).toContain("Sun");
    expect(named.mergedCode).not.toContain("Moon");

    const both = guardDestructivePatch({
      currentCode, patchCode: line.replace(/\[\{.*\}\]/, "[]"),
      instruction: "Remove card Moon.",
    });
    expect(validateOpenUiProgram(both.mergedCode).ok).toBe(true);
    expect(both.shouldRepair).toBe(true);
  });

  it("does not allow echoed defaults to replace newer saved edits during an addition", () => {
    const currentCode = generated(review);
    const patchCode = '$deckState = "{}"\n' + patchFor(currentCode, "review")
      .replace("}],", '}, {question: "Cloud", answer: "Nuage"}],');
    const withSaved = guardDestructivePatch({
      currentCode, patchCode, instruction: "Add a flashcard for Cloud = Nuage.",
      liveState: { $deckState: '{"i":1,"back":true,"known":[0]}' },
    });
    expect(validateOpenUiProgram(withSaved.mergedCode).ok).toBe(true);
    expect(withSaved.shouldRepair).toBe(true);
  });

  it("does not drop the existing Meal field while adding a different field to the same seating tool", () => {
    const initial = assignmentProgram(seat)?.code;
    if (!initial) throw new Error("Missing seating fixture");
    const currentCode = assignmentRefine(initial, "Add the choice of Meal for each person.");
    const overwrite = assignmentRefine(initial, "Add the choice of Drink for each person.");
    const append = currentCode && assignmentRefine(currentCode, "Add the choice of Drink for each person.");
    if (!currentCode || !overwrite || !append) throw new Error("Missing field fixture");

    const instruction = "Add the choice of Drink for each person.";
    const safe = guardDestructivePatch({ currentCode, patchCode: patchFor(append, "assignments"), instruction });
    expect(validateOpenUiProgram(safe.mergedCode).ok).toBe(true);
    expect(safe.shouldRepair).toBe(false);

    const unsafe = guardDestructivePatch({ currentCode, patchCode: patchFor(overwrite, "assignments"), instruction });
    expect(validateOpenUiProgram(unsafe.mergedCode).ok).toBe(true);
    expect(unsafe.shouldRepair).toBe(true);
  });

  it("does not let removal of a heading remove unrelated editable data", () => {
    const currentCode = generated(review)
      .replace("root = Surface([review])", "root = Surface([heading, review, other])")
      + '\nheading = SurfaceHeader("Heading")\nother = SparkBar("Other", 1, 2)';
    const instruction = "Remove the heading.";
    const safe = guardDestructivePatch({ currentCode, patchCode: "root = Surface([review, other])", instruction });
    expect(validateOpenUiProgram(safe.mergedCode).ok).toBe(true);
    expect(safe.shouldRepair).toBe(false);
    const unsafe = guardDestructivePatch({ currentCode, patchCode: "root = Surface([other])", instruction });
    expect(validateOpenUiProgram(unsafe.mergedCode).ok).toBe(true);
    expect(unsafe.shouldRepair).toBe(true);
  });
});

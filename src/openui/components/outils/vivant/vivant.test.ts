import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { clearLastToolState, resetOutilBudgetForTests } from "../cadre/outilBudgetStore";
import { formatLiters, setOutilClock } from "../cadre/outilKit";
import {
  FridgeMagnets,
  HabitGrid,
  PillBox,
  PlantWatering,
  VIVANT_COMPONENTS,
  WaterGlass,
  formatFridgeSelection,
  formatHabitSelection,
  formatPillSelection,
  formatPlantSelection,
  formatWaterSelection,
  fridgeDayLabel,
  habitStreak,
  nextDose,
  parseFridgePaste,
  parseHabitPaste,
  parsePillSlotsPaste,
  parsePlantPaste,
  parseWaterPaste,
  isPlantWateredToday, plantDue,
  plantDueLabel, plantWateredLabel,
  suggestFridge,
  waterPace,
} from "./index";
import {
  hydrateFridgeState,
  hydrateHabitState,
  hydratePillState,
  hydratePlantState,
  hydrateWaterState,
  readToolFallback,
  writeToolSnapshot,
} from "./vivantHydrate";

const VivantStage = defineComponent({
  name: "VivantStage",
  description: "Test root container for Vivant OpenUI tools.",
  props: z.object({
    children: z.array(
      z.union([PillBox.ref, WaterGlass.ref, HabitGrid.ref, PlantWatering.ref, FridgeMagnets.ref]),
    ),
  }),
  component: ({ props, renderNode }) => createElement("div", { className: "vivant-stage" }, renderNode(props.children)),
});

const vivantLib = createLibrary({
  id: "vivant-test",
  root: "VivantStage",
  components: [VivantStage, ...VIVANT_COMPONENTS],
});

const schema = vivantLib.toJSONSchema();

function expectClean(program: string): void {
  const result = createParser(schema, "VivantStage").parse(program);
  expect(result.meta.errors).toEqual([]);
  expect(result.meta.unresolved).toEqual([]);
  expect(result.meta.orphaned).toEqual([]);
  expect(result.root?.typeName).toBe("VivantStage");
}

describe("t-vivant pure logic parity", () => {
  it("computes PillBox nextDose across today and tomorrow", () => {
    const tk = new Map<string, string>([["1:0", "08:12"]]);
    expect(nextDose(tk, [true, false, true], 1, 1000)?.when).toBe("ce soir, 20:00");
    expect(
      nextDose(
        new Map<string, string>([["1:0", "x"], ["1:2", "y"]]),
        [true, false, true],
        1,
        1000,
      )?.when,
    ).toBe("demain, matin");
  });

  it("computes WaterGlass pace and formatLiters without trailing zeros (Error #6)", () => {
    expect(waterPace(1250, 1000)).toBe("Dans ton rythme");
    expect(waterPace(500, 1000).startsWith("Un peu en retard")).toBe(true);
    expect(waterPace(1000, 600)).toBe("En avance sur ton rythme");
    expect(formatLiters(1500)).toBe("1,5 L");
    expect(formatLiters(1250)).toBe("1,25 L");
    expect(formatLiters(2000)).toBe("2 L");
  });

  it("computes HabitGrid streak including prior days and broken streak", () => {
    expect(habitStreak([true, true, false, false, false, false, false], 1, 9)).toBe(11);
    expect(habitStreak([true, false, false, false, false, false, false], 1, 2)).toBe(3);
    expect(habitStreak([false, false, false, false, false, false, false], 1, 4)).toBe(0);
  });

  it("computes PlantWatering due days and French labels", () => {
    expect(plantDueLabel(plantDue(2, 3))).toBe("en retard de 1 j");
    expect(plantDueLabel(plantDue(5, 5))).toBe("aujourd’hui");
    expect(plantDueLabel(plantDue(7, 5))).toBe("dans 2 j");
  });

  it("computes FridgeMagnets urgency labels and dinner suggestions", () => {
    const items = [
      { n: "Yaourts nature", d: 1 },
      { n: "Poulet", d: 2 },
      { n: "Épinards", d: 3 },
      { n: "Comté", d: 9 },
    ];
    expect(suggestFridge(items)).toBe("Poulet et épinards, ce soir.");
    expect(fridgeDayLabel(1)).toBe("demain");
    expect(suggestFridge([{ n: "Comté", d: 9 }])).toBe("Rien d’urgent cette semaine.");
  });

  it("treats ago === 0 as watered today (no infinite re-watering)", () => {
    expect(isPlantWateredToday(0)).toBe(true); expect(isPlantWateredToday(1)).toBe(false);
    expect(plantWateredLabel("fr")).toBe("Arrosée"); expect(plantWateredLabel("en")).toBe("Watered");
    const html = renderToStaticMarkup(createElement(Renderer, { response: '$s = ""\nroot = VivantStage([p])\np = PlantWatering(["Ficus:7:0"], $s, "fr")', library: vivantLib, isStreaming: false }));
    expect(html).toContain('data-watered="true"'); expect(html).toContain("is-watered"); expect(html).toContain("Arrosée");
  });
});

describe("OpenUI parser & Renderer contracts (5 Vivant tools)", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    ["pilulier", "eau", "habitudes", "arrosage", "frigo"].forEach(clearLastToolState);
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  afterEach(() => {
    setOutilClock(null);
  });

  it("parses all 5 Vivant components cleanly with strict positional args", () => {
    const program = [
      '$sPill = ""',
      '$sWater = ""',
      '$sHabit = ""',
      '$sPlant = ""',
      '$sFridge = ""',
      "root = VivantStage([pill, water, habit, plant, fridge])",
      'pill = PillBox(["Matin", "Soir"], $sPill, "fr")',
      'water = WaterGlass(2000, [250, 500], $sWater, "fr")',
      'habit = HabitGrid(["Marcher 20 min:9", "Lire 10 pages:2"], $sHabit, "fr")',
      'plant = PlantWatering(["Monstera:7:5:monstera", "Basilic:2:3:basil"], $sPlant, "fr")',
      'fridge = FridgeMagnets(["Poulet:2", "Comté:9"], $sFridge, "fr")',
    ].join("\n");
    expectClean(program);
  });

  it("renders WaterGlass with <g clip-path> on untransformed parent (Error #4) and 1,5 L (Error #6)", () => {
    const prog = [
      '$s = ""',
      "root = VivantStage([water])",
      'water = WaterGlass(2000, [500, 500, 500], $s, "fr")',
    ].join("\n");
    const html = renderToStaticMarkup(createElement(Renderer, { response: prog, library: vivantLib, isStreaming: false }));
    expect(html).toContain('data-outil-id="eau"');
    expect(html).toContain('data-ink="forest"');
    expect(html).toContain("1,5 L");
    expect(html).not.toContain("1,50 L");
    expect(html).not.toContain("<select");
    expect(html).toMatch(/<g clip-path="url\(#wt-c-[^"]+\)"><g class="wt-water" style="transform:translateY\([^)]+\)">/);
  });

  it("renders PlantWatering with <g clip-path> on untransformed parent (Error #4)", () => {
    const prog = [
      '$s = ""',
      "root = VivantStage([plant])",
      'plant = PlantWatering([], $s, "fr")',
    ].join("\n");
    const html = renderToStaticMarkup(createElement(Renderer, { response: prog, library: vivantLib, isStreaming: false }));
    expect(html).toContain('data-outil-id="arrosage"');
    expect(html).toContain('data-ink="forest"');
    expect(html).toContain("Basilic");
    expect(html).toMatch(/<g class="pt-drop-g" clip-path="url\(#pt-d-[^"]+\)"><rect class="pt-drop-f"[^>]*style="transform:translateY\([^)]+\)"/);
  });

  it("renders PillBox, HabitGrid, and FridgeMagnets inside OutilFrame with forest ink", () => {
    const pillHtml = renderToStaticMarkup(
      createElement(Renderer, { response: '$s = ""\nroot = VivantStage([p])\np = PillBox([], $s, "fr")', library: vivantLib }),
    );
    expect(pillHtml).toContain('data-outil-id="pilulier"');
    expect(pillHtml).toContain('data-ink="forest"');
    expect(pillHtml).toContain("08:12");

    const habitHtml = renderToStaticMarkup(
      createElement(Renderer, { response: '$s = ""\nroot = VivantStage([h])\nh = HabitGrid([], $s, "fr")', library: vivantLib }),
    );
    expect(habitHtml).toContain('data-outil-id="habitudes"');
    expect(habitHtml).toContain("Marcher 20 min");

    const fridgeHtml = renderToStaticMarkup(
      createElement(Renderer, { response: '$s = ""\nroot = VivantStage([f])\nf = FridgeMagnets([], $s, "fr")', library: vivantLib }),
    );
    expect(fridgeHtml).toContain('data-outil-id="frigo"');
    expect(fridgeHtml).toContain("Poulet et épinards, ce soir.");
    expect(fridgeHtml).toContain("is-urgent");
  });
});

describe("Selection Copy, Paste parsers & last-state persistence", () => {
  it("formats selected elements identically to specification", () => {
    expect(
      formatPillSelection(["1:0"], { rowsOn: [true, false, true], taken: { "1:0": "08:12" } }, 1, 1000, "fr"),
    ).toBe("Mar. Matin : pris à 08:12");
    expect(formatWaterSelection(1250, 2000, 1000, "fr")).toBe("1,25 L / 2 L · Dans ton rythme");
    expect(
      formatHabitSelection(
        ["h-0"],
        [{ id: "h-0", label: "Marcher 20 min", prior: 9, marks: [true, true, false, false, false, false, false] }],
        1,
        "fr",
      ),
    ).toBe("Marcher 20 min : série 11 j");
    expect(
      formatPlantSelection(["p-1"], [{ id: "p-1", name: "Basilic", every: 2, ago: 3, kind: "basil" }], "fr"),
    ).toBe("Basilic : en retard de 1 j");
    expect(
      formatFridgeSelection(["1"], [{ id: 1, name: "Poulet", days: 2 }], "fr"),
    ).toBe("Poulet (2 j)");
  });

  it("validates paste inputs and rejects incompatible clipboard text", () => {
    expect(parsePillSlotsPaste("Matin, Soir")).toEqual([true, false, true]);
    expect(parsePillSlotsPaste("texte incompatible")).toBeNull();

    expect(parseWaterPaste("250")).toBe(250);
    expect(parseWaterPaste("50 cl")).toBe(500);
    expect(parseWaterPaste("1,5 L")).toBe(1500);
    expect(parseWaterPaste("bonjour")).toBeNull();

    expect(parseHabitPaste("Méditer:3")).toEqual([{ label: "Méditer", prior: 3 }]);
    expect(parsePlantPaste("Ficus:7:4")).toEqual([{ name: "Ficus", every: 7, ago: 4, kind: "monstera" }]);
    expect(parsePlantPaste("rien")).toEqual([]);

    expect(parseFridgePaste("Carottes:4\nFromage:6")).toEqual([
      { name: "Carottes", days: 4 },
      { name: "Fromage", days: 6 },
    ]);
    expect(parseFridgePaste("Poulet (2 j)")).toEqual([{ name: "Poulet", days: 2 }]);
    expect(parseFridgePaste("sans date")).toEqual([]);
  });

  it("restores saved tool state across close and reopen via saveLastToolState/loadLastToolState", () => {
    const sig = JSON.stringify({ goalMl: 2000, initDrinks: [] });
    const snapshot = { drinks: [{ t: 500, ml: 250 }, { t: 900, ml: 500 }] };
    writeToolSnapshot("eau", sig, snapshot);
    const restored = readToolFallback<typeof snapshot>("eau", sig);
    expect(restored).toEqual(snapshot);
    expect(hydrateWaterState("", [], restored).drinks).toEqual(snapshot.drinks);
    expect(hydrateWaterState("", [], null).drinks).toEqual([]);
    expect(readToolFallback("eau", JSON.stringify({ goalMl: 2500, initDrinks: [] }))).toBeNull();
  });

  it("hydrates serialized $state JSON and renders EN locale cleanly across all 5 tools", () => {
    const pill = hydratePillState(JSON.stringify({ rowsOn: [true, true, false], taken: { "1:1": "12:30" } }), [], 1, 1000, null);
    expect(pill.rowsOn).toEqual([true, true, false]);
    expect(pill.taken["1:1"]).toBe("12:30");

    const habit = hydrateHabitState(
      JSON.stringify({ habits: [{ id: "h-x", label: "Meditate", prior: 3, marks: [true, true, false, false, false, false, false] }] }),
      [], 1, null,
    );
    expect(habit.habits[0]?.prior).toBe(3);

    const plant = hydratePlantState(JSON.stringify({ plants: [{ id: "p-x", name: "Ficus", every: 7, ago: 0, kind: "monstera" }] }), [], null);
    expect(plant.plants[0]?.name).toBe("Ficus");

    const fridge = hydrateFridgeState(JSON.stringify({ items: [{ id: 1, name: "Tofu", days: 1 }], waste: 2, seq: 1 }), [], null);
    expect(fridge.waste).toBe(2);

    const enProg = [
      '$s1 = ""\n$s2 = ""\n$s3 = ""\n$s4 = ""\n$s5 = ""',
      "root = VivantStage([a, b, c, d, e])",
      'a = PillBox([], $s1, "en")\nb = WaterGlass(2000, [500], $s2, "en")\nc = HabitGrid([], $s3, "en")',
      'd = PlantWatering([], $s4, "en")\ne = FridgeMagnets([], $s5, "en")',
    ].join("\n");
    const enHtml = renderToStaticMarkup(createElement(Renderer, { response: enProg, library: vivantLib, isStreaming: false }));
    expect(enHtml).toContain("Next dose");
    expect(enHtml).toContain("of 2 L");
    expect(enHtml).toContain("To water");
    expect(enHtml).toContain("Cook first");
  });

  it("enforces 2x2 PlantWatering grid and single-line due labels under 480px (Error #20)", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles/outils-vivant.css"), "utf8");
    expect(css).toMatch(/@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.pt-shelf\s*\{[^}]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(css).toMatch(/@media \(max-width:\s*480px\)\s*\{[\s\S]*?\.pt-due\s*\{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.pt\s*\{[^}]*position:\s*relative/);
  });
});

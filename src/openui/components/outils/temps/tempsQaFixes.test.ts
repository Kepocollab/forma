/* Unit & OpenUI SSR regression tests for Temps QA fixes (EN-08, EN-35). */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { resetOutilBudgetForTests, setSharedTimers } from "../cadre/outilBudgetStore";
import { hm, mmss, setOutilClock } from "../cadre/outilKit";
import {
  KitchenTimer,
  MorningRoutine,
  ROUTINE_MIN_DUR,
  TEMPS_COMPONENTS,
  adjustRoutineWindow,
  buildInitialTimerState,
  buildRoutineInitialState,
  parseTimerPaste,
  resolveTimerSeconds,
  wakeOf,
} from "./index";

const TestStack = defineComponent({
  name: "TestStack",
  description: "Test stack for Temps QA regression checks.",
  props: z.object({ children: z.array(z.union([KitchenTimer.ref, MorningRoutine.ref])) }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});

const tempsLib = createLibrary({ id: "temps-qa-fixes", root: "TestStack", components: [TestStack, ...TEMPS_COMPONENTS] });
const schema = tempsLib.toJSONSchema();

describe("Temps QA Wave 1 fixes (EN-35 & EN-08)", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    setSharedTimers([]);
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("EN-35: KitchenTimer preserves exact seconds (1.5m, 1m30, 90s -> 01:30) without rounding to 02:00", () => {
    expect(resolveTimerSeconds(1.5)).toBe(90);
    expect(resolveTimerSeconds(1, 30)).toBe(90);
    expect(resolveTimerSeconds(0, 90)).toBe(90);
    expect(resolveTimerSeconds(1.5, 90)).toBe(90);
    expect(mmss(resolveTimerSeconds(1.5))).toBe("01:30");

    expect(parseTimerPaste("1m30")).toEqual({ minutes: 1.5, seconds: 90 });
    expect(parseTimerPaste("Tea 1:30")).toEqual({ label: "Tea", minutes: 1.5, seconds: 90 });
    expect(parseTimerPaste("90s")).toEqual({ minutes: 1.5, seconds: 90 });
    expect(parseTimerPaste("1.5 min")).toEqual({ minutes: 1.5, seconds: 90 });

    const st = buildInitialTimerState(undefined, "Tea", 1.5, "en", []);
    expect(st.timers[0]?.total).toBe(90);
    expect(st.timers[0]?.left).toBe(90);

    const decimalProgram = '$s = ""\nroot = TestStack([KitchenTimer("Tea", 1.5, $s, "en")])';
    expect(createParser(schema, "TestStack").parse(decimalProgram).meta.errors).toEqual([]);
    const decimalHtml = renderToStaticMarkup(createElement(Renderer, { response: decimalProgram, library: tempsLib, isStreaming: false }));
    expect(decimalHtml).toContain("01:30");
    expect(decimalHtml).not.toContain("02:00");

    resetOutilBudgetForTests();
    const secProgram = '$s = ""\nroot = TestStack([KitchenTimer("Tea", 1, $s, "en", 30)])';
    expect(createParser(schema, "TestStack").parse(secProgram).meta.errors).toEqual([]);
    const secHtml = renderToStaticMarkup(createElement(Renderer, { response: secProgram, library: tempsLib, isStreaming: false }));
    expect(secHtml).toContain("01:30");
    expect(secHtml).not.toContain("02:00");
  });

  it("EN-08: MorningRoutine preserves short 5m step and exact 07:45 wake time before 08:15 departure", () => {
    expect(ROUTINE_MIN_DUR).toBeLessThanOrEqual(5);
    const st = buildRoutineInitialState(undefined, "08:15", ["Shower:15", "Coffee:10", "Pack:5"], "en", null, false);
    expect(st.steps.map((s) => ({ name: s.name, dur: s.dur }))).toEqual([
      { name: "Shower", dur: 15 },
      { name: "Coffee", dur: 10 },
      { name: "Pack", dur: 5 },
    ]);
    expect(hm(wakeOf(st.dep, st.steps))).toBe("07:45");

    // Departure +1 min shifts unpinned routine from 08:15/07:45 to 08:16/07:46
    const shifted = adjustRoutineWindow(st, "dep", 1);
    expect(hm(shifted.dep)).toBe("08:16");
    expect(hm(wakeOf(shifted.dep, shifted.steps))).toBe("07:46");

    const program = '$s = ""\nroot = TestStack([MorningRoutine("08:15", ["Shower:15", "Coffee:10", "Pack:5"], $s, "en")])';
    expect(createParser(schema, "TestStack").parse(program).meta.errors).toEqual([]);
    const html = renderToStaticMarkup(createElement(Renderer, { response: program, library: tempsLib, isStreaming: false }));
    expect(html).toContain("08:15");
    expect(html).toContain("07:45");
    expect(html).toContain("Shower");
    expect(html).toContain("Coffee");
    expect(html).toContain("Pack");
    expect(html).toContain('aria-valuenow="5"');
    expect(html).toContain('aria-label="5"');
  });
});

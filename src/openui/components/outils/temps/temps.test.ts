import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createParser } from "@openuidev/lang-core";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { addSharedTimer, clearLastToolState, resetOutilBudgetForTests, saveLastToolState, setSharedTimers } from "../cadre/outilBudgetStore";
import { TEAR_DISTANCE, tearMove, tearReady, tearPull, tearRelease, tearThrowTransform, tearTransform, type TearGesture } from "./CountdownBlock";
import { applyOutilSelection } from "../cadre/outilSelection";
import { daysBetween, hm, mmss, setOutilClock } from "../cadre/outilKit";
import {
  CountdownBlock,
  KitchenTimer,
  LEAVE_MODES,
  LeaveWhen,
  MorningRoutine,
  SleepCycles,
  TEMPS_COMPONENTS,
  angleToMin,
  bedtimes,
  buildInitialTimerState,
  formatCountdownCopy,
  formatLeaveCopy,
  formatRoutineCopy,
  formatSleepCopy,
  formatTimerCopy,
  leaveAt,
  mergeSharedTimersIntoModel,
  parseCountdownPaste,
  parseHmToMin,
  parseLeavePaste,
  parseRoutinePaste,
  parseRoutineStep,
  parseTimerPaste,
  wakeOf,
  wakes,
  wavePath,
  wedgePath,
} from "./index";

const TestStack = defineComponent({
  name: "TestStack",
  description: "Test container for Temps tools.",
  props: z.object({
    children: z.array(z.union([KitchenTimer.ref, MorningRoutine.ref, LeaveWhen.ref, SleepCycles.ref, CountdownBlock.ref])),
  }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});

const tempsLibrary = createLibrary({
  id: "temps-test",
  root: "TestStack",
  components: [TestStack, ...TEMPS_COMPONENTS],
});

const tempsSchema = tempsLibrary.toJSONSchema();

describe("t-temps pure logic tests (from mockups)", () => {
  beforeEach(() => {
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("01 KitchenTimer math: angleToMin, mmss, wedgePath", () => {
    expect(angleToMin(270)).toBe(45);
    expect(angleToMin(2)).toBe(1);
    expect(mmss(661)).toBe("11:01");
    expect(wedgePath(3600)).toContain("A72 72 0 1 1");
    expect(wedgePath(0)).toBe("");
  });

  it("02 MorningRoutine math: wakeOf with step toggles", () => {
    const steps = [12, 15, 8, 5, 10].map((d) => ({ dur: d, on: true }));
    expect(hm(wakeOf(495, steps))).toBe("07:25");
    steps[0]!.on = false;
    expect(hm(wakeOf(495, steps))).toBe("07:37");
  });

  it("03 LeaveWhen math: leaveAt", () => {
    expect(hm(leaveAt(870, 25, 10))).toBe("13:55");
    expect(hm(leaveAt(540, 35, 0))).toBe("08:25");
  });

  it("04 SleepCycles math: bedtimes, wakes & wavePath", () => {
    const b = bedtimes(420).map((x) => hm(x.at));
    expect(b[0]).toBe("21:45");
    expect(b[1]).toBe("23:15");
    expect(hm(wakes(1380)[1]!.at)).toBe("06:45");
    expect(wavePath(5)).toMatch(/^M16 24H/);
  });

  it("05 CountdownBlock math: daysBetween across month & year boundaries", () => {
    expect(daysBetween(new Date(2026, 11, 15), new Date(2026, 11, 27))).toBe(12);
    expect(daysBetween(new Date(2026, 11, 31), new Date(2027, 0, 1))).toBe(1);
  });
});

describe("OpenUI parser & Renderer contract for all 5 Temps components", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    setSharedTimers([]);
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("parses all 5 positional OpenUI programs with zero parser errors", () => {
    const programs = [
      '$s1 = ""\nroot = TestStack([KitchenTimer("Pâtes", 11, $s1, "fr")])',
      '$s2 = ""\nroot = TestStack([MorningRoutine("08:15", ["Douche:12", "Café:8"], $s2, "fr")])',
      '$s3 = ""\nroot = TestStack([LeaveWhen("Dentiste", "18:30", "bus", 10, $s3, "fr")])',
      '$s4 = ""\nroot = TestStack([SleepCycles("07:00", "wake", $s4, "fr")])',
      '$s5 = ""\nroot = TestStack([CountdownBlock(["Vacances:2026-12-26"], $s5, "fr")])',
    ];
    const parser = createParser(tempsSchema, "TestStack");
    for (const code of programs) {
      const parsed = parser.parse(code);
      expect(parsed.meta.errors).toEqual([]);
      expect(parsed.meta.unresolved).toEqual([]);
      expect(parsed.meta.orphaned).toEqual([]);
      expect(parsed.root?.typeName).toBe("TestStack");
    }
  });

  it("renders all 5 components inside OutilFrame with amber ink and zero native select", () => {
    const cases = [
      { code: '$s = ""\nroot = TestStack([KitchenTimer("Pâtes", 11, $s, "fr")])', id: "minuteur", text: "11:00" },
      { code: '$s = ""\nroot = TestStack([MorningRoutine("08:15", [], $s, "fr")])', id: "routine", text: "07:18" },
      { code: '$s = ""\nroot = TestStack([LeaveWhen("Dentiste", "18:30", "bus", 10, $s, "fr")])', id: "partir", text: "17:55" },
      { code: '$s = ""\nroot = TestStack([SleepCycles("07:00", "wake", $s, "fr")])', id: "sommeil", text: "23:15" },
      { code: '$s = ""\nroot = TestStack([CountdownBlock([], $s, "fr")])', id: "rebours", text: "Vacances" },
    ] as const;
    for (const item of cases) {
      resetOutilBudgetForTests();
      const html = renderToStaticMarkup(createElement(Renderer, { response: item.code, library: tempsLibrary, isStreaming: false }));
      expect(html).toContain(`data-outil-id="${item.id}"`);
      expect(html).toContain('data-ink="amber"');
      expect(html).toContain(item.text);
      expect(html).not.toContain("<select");
    }

    resetOutilBudgetForTests();
    const persisted = { seedKey: "Pâtes|11|fr", activeId: "t-1", timers: [{ id: "t-1", label: "Risotto", total: 1080, left: 1080, startedAt: null, done: false }] };
    expect(buildInitialTimerState(JSON.stringify(persisted), "Pâtes", 11, "fr", []).timers[0]?.label).toBe("Risotto");
    saveLastToolState("minuteur", persisted);
    const hydratedHtml = renderToStaticMarkup(
      createElement(Renderer, { response: '$s = ""\nroot = TestStack([KitchenTimer("Pâtes", 11, $s, "fr")])', library: tempsLibrary, isStreaming: false }),
    );
    clearLastToolState("minuteur");
    expect(hydratedHtml).toContain("Risotto");
    expect(hydratedHtml).toContain("18:00");
  });
});

describe("Selection, Copy/Paste & Shared RecipeCard timer sync", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    setSharedTimers([]);
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("formats Copy and parses Paste across all 5 tools", () => {
    // 01 Timer
    expect(parseTimerPaste("Pâtes 12 min")).toEqual({ label: "Pâtes", minutes: 12 });
    expect(parseTimerPaste("15")).toEqual({ minutes: 15 });
    expect(parseTimerPaste("abc")).toBeNull();
    expect(parseTimerPaste("0")).toBeNull();
    expect(formatTimerCopy([{ id: "t-1", label: "Pâtes", total: 660, left: 660, startedAt: null, done: false }], ["t-1"], "fr")).toBe("Pâtes : 11:00");

    // 02 Routine
    expect(parseRoutinePaste("Yoga:15\nCafé:8")).toEqual([{ name: "Yoga", dur: 15 }, { name: "Café", dur: 8 }]);
    expect(parseRoutineStep("Café 15 min", 1)).toMatchObject({ name: "Café", dur: 15, on: true });
    expect(parseRoutinePaste("rien ici")).toEqual([]);
    const selRoutine = applyOutilSelection({ selectedIds: [], anchorId: null }, "s1", ["s1", "s2"]);
    expect(formatRoutineCopy([{ id: "s1", name: "Douche", dur: 12, on: true }, { id: "s2", name: "Café", dur: 8, on: true }], selRoutine.selectedIds)).toBe("Douche : 12 min");

    // 03 LeaveWhen
    expect(parseLeavePaste("18:30")).toEqual({ atMin: 1110 });
    expect(parseLeavePaste("Gare 18:30")).toEqual({ event: "Gare", atMin: 1110 });
    expect(parseLeavePaste("demain")).toBeNull();
    expect(formatLeaveCopy("Dentiste", 1075, LEAVE_MODES[2]!, 10, "fr")).toBe("Dentiste · Départ 17:55 (Bus 25 min, marge 10 min)");

    // 04 SleepCycles
    expect(parseHmToMin("06:30")).toBe(390);
    expect(parseHmToMin("9h")).toBe(540);
    expect(formatSleepCopy(23 * 60 + 15, 7 * 60, 5, "fr")).toBe("Coucher 23:15 → Réveil 07:00 (5 cycles · 7 h 30)");

    // 05 CountdownBlock
    const refToday = new Date(2026, 11, 15, 0, 0, 0, 0);
    expect(parseCountdownPaste("Départ:2026-12-30", refToday)[0]?.iso).toBe("2026-12-30");
    expect(parseCountdownPaste("Passé:2026-12-01", refToday)).toEqual([]);
    expect(formatCountdownCopy({ id: "v", name: "Vacances", iso: "2026-12-26" }, "fr", refToday)).toBe("Vacances : J-11 (26 décembre)");
  });

  it("receives timers published from RecipeCard via shared timer store", () => {
    const added = addSharedTimer({ label: "Mijoter", seconds: 900, source: "recipe-card" });
    const base = buildInitialTimerState(undefined, "Pâtes", 11, "fr", []);
    const merged = mergeSharedTimersIntoModel(base, [added], false);
    expect(merged?.timers.some((t) => t.id === added.id && t.label === "Mijoter" && t.left === 900)).toBe(true);

    const html = renderToStaticMarkup(
      createElement(Renderer, { response: '$s = ""\nroot = TestStack([KitchenTimer("Pâtes", 11, $s, "fr")])', library: tempsLibrary, isStreaming: false }),
    );
    expect(html).toContain("Mijoter");
    expect(html).toContain("15:00");
  });

  it("enforces >= 12px typography floor, high-contrast >= 34px delete button, and cleared dial 0 label (fixes Error #23)", () => {
    const css = readFileSync(path.resolve(process.cwd(), "src/styles/outils-temps.css"), "utf8");
    const fontSizes = [...css.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
    expect(fontSizes.length).toBeGreaterThan(5);
    expect(Math.min(...fontSizes)).toBeGreaterThanOrEqual(12);
    expect(css).toContain(".sl-t { font-size: 12px;");
    expect(css).toMatch(/\.tm-x\s*\{[^}]*width:\s*34px;[^}]*height:\s*34px;[^}]*background:\s*var\(--chip\);[^}]*color:\s*var\(--fg\);/);
    expect(css.toLowerCase()).not.toMatch(/#(?:007aff|3b82f6|2563eb|0000ff)/);

    resetOutilBudgetForTests();
    const timerHtml = renderToStaticMarkup(
      createElement(Renderer, { response: '$s = ""\nroot = TestStack([KitchenTimer("Pâtes", 11, $s, "fr")])', library: tempsLibrary, isStreaming: false }),
    );
    const labZero = /<text[^>]*class="tm-lab"[^>]*x="([^"]+)"[^>]*y="([^"]+)"[^>]*>0<\/text>/.exec(timerHtml);
    expect(labZero).not.toBeNull();
    expect(Number(labZero?.[1])).toBe(100);
    expect(Number(labZero?.[2])).toBeGreaterThanOrEqual(45);
    expect(timerHtml).toContain('x="154.0" y="100.0">15</text>');
    expect(timerHtml).toContain('x="100.0" y="154.0">30</text>');
    expect(timerHtml).toContain('x="46.0" y="100.0">45</text>');
  });
});

describe("CountdownBlock short tear gesture", () => {
  const start = (overrides: Partial<TearGesture> = {}): TearGesture => ({ x: 100, y: 50, dx: 0, dy: 0, t: 1000, id: 1, ...overrides });

  it("tears on short (~20 px) or diagonal pulls and changes event, while hover moves do nothing", () => {
    expect(TEAR_DISTANCE).toBe(18);
    expect(tearPull(0, 20)).toBeGreaterThanOrEqual(TEAR_DISTANCE);
    expect(tearPull(-16, 16)).toBeGreaterThanOrEqual(TEAR_DISTANCE);

    // Short downward pull (20 px, below the old 42 px threshold) tears and advances the event.
    const short = tearRelease(start(), 100, 70, 1400, 3, 0);
    expect(short.torn).toBe(true);
    expect(short.nextIdx).toBe(1);

    // Diagonal pull (sideways + down) tears and wraps on the last event.
    const diagonal = tearRelease(start(), 116, 66, 1400, 3, 2);
    expect(diagonal.torn).toBe(true);
    expect(diagonal.nextIdx).toBe(0);

    // Quick flick (>= 10 px and >= 0.32 px/ms) tears; the same slow pull settles back.
    expect(tearReady(0, 11, 30)).toBe(true);
    expect(tearReady(0, 11, 600)).toBe(false);

    // A plain pointermove with no pressed button is ignored (no transform, no ready state).
    expect(tearMove(start(), 116, 66, 0, 1100)).toBeNull();

    // Pressed drag follows the pointer 1:1 and flags ready state as soon as the short threshold is met.
    const live = tearMove(start(), 110, 70, 1, 1200);
    expect(live).not.toBeNull();
    expect(live?.transform).toBe(tearTransform(10, 20));
    expect(live?.transform).toBe("translate3d(4.5px, 13.6px, 0) rotate(2.10deg)");
    expect(live?.ready).toBe(true);
    expect(live?.tear).toMatchObject({ x: 100, y: 50, dx: 10, dy: 20, t: 1000, id: 1 });
    expect(tearMove(start(), 100, 58, 1, 1100)?.ready).toBe(false);

    // Throw direction keeps the sign of dx (left drag throws left, right drag throws right).
    expect(tearThrowTransform(-30, 20)).toContain("translate3d(-");
    expect(tearThrowTransform(-30, 20)).toMatch(/rotate\(-\d/);
    expect(tearThrowTransform(30, 20)).toContain("translate3d(27.5px");
  });

  it("keeps the CSS tear-ready tension cue, reduced-motion override and <= 300 lines", () => {
    const css = readFileSync(path.resolve(process.cwd(), "src/styles/outils-temps.css"), "utf8");
    const tsx = readFileSync(path.resolve(process.cwd(), "src/openui/components/outils/temps/CountdownBlock.tsx"), "utf8");
    expect(css).toContain('.ep-sheet[data-tear-ready="true"]');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^\n]*\.ep-add-pop\[data-closing\][^\n]*\.ep-sheet\s*\{\s*transition: none !important;/);
    expect(css).toContain(".ep-add-pop[data-closing]");
    expect(css).toContain("@keyframes ep-pop-out");
    expect(css).toContain(".ep-add-pop button:focus-visible");
    expect(css).not.toContain(".ep-add-pop :is(button, input):focus-visible");
    expect(css).toContain(".ep-add-pop .ep-in:is(:focus, :focus-visible) { outline: none; box-shadow: none; border-color: var(--control-edge); }");
    expect(tsx).toContain("usePanelPresence(adding, 170)");
    expect(tsx).toContain("data-closing={!adding || undefined}");
    expect(tsx).toContain("inert={!adding || undefined}");
    expect(tsx).toContain('className="ep-in forma-field-flat"');
    expect(css.trimEnd().split("\n").length).toBeLessThanOrEqual(300);
    expect(tsx.trimEnd().split("\n").length).toBeLessThanOrEqual(300);
  });
});

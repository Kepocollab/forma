import { mergeStatements, Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { formaLibrary } from "@/openui/library";
import { arrange, edit, fixtureGateway, id, lines } from "./visibleEditFixture";

function validPatch(code: string, patch: string) {
  expect(validateOpenUiProgram(mergeStatements(code, patch, "root"))).toEqual({ ok: true, errors: [] });
}

afterEach(() => vi.unstubAllGlobals());

describe("an AI refinement must preserve the controls the person actually sees", () => {
  it("does not swap two authored switch values when renaming the heading", async () => {
    const before = lines(
      '$quiet = false', '$lamp = false', 'root = Surface([heading, settings])',
      'heading = SurfaceHeader("Workshop")', 'settings = ControlPanel("Settings", [quiet, lamp])',
      'quiet = ToggleSwitch("quiet", "Quiet mode", $quiet)',
      'lamp = ToggleSwitch("lamp", "Reading light", $lamp)',
    );
    const wanted = 'heading = SurfaceHeader("Evening")';
    const unsafe = lines(wanted,
      'quiet = ToggleSwitch("quiet", "Quiet mode", $lamp)',
      'lamp = ToggleSwitch("lamp", "Reading light", $quiet)',
    );
    validPatch(before, unsafe);
    const h = arrange(before, { $quiet: true, $lamp: false });
    fixtureGateway(unsafe, wanted);
    await edit(h, "Rename the heading", "Rename the workspace heading to Evening.", true);
    const saved = h.find(id)!;
    expect(saved.code).toContain(wanted);
    expect(saved.code).toContain('quiet = ToggleSwitch("quiet", "Quiet mode", $quiet)');
    expect(saved.code).toContain('lamp = ToggleSwitch("lamp", "Reading light", $lamp)');
    expect(saved.state).toEqual({ $quiet: true, $lamp: false });
  });

  it.each([
    {
      type: "ChecklistBoard", prefix: "checklist", board: 'board = ChecklistBoard("Opening", [entry])',
      entry: 'entry = CheckItem("inventory", "Count boxes", $done)',
      state: { customItems: [{ id: "custom-1", label: "Open the side door", meta: "you", checked: true }], renamed: { inventory: "Count blue boxes" } },
    },
    {
      type: "TimelineBoard", prefix: "timeline", board: 'board = TimelineBoard("Opening", $filter, [entry])',
      entry: 'entry = TimelineItem("inventory", "Morning", "Count boxes", "09:00", $done)',
      state: { customItems: [{ id: "custom-1", phase: "Morning", title: "Open the side door", window: "08:30", note: "", done: true }], renamed: { inventory: "Count blue boxes" } },
    },
  ])("keeps manual rows and renamed items in $type when only the outer heading changes", async ({ type, prefix, board, entry, state }) => {
    const before = lines(
      '$done = false', ...(type === "TimelineBoard" ? ['$filter = "All"'] : []),
      'root = Surface([heading, board])', 'heading = SurfaceHeader("Workshop")', board, entry,
    );
    const wanted = 'heading = SurfaceHeader("Evening")';
    const unsafe = lines(wanted, board.replace('"Opening"', '"Evening"'));
    validPatch(before, unsafe);
    const stored = { ["$done"]: true, [prefix + ":Opening"]: state };
    const h = arrange(before, stored);
    fixtureGateway(unsafe, wanted);
    await edit(h, "Rename the heading", "Rename the workspace heading to Evening.", true);
    const saved = h.find(id)!;
    expect(saved.code).toContain(wanted);
    // These real components read their custom rows by the display title.
    expect(saved.code).toContain(board);
    expect(saved.state[prefix + ":Opening"]).toEqual(state);
  });

  it("keeps the displayed saved duration when the model merely renames a view", async () => {
    const before = lines(
      '$days = 4', 'root = Surface([measure])', 'measure = DayMeasure("Drying", $days, 30, "en")',
    );
    const unsafe = 'measure = DayMeasure("Drying time", $days, 10, "en")';
    const wanted = 'measure = DayMeasure("Drying time", $days, 30, "en")';
    validPatch(before, unsafe);
    const h = arrange(before, { $days: 18 });
    fixtureGateway(unsafe, wanted);
    await edit(h, "Rename the view", "Rename Drying to Drying time.", true);
    const saved = h.find(id)!;
    // Renderer hydrates variables in an effect, unavailable during SSR. Give the
    // exact hydrated input to the real component as a literal for this render.
    const displayed = saved.code.replace(/^\$days = .+\n/m, "").replace(", $days,", ", " + JSON.stringify(saved.state.$days) + ",");
    const html = renderToStaticMarkup(<Renderer response={displayed} library={formaLibrary} />);
    expect(saved.code).toContain('DayMeasure("Drying time"');
    expect(saved.state.$days).toBe(18);
    expect(html).toContain('data-measure-days="18"');
  });

  it("can change one explicit budget field without reverting another edited number", async () => {
    const before = lines(
      '$paper = 12', '$buffer = 3', 'root = Surface([heading, budget])',
      'heading = SurfaceHeader("Print budget")', 'budget = ControlPanel("Amounts", [paper, buffer])',
      'paper = SliderControl("paper", "Paper budget", $paper, 0, 100, 1)',
      'buffer = SliderControl("buffer", "Safety buffer", $buffer, 0, 100, 1)',
    );
    const unsafe = lines('$paper = 42', '$buffer = 3');
    validPatch(before, unsafe);
    const h = arrange(before, { $paper: 30, $buffer: 70 });
    fixtureGateway(unsafe, '$paper = 42');
    await edit(h, "Change paper budget", "Set the Paper budget to 42.", true);
    expect(h.find(id)?.state).toEqual({ $paper: 42, $buffer: 70 });
  });

  it("does not hide the destination of a moved envelope when correcting its overall limit", async () => {
    const before = lines(
      '$moves = ""', 'root = Surface([budget])',
      'budget = EnvelopeBoard("Supplies", [{id:"ink",label:"Ink",amount:10,group:"To sort"}], ["To sort","Later"], "€", $moves, "en", 50)',
    );
    const oldBoard = before.split("\n")[2]!;
    const wanted = oldBoard.replace(", 50)", ", 65)");
    const unsafe = wanted.replace('"Later"', '"Tomorrow"');
    validPatch(before, unsafe);
    const h = arrange(before, { $moves: JSON.stringify({ moves: { ink: "Later" }, amounts: { ink: 12 } }) });
    fixtureGateway(unsafe, wanted);
    await edit(h, "Correct cap", "Set the total spending limit to 65 euros.", true);
    const saved = h.find(id)!;
    expect(saved.code).toContain(wanted);
    expect(saved.state.$moves).toBe('{"moves":{"ink":"Later"},"amounts":{"ink":12}}');
  });
});

describe("reopening keeps edited values attached to the same visible tools", () => {
  it("rejects a regenerated program that invisibly trades two saved durations", async () => {
    const before = lines(
      '$dry = 4', '$pack = 6', 'root = Surface([drying, packing])',
      'drying = DayMeasure("Drying", $dry, 30, "en")',
      'packing = DayMeasure("Packing", $pack, 30, "en")',
    );
    const swapped = before.replace('"Drying", $dry', '"Drying", $pack').replace('"Packing", $pack', '"Packing", $dry');
    expect(validateOpenUiProgram(swapped)).toEqual({ ok: true, errors: [] });
    const h = arrange(before, { $dry: 18, $pack: 3 });
    fixtureGateway(swapped, swapped);
    await h.actions.relaunch(id);
    expect(h.find(id)?.state).toEqual({ $dry: 18, $pack: 3 });
    expect(h.find(id)?.code).toContain('drying = DayMeasure("Drying", $dry, 30, "en")');
    expect(h.find(id)?.code).toContain('packing = DayMeasure("Packing", $pack, 30, "en")');
  });
});

describe("valid changes still go through and can be undone", () => {
  it("adds one checklist item without hiding manually added or renamed items", async () => {
    const before = lines(
      '$done = false', 'root = Surface([board])',
      'board = ChecklistBoard("Opening", [entry])', 'entry = CheckItem("inventory", "Count boxes", $done)',
    );
    const savedRows = { customItems: [{ id: "custom-1", label: "Unlock the side door", meta: "you", checked: true }], renamed: { inventory: "Count blue boxes" } };
    const h = arrange(before, { $done: true, "checklist:Opening": savedRows });
    const undo = vi.spyOn(h.ctx, "recordUndo");
    const gateway = fixtureGateway(lines(
      '$lights = false', 'board = ChecklistBoard("Opening", [entry, lights])',
      'lights = CheckItem("lights", "Check lights", $lights)',
    ));
    await edit(h, "Add an item", "Add a checklist item called Check lights.");
    expect(h.find(id)?.code).toContain('ChecklistBoard("Opening", [entry, lights])');
    expect(h.find(id)?.state).toEqual({ $done: true, "checklist:Opening": savedRows, $lights: false });
    expect(gateway).toHaveBeenCalledTimes(1);
    expect(undo).toHaveBeenCalledWith(id, { code: before, state: { $done: true, "checklist:Opening": savedRows }, patchCount: 2 });
  });

  it("commits a correction of a single named value directly, with the prior value in undo", async () => {
    const before = lines(
      '$paper = 12', '$buffer = 3', 'root = Surface([heading, panel])',
      'heading = SurfaceHeader("Print budget")', 'panel = ControlPanel("Amounts", [paper, buffer])',
      'paper = SliderControl("paper", "Paper budget", $paper, 0, 100, 1)',
      'buffer = SliderControl("buffer", "Safety buffer", $buffer, 0, 100, 1)',
    );
    const previous = { $paper: 30, $buffer: 70 };
    const h = arrange(before, previous);
    const undo = vi.spyOn(h.ctx, "recordUndo");
    const gateway = fixtureGateway('$paper = 42');
    await edit(h, "Change paper budget", "Set the Paper budget to 42.");
    expect(h.find(id)?.state).toEqual({ $paper: 42, $buffer: 70 });
    expect(gateway).toHaveBeenCalledTimes(1);
    expect(undo).toHaveBeenCalledWith(id, { code: before, state: previous, patchCount: 2 });
  });

  it("allows the user to rearrange the layout while retaining the same two controls and values", async () => {
    const before = lines(
      '$dry = 4', '$pack = 6', 'root = Surface([drying, packing])',
      'drying = DayMeasure("Drying", $dry, 30, "en")',
      'packing = DayMeasure("Packing", $pack, 30, "en")',
    );
    const state = { $dry: 18, $pack: 3 };
    const h = arrange(before, state);
    const gateway = fixtureGateway('root = Surface([packing, drying])');
    await edit(h, "Rearrange the tools", "Move Packing before Drying.");
    expect(h.find(id)?.code).toContain('root = Surface([packing, drying])');
    expect(h.find(id)?.state).toEqual(state);
    expect(gateway).toHaveBeenCalledTimes(1);
  });

  it("keeps a drag that arrived after the model had inspected the earlier range", async () => {
    const before = lines('$days = 4', 'root = Surface([measure])', 'measure = DayMeasure("Drying", $days, 30, "en")');
    const h = arrange(before, { $days: 18 });
    const candidate = 'measure = DayMeasure("Drying time", $days, 20, "en")';
    let deliver: (() => void) | undefined;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      expect(url).toBe("/api/live");
      return new Promise<Response>(resolve => { deliver = () => resolve(new Response(
        "event: delta\ndata: " + JSON.stringify({ delta: candidate }) + '\n\nevent: done\ndata: {"ok":true}\n\n',
        { headers: { "content-type":"text/event-stream" } },
      )); });
    }));
    const running = edit(h, "Rename the view", "Rename Drying to Drying time.");
    expect(deliver).toBeDefined();
    const stagedByDrag = { ...h.find(id)!, state: { $days: 28 }, updatedAt: 2 };
    h.ctx.liveState.current = stagedByDrag.state;
    h.upsert(stagedByDrag);
    deliver?.();
    await running;
    expect(h.find(id)).toMatchObject({ code: before, state: { $days: 28 }, patchCount: 2 });
    expect(h.registry.get(id)?.phase).toBe("error");
  });
});

describe("saved measurements and calculations keep their meaning", () => {
  it.each([
    ["Supply weight", "kg", "lb", 10, 22.05, "0, 661.39, 0.02", "Convert Supply weight from kg to lb."],
    ["Curing time", "h", "min", 2, 120, "0, 18000, 0.6", "Convert Curing time from hours to minutes."],
    ["Kiln temperature", "°C", "°F", 20, 68, "32, 572, 0.02", "Convertis Kiln temperature de °C en °F."],
  ] as const)("rejects only relabelling %s and accepts a mathematically equivalent conversion", async (label, from, to, old, converted, range, request) => {
    const slider = `measure = SliderControl("measure", "${label}", $value, 0, 300, 0.01, "", "${from}")`;
    const before = lines("$value = 0", "root = Surface([measure])", slider);
    const relabelled = slider.replace(`"${from}"`, `"${to}"`);
    const convertedSlider = relabelled.replace("0, 300, 0.01", range);
    const correct = lines(`$value = ${converted}`, convertedSlider);
    validPatch(before, correct);
    const h = arrange(before, { $value: old });
    const gateway = fixtureGateway(relabelled, correct);
    await edit(h, "Convert units", request, true);
    expect(h.find(id)).toMatchObject({ state: { $value: converted }, patchCount: 3 });
    expect(h.screen.code).toContain(convertedSlider);
    expect(gateway).toHaveBeenCalledTimes(2);
  });
  it("does not present a made-up euro to dollar conversion after a cosmetic edit or regeneration", async () => {
    const original = 'measure = SliderControl("budget", "Supply budget", $budget, 0, 500, 1, "€")';
    const metric = 'metrics = MetricStrip([MetricTile("Budget", @FormatCurrency($budget, "€"))])';
    const before = lines("$budget = 90", 'root = Surface([heading, measure, metrics])', 'heading = SurfaceHeader("Workshop")', original, metric);
    const renamed = 'heading = SurfaceHeader("Evening")';
    const unsafe = lines(renamed, original.replace("€", "$"), metric.replace("€", "$"));
    validPatch(before, unsafe);
    const h = arrange(before, { $budget: 140 });
    fixtureGateway(before.replaceAll("€", "$"));
    await h.actions.relaunch(id);
    expect(h.find(id)).toMatchObject({ code: before, state: { $budget: 140 }, patchCount: 2 });
    fixtureGateway(unsafe, renamed);
    await edit(h, "Rename the heading", "Rename the heading to Evening.", true);
    expect(h.screen.code).toContain(original);
    expect(h.screen.code).toContain(metric);
    expect(h.find(id)?.state.$budget).toBe(140);
  });
  it("repairs a detached derived measurement but allows changing its calculation explicitly", async () => {
    const before = lines('$dry = 2', '$cool = 1', 'root = Surface([heading, gauges, totals])',
      'heading = SurfaceHeader("Workroom")', 'gauges = ControlPanel("Your timings", [dry, cool])',
      'dry = SliderControl("dry", "Drying time", $dry, 0, 48, 1, "", "h")',
      'cool = SliderControl("cool", "Cooling time", $cool, 0, 48, 1, "", "h")',
      'totals = MetricStrip([tile])', 'tile = MetricTile("Total curing time", computed + " h")', 'computed = $dry * 2');
    const renamed = 'heading = SurfaceHeader("Kiln")';
    const unsafe = lines(renamed, "computed = 12");
    validPatch(before, unsafe);
    const h = arrange(before, { $dry: 6, $cool: 4 });
    fixtureGateway(unsafe, renamed);
    await edit(h, "Rename the heading", "Rename the heading to Kiln.", true);
    expect(h.screen.code).toContain("computed = $dry * 2");
    const changed = "computed = $dry + $cool";
    fixtureGateway(changed);
    await edit(h, "Change the calculation", "Change the calculation of Total curing time to include Cooling time.");
    expect(h.screen.code).toContain(changed);
    expect(h.find(id)?.state).toEqual({ $dry: 6, $cool: 4 });
  });
});

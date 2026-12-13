import { mergeStatements } from "@openuidev/lang-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { streamLivePatch } from "./liveClient";
import { extractRootChildren, guardDestructivePatch, validateOpenUiProgram } from "./liveRepair";
import { parseFormaProgram, resolveProgramState } from "./openuiParser";

const currentCode = `root = Surface([header, grid, actions])
header = SurfaceHeader("First half marathon", "10 weeks")
$weeklyKm = 32
$phase = "All"
$t1 = true
$t2 = false
$t3 = false
$t4 = false
$t5 = false
grid = SectionGrid("2", [left, right])
left = ControlPanel("Shape the block", [distance])
distance = SliderControl("weeklyKm", "Peak weekly distance", $weeklyKm, 20, 56, 2, null, " km")
right = ControlPanel("", [metrics, plan])
metrics = MetricStrip([volume, longest])
volume = MetricTile("Peak weekly volume", $weeklyKm + " km")
longest = MetricTile("Peak long run", @Round($weeklyKm * 0.35, 0) + " km")
plan = TimelineBoard("10-week progression", $phase, [t1, t2, t3, t4, t5])
t1 = TimelineItem("easy", "Base", "Easy aerobic runs", "Weeks 1–3", $t1)
t2 = TimelineItem("long", "Base", "Sunday long run", "Weeks 2–4", $t2)
t3 = TimelineItem("tempo", "Build", "Midweek tempo", "Weeks 5–7", $t3)
t4 = TimelineItem("peak", "Peak", "Sunday peak long run", "Week 8", $t4)
t5 = TimelineItem("taper", "Taper", "Race day", "Weeks 9–10", $t5)
actions = ActionStrip([add])
add = ActionButton("Add target pace", "secondary", @PatchSurface("pace", "Add target pace"))`;

const instruction = "Move my long runs to Saturday.";
const changedRows = `t2 = TimelineItem("long", "Base", "Saturday long run", "Weeks 2–4", $t2)
t4 = TimelineItem("peak", "Peak", "Saturday peak long run", "Week 8", $t4)`;
const partialBoard = 'plan = TimelineBoard("Training [base, peak]", $phase, [t2, t4])';
const liveState = { $weeklyKm: 40, $t2: true };

function expectIntact(code: string) {
  const parsed = parseFormaProgram(code);
  expect(parsed.meta.errors).toEqual([]);
  expect(parsed.meta.unresolved).toEqual([]);
  expect(parsed.meta.orphaned).toEqual([]);
  expect(extractRootChildren(code)).toEqual(["header", "grid", "actions"]);
  expect(code).toContain('right = ControlPanel("", [metrics, plan])');
  expect(code).toContain('plan = TimelineBoard("10-week progression", $phase, [t1, t2, t3, t4, t5])');
  expect(code).toContain('distance = SliderControl("weeklyKm", "Peak weekly distance", $weeklyKm,');
  expect(code).toContain('t2 = TimelineItem("long", "Base", "Saturday long run", "Weeks 2–4", $t2)');
  expect(code).toContain('t4 = TimelineItem("peak", "Peak", "Saturday peak long run", "Week 8", $t4)');
  expect(resolveProgramState(code, liveState)).toMatchObject({ $weeklyKm: 40, $t1: true, $t2: true, $t5: false });
  const tree = JSON.stringify(parsed.root);
  expect(tree.match(/"TimelineBoard"/g)).toHaveLength(1);
  expect(tree.match(/"TimelineItem"/g)).toHaveLength(5);
}

describe("Refine on nested OpenUI boards", () => {
  it.each([
    ["partial board alone", partialBoard],
    ["replacement root", `root = Surface([newHeader, plan])\nnewHeader = SurfaceHeader("Training plan", "Updated")\n${partialBoard}`],
    ["extra reference to an existing nested board", "root = Surface([header, grid, actions, plan])"],
    ["replacement panel", `right = ControlPanel("", [plan])\n${partialBoard}`],
    ["hoisted metric and board with an unbound filter", `root = Surface([header, longest, plan])\nplan = TimelineBoard("Training milestones", "All", [t1, t2, t3, t4])`],
    ["second board with the same rows", 'root = Surface([header, grid, actions, changed])\nchanged = TimelineBoard("Updated", $phase, [t2, t4])'],
  ])("keeps all five steps once for %s", (_, patch) => {
    expect(validateOpenUiProgram(currentCode).ok).toBe(true);
    const result = guardDestructivePatch({ currentCode, instruction, patchCode: `${patch}\n${changedRows}` });
    expect(result.shouldRepair).toBe(false);
    expectIntact(result.mergedCode);
    expect(mergeStatements(currentCode, result.patchCode)).toBe(result.mergedCode);
  });

  it("appends only genuine new rows to a partial list", () => {
    const patchCode = `plan = TimelineBoard("Training", $phase, [t2, t6, t6])
$t6 = false
t6 = TimelineItem("rest", "Recovery", "Rest", "Week 11", $t6)`;
    const result = guardDestructivePatch({ currentCode, instruction: "Add a recovery week", patchCode });
    expect(result.mergedCode).toContain("[t1, t2, t3, t4, t5, t6]");
    expect(validateOpenUiProgram(result.mergedCode).ok).toBe(true);
  });

  it("keeps untouched checklist items while adding one to a nested checklist", () => {
    const code = `root = Surface([panel])
panel = ControlPanel("", [tasks])
tasks = ChecklistBoard("Errands", [call, shop])
call = CheckItem("call", "Call", $t1)
shop = CheckItem("shop", "Shop", $t2)
$t1 = true
$t2 = false`;
    const patchCode = 'tasks = ChecklistBoard("Errands", [wash])\nwash = CheckItem("wash", "Wash", $t3)\n$t3 = false';
    const result = guardDestructivePatch({ currentCode: code, instruction: "Add wash", patchCode });
    expect(result.mergedCode).toContain("[call, shop, wash]");
    expect(validateOpenUiProgram(result.mergedCode).ok).toBe(true);
  });

  it("keeps a deliberate removal explicit", () => {
    const result = guardDestructivePatch({ currentCode, instruction: "Only keep the long runs", patchCode: partialBoard });
    expect(result.mergedCode).not.toContain("t1 = TimelineItem(");
    expect(result.mergedCode).toContain("[t2, t4]");
    expect(result.shouldRepair).toBe(false);
  });


  it("uses only the matched list subset despite collateral heading, number and root changes in the reply", () => {
    const patchCode = 'root = Surface([plan])\nheader = SurfaceHeader("Changed by mistake")\n$weeklyKm = 3\n' + partialBoard;
    const result = guardDestructivePatch({ currentCode, instruction: "Only keep the long runs.", patchCode, liveState });
    expect(result.shouldRepair).toBe(false);
    expect(extractRootChildren(result.mergedCode)).toEqual(["header", "grid", "actions"]);
    expect(result.mergedCode).toContain('header = SurfaceHeader("First half marathon", "10 weeks")');
    expect(result.mergedCode).toContain('$weeklyKm = 32');
    expect(result.mergedCode).toContain('plan = TimelineBoard("10-week progression", $phase, [t2, t4])');
    expect(result.mergedCode).not.toContain('t1 = TimelineItem(');
  });

  it("does not pick either list when a keep-only instruction matches two timelines", () => {
    const two = currentCode.replace('right = ControlPanel("", [metrics, plan])', 'right = ControlPanel("", [metrics, plan, next])') +
      '\n$alternate = false\nnext = TimelineBoard("Next season", "All", [nextRun])\nnextRun = TimelineItem("another-run", "Base", "Sunday long run", "Week 15", $alternate)';
    const result = guardDestructivePatch({ currentCode: two, patchCode: partialBoard, instruction: "Only keep the long runs." });
    expect(result.explicitRemoval).toBe(false);
    expect(result.shouldRepair).toBe(true);
  });


  it("retains the names the person can currently see instead of obsolete source labels", () => {
    const state = { ...liveState, "timeline:10-week progression": {
      customItems: [], renamed: { long: "Intervals", tempo: "Sunday long run" },
    } };
    const result = guardDestructivePatch({ currentCode, patchCode: partialBoard, instruction: "Only keep the long runs.", liveState: state });
    expect(result.shouldRepair).toBe(false);
    expect(result.mergedCode).toContain('plan = TimelineBoard("10-week progression", $phase, [t3, t4])');
    expect(result.mergedCode).toContain('t3 = TimelineItem("tempo"');
    expect(result.mergedCode).not.toContain('t2 = TimelineItem(');
  });

  it("does not silently leave a manual row that a keep-only instruction would need to remove", () => {
    const state = { ...liveState, "timeline:10-week progression": {
      customItems: [{ id: "local", title: "Call the coach", phase: "Base", window: "09:00" }], renamed: {},
    } };
    const result = guardDestructivePatch({ currentCode, patchCode: partialBoard, instruction: "Only keep the long runs.", liveState: state });
    expect(result.explicitRemoval).toBe(false);
    expect(result.shouldRepair).toBe(true);
  });

  it("requires an exact removal to be the only change to the surviving program", () => {
    const patchCode = 'plan = TimelineBoard("10-week progression", $phase, [t1, t2, t3, t4])\nheader = SurfaceHeader("Changed by mistake")';
    const result = guardDestructivePatch({ currentCode, patchCode, instruction: "Remove t5.", liveState });
    expect(result.explicitRemoval).toBe(true);
    expect(result.shouldRepair).toBe(true);
  });

  it("preserves rows when the user explicitly forbids removal", () => {
    const result = guardDestructivePatch({ currentCode, instruction: "Move runs, do not remove days", patchCode: `${partialBoard}\n${changedRows}` });
    expectIntact(result.mergedCode);
  });

  it("rejects a second board mixing new rows with an existing checked row", () => {
    const patchCode = `root = Surface([header, grid, actions, extra])
extra = TimelineBoard("Extra", $phase, [t2, t6])
$t6 = false
t6 = TimelineItem("rest", "Recovery", "Rest", "Week 11", $t6)`;
    expect(guardDestructivePatch({ currentCode, patchCode, instruction }).shouldRepair).toBe(true);
  });

  it("rejects partial inline lists when their missing children cannot be restored by name", () => {
    const code = 'root = Surface([tasks])\ntasks = ChecklistBoard("Errands", [CheckItem("call", "Call", $t1), CheckItem("shop", "Shop", $t2)])\n$t1 = true\n$t2 = false';
    const patchCode = 'tasks = ChecklistBoard("Errands", [CheckItem("call", "Call at noon", $t1)])';
    expect(guardDestructivePatch({ currentCode: code, patchCode, instruction: "Edit call time" }).shouldRepair).toBe(true);
  });
});

afterEach(() => { vi.unstubAllGlobals(); });

describe("Refine repair transport", () => {
  function reply(text: string) {
    return new Response(`event: delta\ndata: ${JSON.stringify({ delta: text + "\n" })}\n\nevent: done\ndata: {"ok":true}\n\n`);
  }
  const request = () => streamLivePatch({ patchId: "refine-in-place", instruction, currentCode, liveState, signal: new AbortController().signal });
  const invalid = 't2 = TimelineItem("long", "Base", "Saturday long run", "Weeks 2–4", $newFlag)\n$newFlag = false';

  it("passes the original program and validation problem to proxies that prioritize instruction on retry", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(invalid)).mockResolvedValueOnce(reply(changedRows));
    vi.stubGlobal("fetch", fetch);
    expectIntact((await request()).mergedCode);
    const body = JSON.parse(String(fetch.mock.calls[1]?.[1]?.body)) as { currentCode: string; instruction: string };
    expect(body.currentCode).toBe(currentCode);
    expect(body.instruction).toContain("t2");
    expect(body.instruction).toContain(instruction);
  });

  it("rejects a second unsafe patch rather than committing a detached checkbox binding", async () => {
    vi.stubGlobal("fetch", async () => reply(invalid));
    await expect(request()).rejects.toMatchObject({ info: { type: "parse_error" } });
  });
});

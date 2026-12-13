import { describe, expect, it } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { prepareNumericPickup, readNumericReceipt, type NumericReceipt } from "@/openui/components/interactive/numericReceipt";
import { resolveLocalUpdate, sameEditorState, type LocalPatch } from "./sessionLocalEdit";

const program = [
  '$dose = 12', '$batches = 3', 'root = Surface([panel, metrics])',
  'panel = ControlPanel("Réglages", [dose, batches])',
  'dose = SliderControl("volume-input", "Volume", $dose, 0, 100, 1, null, "mL")',
  'batches = SliderControl("batch-input", "Volume", $batches, 1, 9, 1)',
  'metrics = MetricStrip([total, next])',
  'total = MetricTile("Total", @Round($dose * $batches, 0) + " mL")',
  'next = MetricTile("Avec réserve", @Round($dose * $batches + 5, 0) + " mL")',
].join("\n");
const active = Object.freeze({ $dose: 20, $batches: 3, $note: "palette froide" });
const workspace: SavedWorkspace = Object.freeze({
  id: "ws-custom-sample", code: program, title: "Nuancier", scenarioId: "live", patchCount: 0, updatedAt: 20, state: active,
});
type Target = NonNullable<LocalPatch["editorTarget"]> & { numeric: NumericReceipt };
function target(code = program, state: Record<string, unknown> = active): Target {
  const numeric = readNumericReceipt(code, state, "dose");
  if (!numeric) throw new Error("The fixture must contain one controllable numeric field.");
  return { id: workspace.id, code, numeric };
}

describe("the first echo after a one-field edit", () => {
  it("does not add a second undo when untouched program defaults materialize", () => {
    const sparse={ $dose:25 };
    expect(sameEditorState({ $dose:25, $batches:3 },sparse,program)).toBe(true);
    expect(sparse).toEqual({ $dose:25 });
  });
  it("cannot swallow another control, remove a value, or coerce the initial value", () => {
    const sparse={ $dose:25 };
    for (const change of [{ $dose:26, $batches:3 },{ $dose:25, $batches:4 },{ $dose:25, $batches:"3" },
       { $dose:25, $unknown:3 },{ $batches:3 },{ $dose:25, $batches:3, $unknown:false }]) {
      expect(sameEditorState(change,sparse,program)).toBe(false);
    }
    expect(sameEditorState({ $dose:25, $batches:3 }, { $dose:25, $batches:4 },program)).toBe(false);
    expect(sameEditorState({ $dose:25, $batches:3 }, sparse,program.replace("$batches = 3","$batches = 4"))).toBe(false);
    expect(sameEditorState({ $dose:25, $batches:3 }, sparse,"root = Surface([")).toBe(false);
  });
});

describe("confirm a precise numeric edit in the active workspace", () => {
  it("commits an exact converted value, without changing code or any other field", () => {
    const editorTarget = target();
    const preview = prepareNumericPickup(program, active, editorTarget.numeric, "0,025 L", "fr");
    expect(preview).toMatchObject({ ok: true, value: 25, stateChanges: { $dose: 25 } });
    if (!preview.ok) throw new Error("The fixture must support conversion.");
    const live = { ...active, $batches: 4, $note: "palette chaude" };
    expect(resolveLocalUpdate({ editorTarget, stateChanges: preview.stateChanges }, workspace, program, live, false))
      .toEqual({ nextState: { $dose: 25, $batches: 4, $note: "palette chaude" }, nextCode: program });
    expect(active).toEqual({ $dose: 20, $batches: 3, $note: "palette froide" });
  });

  it("uses the literal initial value when no override exists, and can set the lower bound to zero", () => {
    const state = { $batches: 3 };
    const editorTarget = target(program, state);
    expect(resolveLocalUpdate({ editorTarget, stateChanges: { $dose: 0 } }, workspace, program, state, false))
      .toEqual({ nextState: { $dose: 0, $batches: 3 }, nextCode: program });
  });

  it("reuses an exact decimal step without rounding or calculating other fields", () => {
    const code = program.replace("$dose = 12", "$dose = 0.03")
      .replace("$dose, 0, 100, 1", "$dose, 0.01, 100, 0.02");
    const state = { $dose: 0.03, $batches: 4 };
    const editorTarget = target(code, state);
    expect(resolveLocalUpdate({ editorTarget, stateChanges: { $dose: 0.07 } }, { ...workspace, code }, code, state, false))
      .toEqual({ nextState: { $dose: 0.07, $batches: 4 }, nextCode: code });
  });

  it.each([
    ["with no fields", {}], ["of another field", { $batches: 4 }], ["with a neighbor", { $dose: 25, $note: "autre" }],
    ["with a hidden key", { $dose: 25, __openui_value: 7 }], ["with a symbol key", { $dose: 25, [Symbol()]: 7 }],
    ["of a numeric string", { $dose: "25" }], ["of a tagged string", { $dose: "25 mL" }],
    ["past max", { $dose: 101 }], ["before min", { $dose: -1 }], ["off step", { $dose: 25.5 }],
    ["nonfinite", { $dose: Infinity }], ["unchanged", { $dose: 20 }],
  ] as const)("rejects a change %s", (_label, stateChanges) => {
    expect(resolveLocalUpdate({ editorTarget: target(), stateChanges }, workspace, program, active, false)).toBeUndefined();
  });

  it("rejects a value on the true step when the rendered value would be different", () => {
    const code = program.replace("$dose = 12", "$dose = 0.2")
      .replace('$dose, 0, 100, 1, null, "mL"', '$dose, 0, 1, 0.001, null, "L"');
    const state = { $dose: 0.2 };
    const editorTarget = target(code, state);
    expect(resolveLocalUpdate({ editorTarget, stateChanges: { $dose: 0.025 } }, { ...workspace, code }, code, state, false))
      .toBeUndefined();
  });

  it("cannot take the table or card edit path using a numeric witness", () => {
    const editorTarget = target();
    const watch = { field: "$note", before: active.$note, initial: "" };
    const body = program.replace("+ 5", "+ 6");
    for (const change of [
      { editorTarget, code: body, stateChanges: {} },
      { editorTarget, code: body, stateChanges: { $dose: 25 } },
      { editorTarget: { ...editorTarget, watch }, stateChanges: { $note: "Autre palette" } },
      { editorTarget: { ...editorTarget, watch }, stateChanges: { $dose: 25 } },
      { editorTarget, title: "Remplacé", stateChanges: { $dose: 25 } },
      { editorTarget, prevContextRevision: 4, stateChanges: { $dose: 25 } },
    ]) expect(resolveLocalUpdate(change, workspace, program, active, false)).toBeUndefined();
  });

  it("refuses a foreign, stale or streaming edit even when the requested number would fit", () => {
    const editorTarget = target();
    const initial = { editorTarget, stateChanges: { $dose: 25 } };
    expect(resolveLocalUpdate(initial, { ...workspace, id: "ws-other" }, program, active, false)).toBeUndefined();
    expect(resolveLocalUpdate(initial, workspace, program, active, true)).toBeUndefined();
    expect(resolveLocalUpdate(initial, workspace, program, { ...active, $dose: 21 }, false)).toBeUndefined();
    expect(resolveLocalUpdate(initial, { ...workspace, code: program + "\n" }, program, active, false)).toBeUndefined();
    const code = program.replace("+ 5", "+ 6");
    expect(resolveLocalUpdate({ ...initial, editorTarget: { ...editorTarget, code } }, { ...workspace, code }, code, active, false))
      .toBeUndefined();
  });

  it("refuses an unverified writable field even when its code and number match", () => {
    const editorTarget = target();
    const numeric = { ...editorTarget.numeric, field: "$batches", before: 3, initial: 3 };
    expect(resolveLocalUpdate({ editorTarget: { ...editorTarget, numeric }, stateChanges: { $batches: 4 } },
      workspace, program, active, false)).toBeUndefined();
    const code = program.replace('"batch-input", "Volume", $batches', '"batch-input", "Volume", $dose');
    expect(readNumericReceipt(code, active, "dose")).toBeNull();
    expect(resolveLocalUpdate({ editorTarget: { ...editorTarget, code }, stateChanges: { $dose: 25 } },
      { ...workspace, code }, code, active, false)).toBeUndefined();
  });
});

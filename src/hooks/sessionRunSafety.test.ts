import { describe, expect, it } from "vitest";
import { editedBinding, preservesBindings, renderableProgram } from "./sessionRunSafety";

describe("saved work safety", () => {
  it("rejects a partial program even when it contains a root declaration", () => {
    expect(renderableProgram("root = Surface([notArrived])")).toBe(false);
  });
  it("rejects replacing typed values with an incompatible tool", () => {
    const code = 'root = Surface([control])\n$value = 5\ncontrol = SliderControl("value", "Value", $value, 1, 10, 1, null, null)';
    expect(preservesBindings(code, { $value: 7 })).toBe(true);
    expect(preservesBindings(code, { $value: "custom" })).toBe(false);
    expect(preservesBindings(code, { $missing: 7 })).toBe(false);
  });
  it("merges changes to different fields but refuses simultaneous changes to the same field", () => {
    const before = { $a: "before", $b: 1 };
    const after = { ...before, $b: 2 };
    expect(editedBinding(before, after, { $a: "new" })).toBe(false);
    expect(editedBinding(before, after, { $b: 3 })).toBe(true);
    expect(editedBinding(before, after, { $b: 2 })).toBe(false);
  });
});

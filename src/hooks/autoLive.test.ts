import { describe, expect, it } from "vitest";
import { resolveBootMode, shouldBootHome, tabWorkspace } from "./autoLive";

describe("The opening screen belongs to the user", () => {
  it("defaults to AI and changes to offline only by choice", () => {
    expect(resolveBootMode(true, null)).toBe("live");
    expect(resolveBootMode(false, null)).toBe("live");
    expect(resolveBootMode(true, "instant")).toBe("instant");
    expect(resolveBootMode(false, "live")).toBe("live");
    expect(resolveBootMode(false, "instant")).toBe("instant");
    expect(resolveBootMode(true, "live")).toBe("live");
  });
  it("shows all saved items first when visiting in a new tab", () => {
    expect(shouldBootHome({ restoring: false, hasShareHash: false })).toBe(true);
    expect(shouldBootHome({ restoring: true, hasShareHash: false })).toBe(false);
    expect(shouldBootHome({ restoring: false, hasShareHash: true })).toBe(false);
  });
  it("refreshes the exact item selected in this tab, never an unrelated background stream", () => {
    const list = [{ id: "latest", code: "x" }, { id: "open", code: "y" }];
    expect(tabWorkspace(list, "open", true)).toEqual(list[1]);
    expect(tabWorkspace(list, "missing", true)).toBeUndefined();
    expect(tabWorkspace(list, "open", false)).toBeUndefined();
    expect(tabWorkspace(list, "", true)).toBeUndefined();
  });
});

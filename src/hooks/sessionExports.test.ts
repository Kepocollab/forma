import { describe, expect, it, vi } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { exportWorkspaceBundle } from "./sessionExports";

const workspace: SavedWorkspace = {
  id: "ws-test",
  title: "Test",
  scenarioId: "custom",
  code: "root = Surface([])",
  state: {},
  status: "exploring",
  patchCount: 0,
  updatedAt: 0,
};

describe("exportWorkspaceBundle derived-values notice", () => {
  it("surfaces the guard notice when an export is allowed with derived values", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => undefined } });
    const seen: string[] = [];
    await exportWorkspaceBundle(workspace, "copy", () => ({ allowed: true, notice: "Derived values notice" }), (m) => seen.push(m));
    expect(seen).toContain("Derived values notice");
    expect(seen[seen.length - 1]).toBe("Derived values notice");
    vi.unstubAllGlobals();
  });

  it("still blocks and shows the reason when the guard refuses", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => undefined } });
    const seen: string[] = [];
    await exportWorkspaceBundle(workspace, "copy", () => ({ allowed: false, notice: "Blocked reason" }), (m) => seen.push(m));
    expect(seen).toEqual(["Blocked reason"]);
    vi.unstubAllGlobals();
  });
});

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
  it.each([
    ["", "A complete link would be too large. Your workspace is unchanged."],
    ['\nhead = SurfaceHeader("Atelier", "fr")', "Lien trop volumineux pour inclure toutes tes modifications. Ton espace est intact."],
  ])("does not copy an incomplete link or report success (%s)", async (extra, notice) => {
    const writeText = vi.fn();
    const guard = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try {
      const seen: string[] = [];
      const state = { "timeline:custom": [{ title: "x".repeat(17_000) }] };
      await exportWorkspaceBundle({ ...workspace, code: workspace.code + extra, state }, "copy-share-link", guard, message => seen.push(message));
      expect(seen).toEqual([notice]);
      expect(writeText).not.toHaveBeenCalled();
      expect(guard).not.toHaveBeenCalled();
      expect(state["timeline:custom"][0]?.title).toHaveLength(17_000);
    } finally { vi.unstubAllGlobals(); }
  });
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

import { describe, expect, it, vi } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { createWorkspaceItemsSelector } from "./workspaceItems";

function savedWorkspace(id: string, overrides: Partial<SavedWorkspace> = {}): SavedWorkspace {
  return {
    id,
    scenarioId: "rent-vs-buy",
    title: `Plan ${id}`,
    code: "root = Surface([])",
    state: { $rent: 2400 },
    patchCount: 0,
    updatedAt: 1,
    ...overrides,
  };
}

function twelveWorkspaces(): SavedWorkspace[] {
  return Array.from({ length: 12 }, (_unused, index) => savedWorkspace(`ws-${index + 1}`));
}

function pillDeriver() {
  return vi.fn((workspace: SavedWorkspace): string => {
    const rent = workspace.state.$rent;
    return typeof rent === "number" ? `Rent $${rent}` : workspace.code;
  });
}

describe("createWorkspaceItemsSelector", () => {
  it("derives every pill once on warm-up, then reuses unchanged objects", () => {
    const derivePill = pillDeriver();
    const selectItems = createWorkspaceItemsSelector(derivePill);
    const workspaces = twelveWorkspaces();

    const warmed = selectItems(workspaces);
    expect(derivePill).toHaveBeenCalledTimes(12);
    expect(warmed).toHaveLength(12);
    expect(warmed[0]?.verdict).toBe("Rent $2400");

    const settledEdit = workspaces.map((workspace, index) =>
      index === 3 ? { ...workspace, state: { $rent: 3100 } } : workspace,
    );
    const afterEdit = selectItems(settledEdit);
    expect(derivePill).toHaveBeenCalledTimes(13);
    expect(afterEdit[3]?.verdict).toBe("Rent $3100");
    expect(afterEdit[0]).toBe(warmed[0]);
    expect(afterEdit[3]).not.toBe(warmed[3]);
    expect(afterEdit.map((item) => item.id)).toEqual(settledEdit.map((workspace) => workspace.id));
  });

  it("adds zero derivations when the same objects are merely reordered", () => {
    const derivePill = pillDeriver();
    const selectItems = createWorkspaceItemsSelector(derivePill);
    const workspaces = twelveWorkspaces();
    selectItems(workspaces);

    const reordered = [...workspaces].reverse();
    const items = selectItems(reordered);
    expect(derivePill).toHaveBeenCalledTimes(12);
    expect(items.map((item) => item.id)).toEqual(reordered.map((workspace) => workspace.id));
  });

  it("recomputes the same id when code changes, without touching siblings", () => {
    const derivePill = pillDeriver();
    const selectItems = createWorkspaceItemsSelector(derivePill);
    const workspaces = twelveWorkspaces();
    const warmed = selectItems(workspaces);

    const patched = workspaces.map((workspace, index) =>
      index === 0 ? { ...workspace, code: "patched code", state: {} } : workspace,
    );
    const items = selectItems(patched);
    expect(derivePill).toHaveBeenCalledTimes(13);
    expect(items[0]?.verdict).toBe("patched code");
    expect(items[1]).toBe(warmed[1]);
  });

  it("never serves a stale pill after undo, removal and recreation", () => {
    const derivePill = pillDeriver();
    const selectItems = createWorkspaceItemsSelector(derivePill);
    const original = savedWorkspace("ws-1", { state: { $rent: 2400 } });
    const edited: SavedWorkspace = { ...original, state: { $rent: 3100 } };

    expect(selectItems([original])[0]?.verdict).toBe("Rent $2400");
    expect(selectItems([edited])[0]?.verdict).toBe("Rent $3100");
    expect(selectItems([original])[0]?.verdict).toBe("Rent $2400");

    const undoneAsNewObject: SavedWorkspace = { ...edited, state: { $rent: 2400 } };
    expect(selectItems([undoneAsNewObject])[0]?.verdict).toBe("Rent $2400");

    expect(selectItems([])).toEqual([]);
    const recreated = savedWorkspace("ws-1", { state: { $rent: 2400 } });
    expect(selectItems([recreated])[0]?.verdict).toBe("Rent $2400");
  });

  it("mirrors metadata and defaults from the workspace itself", () => {
    const derivePill = pillDeriver();
    const selectItems = createWorkspaceItemsSelector(derivePill);
    const locked = savedWorkspace("ws-locked", {
      title: "Locked plan",
      patchCount: 2,
      updatedAt: 42,
      status: "locked",
      state: { $rent: 1800 },
    });
    const exploring = savedWorkspace("ws-open", { state: {} });

    const [lockedItem, exploringItem] = selectItems([locked, exploring]);
    expect(lockedItem).toMatchObject({
      id: "ws-locked",
      scenarioId: "rent-vs-buy",
      title: "Locked plan",
      patchCount: 2,
      verdict: "Rent $1800",
      status: "locked",
      hasCustomState: true,
      updatedAt: 42,
    });
    expect(exploringItem?.status).toBe("exploring");
    expect(exploringItem?.hasCustomState).toBe(false);
  });

  it("scopes reuse to one selector instance, never a global cache", () => {
    const derivePill = pillDeriver();
    const workspaces = twelveWorkspaces();
    createWorkspaceItemsSelector(derivePill)(workspaces);
    expect(derivePill).toHaveBeenCalledTimes(12);

    const remounted = createWorkspaceItemsSelector(derivePill);
    remounted(workspaces);
    expect(derivePill).toHaveBeenCalledTimes(24);
  });
});

import { describe, expect, it, vi } from "vitest";
import { loadWorkspaceContext } from "@/context/sources";
import type { WorkspaceContextRecord } from "@/context/types";
import { attachmentDestination, createPendingAttachments, readAttachmentBase, serialAttachmentReads } from "./attachmentOwner";
import { emptyContextRecord } from "./contextWorkspaceHelpers";

function deferred<T>() {
  let settle: (value: T) => void = () => undefined;
  const promise = new Promise<T>(resolve => { settle = resolve; });
  return { promise, settle };
}

describe("late local attachments keep their original destination", () => {
  it("holds only the owning composer through overlapping reads", () => {
    const reads = createPendingAttachments();
    const a = reads.begin("a"), anotherA = reads.begin("a");
    const home = reads.begin("draft");
    expect(reads.reading("b")).toBe(false);
    a(); a();
    expect(reads.reading("a")).toBe(true);
    anotherA();
    expect(reads.reading("a")).toBe(false);
    expect(reads.reading("draft")).toBe(true);
    home();
    expect(reads.reading("draft")).toBe(false);
  });

  it("uses Home only when the picker was opened at Home, not on a still-empty space", () => {
    expect(attachmentDestination(true, "a")).toBe("draft");
    expect(attachmentDestination(false, "a")).toBe("a");
    expect(attachmentDestination(false, "")).toBeNull();
  });

  it("reads files one at a time for the original space even if one fails and the user leaves", async () => {
    const first = deferred<string>();
    const error = vi.fn(), accept = vi.fn();
    const read = vi.fn((name: string, owner: string) => {
      expect(owner).toBe("a");
      return name === "pending" ? first.promise : name === "broken" ? Promise.reject(new Error("Cannot read")) : Promise.resolve("finished");
    });
    let screen = "a";
    const task = serialAttachmentReads(["pending", "broken", "last"], screen, read, accept, error);
    expect(read).toHaveBeenCalledTimes(1);
    screen = "b";
    first.settle("first result");
    await task;
    expect(accept.mock.calls).toEqual([["first result", "a"], ["finished", "a"]]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(screen).toBe("b");
  });

  it("uses the freshest in-memory record if another local attachment arrives during lookup", async () => {
    const stored = deferred<WorkspaceContextRecord | null>();
    let cached: WorkspaceContextRecord | undefined;
    const pending = readAttachmentBase("a", {
      mayAttach: () => true,
      current: () => cached,
      load: () => stored.promise,
    });
    cached = { ...emptyContextRecord("a"), revision: 3 };
    stored.settle({ ...emptyContextRecord("a"), revision: 2 });
    expect(await pending).toBe(cached);
  });

  it("uses the existing device sources, never an empty replacement while they are being loaded", async () => {
    const stored = emptyContextRecord("a");
    const verify = vi.fn();
    await expect(readAttachmentBase("a", {
      mayAttach: () => true,
      current: () => undefined,
      load: async id => { verify(id); return stored; },
    })).resolves.toBe(stored);
    expect(verify.mock.calls).toEqual([["a"]]);
  });

  it("does not commit when the space is deleted or locked during lookup", async () => {
    const stored = deferred<WorkspaceContextRecord>();
    let allowed = true;
    const pending = readAttachmentBase("a", {
      mayAttach: () => allowed,
      current: () => undefined,
      load: () => stored.promise,
    });
    allowed = false;
    stored.settle(emptyContextRecord("a"));
    await expect(pending).resolves.toBeNull();
  });

  it("discovers an empty record only after a successful read; read errors do not look like missing files", async () => {
    const ports = { mayAttach: () => true, current: () => undefined };
    await expect(readAttachmentBase("a", { ...ports, load: async () => null })).resolves.toMatchObject({
      workspaceId: "a", sources: [],
    });
    await expect(readAttachmentBase("a", { ...ports, load: async () => { throw new Error("Cannot read IndexedDB"); } })).rejects.toThrow("Cannot read IndexedDB");
  });

  it("exposes a failed device read rather than treating it as a new empty workspace", async () => {
    const open = vi.fn(() => {
      const request: { onerror?: () => void } = {};
      queueMicrotask(() => request.onerror?.());
      return request;
    });
    vi.stubGlobal("indexedDB", { open });
    try {
      await expect(loadWorkspaceContext("a", { requireReadable: true })).rejects.toThrow();
      await expect(loadWorkspaceContext("a")).resolves.toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });
});

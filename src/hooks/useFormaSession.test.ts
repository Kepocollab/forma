import { afterEach, describe, expect, it, vi } from "vitest";
import { readLocalWorkspaceMirror } from "@/engine/workspaceStore";
import { localStatus } from "@/engine/storageStatus";
import { useFormaSession, type ToastNotice } from "./useFormaSession";

const { updates } = vi.hoisted(() => ({ updates: [] as unknown[] }));
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useEffect: () => undefined,
  useRef: <T,>(current: T) => ({ current }),
  useState: <T,>(initial: T | (() => T)) => [
    typeof initial === "function" ? (initial as () => T)() : initial,
    (value: unknown) => updates.push(value),
  ],
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => number) => getSnapshot(),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  updates.length = 0;
});

function setup(id: string) {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
  const write = vi.spyOn(storage, "setItem");
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("navigator", { language: "en" });
  vi.stubGlobal("window", { location: { hash: "" }, setTimeout, clearTimeout });
  const session = useFormaSession();
  session.openLocalSurface({ id, title: "Project", scenarioId: "custom", localOnly: true,
    code: '$days = 2\nroot = Surface([])', state: { $days: 2 } });
  return { session, write };
}

function notices(): string[] {
  return updates.filter((item): item is ToastNotice => Boolean(item && typeof item === "object" && "message" in item))
    .map(item => item.message);
}

describe("confirmed local workspace changes", () => {
  it("only publishes a patch after it is durably mirrored and allows retry", () => {
    const id = "quota-patch";
    const { session, write } = setup(id);
    write.mockImplementationOnce(() => { throw new DOMException("Full", "QuotaExceededError"); });
    const request = { title: "Revised project", stateChanges: { $days: 4 }, label: "Applied" };

    expect(session.commitLocalPatch(request)).toBe(false);
    expect(session.liveState).toEqual({ $days: 2 });
    expect(session.currentWorkspace(id)?.patchCount).toBe(0);
    expect(session.currentWorkspace(id)?.title).toBe("Project");
    expect(readLocalWorkspaceMirror()[0]?.state).toEqual({ $days: 2 });
    expect(localStatus(id)).toBe("failed");
    expect(notices()).not.toContain("Applied");

    expect(session.commitLocalPatch(request)).toBe(true);
    expect(session.liveState).toEqual({ $days: 4 });
    expect(session.currentWorkspace(id)?.patchCount).toBe(1);
    expect(readLocalWorkspaceMirror()[0]?.title).toBe("Revised project");
    expect(readLocalWorkspaceMirror()[0]?.state).toEqual({ $days: 4 });
    expect(notices()).toContain("Applied");
  });

  it("does not claim the workspace is locked if its mirror refuses the write", () => {
    const id = "quota-lock";
    const { session, write } = setup(id);
    write.mockImplementationOnce(() => { throw new DOMException("Full", "QuotaExceededError"); });
    session.toggleWorkspaceStatus(id);
    expect(session.currentWorkspace(id)?.status).toBe("exploring");
    expect(readLocalWorkspaceMirror()[0]?.status).toBe("exploring");
    expect(notices()).not.toContain("Decision locked");
  });
});

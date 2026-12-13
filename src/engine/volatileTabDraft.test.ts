import { describe, expect, it, vi } from "vitest";
import { clearTabDrafts, completeHomeRequest, isVolatileTabDraft, setTabDraft, setVolatileTabDraft, tabDrafts } from "./tabDraft";

function localCheck(body: (disk: Map<string, string>) => void) {
  const disk = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => disk.get(key) ?? null,
    setItem: (key: string, value: string) => disk.set(key, value),
    removeItem: (key: string) => disk.delete(key),
  });
  try { body(disk); } finally { vi.unstubAllGlobals(); }
}

describe("Pasted prompt text stays in memory without hiding unsaved form entries", () => {
  it("overrides the disk copy and excludes the private field when a different field is saved", () => {
    localCheck(disk => {
      const owner = "isolated-test";
      setTabDraft(owner, "prompt", "Manually typed prompt");
      setVolatileTabDraft(owner, "prompt", "PRIVATE-CLIPBOARD-CANARY");
      expect(tabDrafts(owner).prompt).toBe("PRIVATE-CLIPBOARD-CANARY");
      expect(isVolatileTabDraft(owner, "prompt")).toBe(true);
      setTabDraft(owner, "project", { name: "Synthetic draft" });
      expect([...disk.values()]).toEqual(['{"project":{"name":"Synthetic draft"}}']);
      expect(isVolatileTabDraft(owner, "prompt")).toBe(true);
      clearTabDrafts(owner);
      expect(tabDrafts(owner)).toEqual({});
      expect(isVolatileTabDraft(owner, "prompt")).toBe(false);
      expect(disk.size).toBe(0);
    });
  });
  it("lets a matching Home completion clear RAM but not a different prompt", () => {
    localCheck(disk => {
      setVolatileTabDraft("home", "prompt", "Volatile clipboard");
      completeHomeRequest("Other request");
      expect(tabDrafts("home").prompt).toBe("Volatile clipboard");
      completeHomeRequest("Volatile clipboard");
      expect(tabDrafts("home").prompt).toBeUndefined();
      expect(isVolatileTabDraft("home", "prompt")).toBe(false);
      expect(disk.size).toBe(0);
    });
  });
});

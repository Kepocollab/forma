import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  STORAGE_KEY,
  capWorkspaces,
  isPrivateWorkspace,
  readCheckedMirror,
  readLocalWorkspaceMirror,
  sanitizeDecisionNote,
  sanitizeStateSnapshot,
  writeMirror,
  type SavedWorkspace,
} from "./workspaceStore";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length(): number { return data.size; },
    clear: () => { data.clear(); },
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

function saved(overrides: Partial<SavedWorkspace> & { id: string }): SavedWorkspace {
  return {
    scenarioId: "notebook",
    title: "Scratchpad",
    code: 'root = Surface([nb])\nnb = NotebookBoard("Notes", "lined", [], $n, "en")',
    state: {},
    patchCount: 0,
    updatedAt: 1,
    ...overrides,
  };
}

let storage: Storage;

beforeEach(() => {
  storage = memoryStorage();
  vi.stubGlobal("localStorage", storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sanitizeStateSnapshot", () => {
  it("keeps reactive $state, drops internal keys and non-finite numbers", () => {
    expect(sanitizeStateSnapshot({
      monthly: 1200,
      label: "Notes",
      ok: true,
      bad: Number.NaN,
      inf: Number.POSITIVE_INFINITY,
      __openui_internal: "drop",
      nested: { keep: 1, __openui_meta: "drop" },
    })).toEqual({
      monthly: 1200,
      label: "Notes",
      ok: true,
      nested: { keep: 1 },
    });
  });
});

describe("sanitizeDecisionNote & privacy helpers", () => {
  it("collapses whitespace, caps length, and flags localOnly workspaces", () => {
    expect(sanitizeDecisionNote("  hello\n   world  ")).toBe("hello world");
    expect(sanitizeDecisionNote("a".repeat(300))).toHaveLength(240);
    expect(isPrivateWorkspace({ localOnly: true })).toBe(true);
    expect(isPrivateWorkspace({})).toBe(false);
  });
});

describe("local workspace mirror", () => {
  it("writes, reads back, and refuses to treat corrupt JSON as empty", () => {
    const entry = saved({ id: "ws-1", updatedAt: 10, status: "locked" });
    expect(writeMirror([entry], entry.id)).toBe(true);
    expect(readLocalWorkspaceMirror()).toEqual([entry]);
    storage.setItem(STORAGE_KEY, "{broken");
    expect(readCheckedMirror()).toBeNull();
    expect(readLocalWorkspaceMirror()).toEqual([]);
  });

  it("preserves private, locked, and in-flight workspaces when capping", () => {
    const base = Array.from({ length: 30 }, (_, idx) => saved({ id: `ws-${idx}`, updatedAt: idx }));
    const special = [
      saved({ id: "ws-private", localOnly: true, updatedAt: 0 }),
      saved({ id: "ws-locked", status: "locked", updatedAt: 0 }),
      saved({ id: "ws-run", updatedAt: 0, run: { prompt: "hi", kind: "create", startedAt: 1 } }),
    ];
    const ids = new Set(capWorkspaces([...base, ...special]).map((item) => item.id));
    expect(ids.has("ws-private")).toBe(true);
    expect(ids.has("ws-locked")).toBe(true);
    expect(ids.has("ws-run")).toBe(true);
  });
});

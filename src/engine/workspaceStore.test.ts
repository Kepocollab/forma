import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { upsertWorkspaceList } from "@/hooks/sessionHelpers";
import {
  deleteWorkspace,
  loadWorkspaces,
  sanitizeStateSnapshot,
  saveWorkspace,
  workspaceIdForScenario,
  type SavedWorkspace,
} from "./workspaceStore";
import { markBackendProbe, resetBackendProbe } from "./transport";

const STORAGE_KEY = "forma-workspaces-v1";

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

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function saved(overrides: Partial<SavedWorkspace> & { id: string }): SavedWorkspace {
  return { scenarioId: "savings", title: "Savings simulator", code: "root = Surface([])",
    state: {}, patchCount: 0, updatedAt: 1, ...overrides };
}

function createFetchMock() {
  return vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(jsonResponse({ ok: true, workspaces: [] })),
  );
}

let fetchMock: ReturnType<typeof createFetchMock>;
let storage: Storage;

function mirrored(): SavedWorkspace[] {
  return JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]") as SavedWorkspace[];
}

beforeEach(() => {
  resetBackendProbe();
  fetchMock = createFetchMock();
  storage = memoryStorage();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("localStorage", storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sanitizeStateSnapshot", () => {
  it("keeps reactive $state, drops internal keys and non-finite numbers", () => {
    const clean = sanitizeStateSnapshot({
      $rate: 0.18,
      $risk: "medium",
      $c1: 3,
      __openui_selected: "root",
      bad: Number.NaN,
      infinite: Infinity,
      nested: { $x: 1, __openui_meta: true, list: [1, Number.NaN, "a"] },
    });
    expect(clean).toEqual({ $rate: 0.18, $risk: "medium", $c1: 3, nested: { $x: 1, list: [1, "a"] } });
  });
});

describe("workspaceIdForScenario", () => {
  it("slugs catalog ids and strips stray characters", () => {
    expect(workspaceIdForScenario("savings")).toBe("ws-savings");
    expect(workspaceIdForScenario("laptop/check list")).toBe("ws-laptop-check-list");
  });
});

describe("loadWorkspaces", () => {
  it("loads Rust workspaces and mirrors them locally", async () => {
    const rust = [
      saved({ id: "ws-savings", updatedAt: 20 }),
      saved({ id: "ws-laptop", scenarioId: "laptop", updatedAt: 10 }),
    ];
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(jsonResponse({ ok: true, workspaces: rust })),
    );
    const result = await loadWorkspaces();
    expect(result.source).toBe("rust-sse");
    expect(result.workspaces.map((item) => item.id)).toEqual(["ws-savings", "ws-laptop"]);
    expect(mirrored().map((item) => item.id)).toEqual(["ws-savings", "ws-laptop"]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/workspaces");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it("keeps offline-only and newer local workspaces when Rust answers (F09)", async () => {
    storage.setItem(STORAGE_KEY, JSON.stringify([
      saved({ id: "ws-offline", updatedAt: 30 }),
      saved({ id: "ws-shared", title: "local newer", updatedAt: 25 }),
      saved({ id: "ws-stale", title: "local older", updatedAt: 3 }),
    ]));
    const rust = [saved({ id: "ws-shared", title: "server older", updatedAt: 12 }), saved({ id: "ws-stale", title: "server newer", updatedAt: 9 })];
    fetchMock.mockImplementationOnce(() => Promise.resolve(jsonResponse({ ok: true, workspaces: rust })));
    const result = await loadWorkspaces();
    expect(result.workspaces.map((item) => `${item.id}:${item.title}`)).toEqual([
      "ws-offline:Savings simulator", "ws-shared:local newer", "ws-stale:server newer",
    ]);
    expect(mirrored().map((item) => item.id)).toEqual(["ws-offline", "ws-shared", "ws-stale"]);
  });

  it("falls back to the local mirror when Rust rejects", async () => {
    storage.setItem(STORAGE_KEY, JSON.stringify([saved({ id: "ws-local", updatedAt: 7 })]));
    fetchMock.mockImplementationOnce(() => Promise.reject(new Error("offline")));
    const result = await loadWorkspaces();
    expect(result.source).toBe("local-fallback");
    expect(result.workspaces.map((item) => item.id)).toEqual(["ws-local"]);
  });

  it("falls back on invalid payloads and non-OK responses", async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve(jsonResponse({ ok: false })));
    expect((await loadWorkspaces()).source).toBe("local-fallback");
    fetchMock.mockImplementationOnce(() => Promise.resolve(jsonResponse({ error: "boom" }, 503)));
    expect((await loadWorkspaces()).source).toBe("local-fallback");
  });
});

describe("saveWorkspace and deleteWorkspace", () => {
  it("mirrors, posts JSON and deletes by id", async () => {
    const workspace = saved({ id: "ws-savings", state: { $rate: 0.2 }, patchCount: 2, updatedAt: 11 });
    await saveWorkspace(workspace, { keepalive: true });
    expect(mirrored()).toHaveLength(1);
    const post = fetchMock.mock.calls.at(-1);
    expect(post?.[0]).toBe("/api/workspaces");
    expect(post?.[1]?.method).toBe("POST");
    expect(post?.[1]?.keepalive).toBe(true);
    const body = JSON.parse(String(post?.[1]?.body)) as SavedWorkspace;
    expect(body.state).toEqual({ $rate: 0.2 });
    expect(body.patchCount).toBe(2);

    await deleteWorkspace("ws-savings");
    expect(mirrored()).toHaveLength(0);
    const removed = fetchMock.mock.calls.at(-1);
    expect(removed?.[0]).toBe("/api/workspaces/ws-savings");
    expect(removed?.[1]?.method).toBe("DELETE");
  });

  it("stays local-only while the backend probe is known unavailable", async () => {
    markBackendProbe(false);
    await saveWorkspace(saved({ id: "ws-static", state: { $rate: 0.3 }, updatedAt: 12 }));
    expect(mirrored().map((item) => item.id)).toEqual(["ws-static"]);
    expect(fetchMock).not.toHaveBeenCalled();
    await deleteWorkspace("ws-static");
    expect(mirrored()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    resetBackendProbe();
    await saveWorkspace(saved({ id: "ws-static", updatedAt: 13 }));
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/workspaces");
  });

  it("never throws when the network is offline", async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));
    await expect(saveWorkspace(saved({ id: "ws-offline" }))).resolves.toBeUndefined();
    await expect(deleteWorkspace("ws-offline")).resolves.toBeUndefined();
  });
});

describe("workspace status persistence", () => {
  it("parses locked status from Rust and defaults unknown status to exploring", async () => {
    const lockedRaw = { ...saved({ id: "ws-locked", updatedAt: 30 }), status: "locked" };
    const bogusRaw = { ...saved({ id: "ws-bogus", updatedAt: 20 }), status: "archived" };
    const missingRaw = saved({ id: "ws-plain", updatedAt: 10 });
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(jsonResponse({ ok: true, workspaces: [missingRaw, bogusRaw, lockedRaw] })),
    );
    const result = await loadWorkspaces();
    expect(result.workspaces.map((item) => [item.id, item.status])).toEqual([
      ["ws-locked", "locked"],
      ["ws-bogus", "exploring"],
      ["ws-plain", "exploring"],
    ]);
    expect(mirrored().find((item) => item.id === "ws-locked")?.status).toBe("locked");
  });

  it("persists locked status through save, mirror and local-fallback load", async () => {
    await saveWorkspace(saved({ id: "ws-locked", status: "locked", state: { $rate: 24 }, updatedAt: 41 }));
    expect(mirrored()[0]?.status).toBe("locked");
    const post = fetchMock.mock.calls.at(-1);
    const body = JSON.parse(String(post?.[1]?.body)) as SavedWorkspace;
    expect(body.status).toBe("locked");
    fetchMock.mockImplementationOnce(() => Promise.reject(new Error("offline")));
    const loaded = await loadWorkspaces();
    expect(loaded.source).toBe("local-fallback");
    expect(loaded.workspaces[0]?.status).toBe("locked");
  });
});

describe("upsertWorkspaceList", () => {
  it("deduplicates by id, sorts newest first and caps at 12", () => {
    let list: SavedWorkspace[] = [];
    for (let index = 0; index < 14; index += 1) {
      list = upsertWorkspaceList(list, saved({ id: `ws-${index}`, updatedAt: index }));
    }
    expect(list).toHaveLength(12);
    expect(list[0]?.id).toBe("ws-13");
    list = upsertWorkspaceList(list, saved({ id: "ws-5", title: "Updated", updatedAt: 99 }));
    expect(list).toHaveLength(12);
    expect(list.filter((item) => item.id === "ws-5")).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "ws-5", title: "Updated" });
  });
});

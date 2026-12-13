import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { upsertWorkspaceList } from "@/hooks/sessionHelpers";
import {
  capWorkspaces,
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

  it("preserves private work when only the first hydration read is denied", async () => {
    const local = saved({ id: "local", localOnly: true, state: { $task: "offline" } });
    storage.setItem(STORAGE_KEY, JSON.stringify([local]));
    const read = storage.getItem;
    let blocked = true;
    storage.getItem = key => {
      if (blocked) { blocked = false; throw new Error("temporarily denied"); }
      return read(key);
    };
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, workspaces: [saved({ id: "remote" })] }));
    const result = await loadWorkspaces();
    expect(mirrored()).toEqual([local]);
    expect(result.workspaces.map(ws => ws.id)).toEqual(["local"]);
  });

  it("ignores a hydration cancelled while the server response is arriving", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      controller.abort();
      return jsonResponse({ ok: true, workspaces: [saved({ id: "late" })] });
    });
    const result = await loadWorkspaces(controller.signal);
    expect(result.source).toBe("local-fallback");
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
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

describe("Protected local data", () => {
  it("does not evict in-flight generations when daily tools fill recent history", () => {
    const active = ["a", "b"].map(id => saved({ id, run: { kind: "create", prompt: "new", startedAt: 0 } }));
    const personal = Array.from({ length: 14 }, (_, i) => saved({ id: "p" + i, localOnly: true, updatedAt: i + 2 }));
    expect(capWorkspaces([...active, ...personal])).toHaveLength(16);
  });
  it("does not overwrite damaged storage on save, delete or hydration", async () => {
    for (const raw of ["[{", '{"bad":1}', '[{"id":"broken"}]']) {
      storage.setItem(STORAGE_KEY, raw);
      await saveWorkspace(saved({ id: "fresh", localOnly: true }));
      await deleteWorkspace("fresh", true);
      await loadWorkspaces();
      expect(storage.getItem(STORAGE_KEY)).toBe(raw);
    }
  });
  it("does not clear a mirror temporarily denied for reading", async () => {
    const get = storage.getItem;
    storage.setItem(STORAGE_KEY, JSON.stringify([saved({ id: "earlier" })]));
    storage.getItem = () => { throw new Error("blocked"); };
    await saveWorkspace(saved({ id: "new", localOnly: true }));
    storage.getItem = get;
    expect(mirrored().map(w => w.id)).toEqual(["earlier"]);
  });
  it("posts non-local project task lists when online, but never posts localOnly project lists", async () => {
    await saveWorkspace(saved({ id: "plan-public", code: 'plan = ProjectPlan("PUBLIC", "2026-12-01", [])' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockClear();
    await saveWorkspace(saved({ id: "plan-local", localOnly: true, code: 'plan = ProjectPlan("PRIVATE", "2026-12-01", [])' }));
    await deleteWorkspace("plan-local");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("never posts a local source, its measurements or its deletion", async () => {
    for (const ws of [saved({ id: "local", localOnly: true }), saved({ id: "evidence", localOnly: true, code: "board = EvidenceGrid([])" })]) {
      await saveWorkspace(ws);
      expect(mirrored().find(w => w.id === ws.id)).toBeDefined();
      await deleteWorkspace(ws.id);
      expect(mirrored().some(w => w.id === ws.id)).toBe(false);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

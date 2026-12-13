import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as stream from "@/engine/streamClient";
import { readCheckedMirror, STORAGE_KEY, type SavedWorkspace } from "@/engine/workspaceStore";
import { createSessionHarness } from "./sessionTestHarness";
import { useWorkspacePersistence } from "./useWorkspacePersistence";

const code = 'root = Surface([measure])\n$days = 4\nmeasure = DayMeasure("Durée", $days, 30, "fr")';

function space(id: string, updatedAt = 1): SavedWorkspace {
  return { id, title: "Atelier", scenarioId: "live", code, state: { $days: 4 }, patchCount: 0, updatedAt };
}

function writeFromPeer(...items: SavedWorkspace[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

/** Get real persistence callbacks and refs without a browser. The peer write precedes its storage event. */
function openTab(onPeer?: Parameters<typeof useWorkspacePersistence>[1]) {
  let tab!: ReturnType<typeof useWorkspacePersistence>;
  function Probe() {
    tab = useWorkspacePersistence(undefined, onPeer);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return tab;
}

function withRuns(tab: ReturnType<typeof openTab>, h = createSessionHarness()) {
  h.ctx.workspaces = tab.workspacesRef;
  h.ctx.stage = tab.stageWorkspace;
  h.ctx.persistNow = tab.persistNow;
  h.ctx.flushSaves = () => tab.settlePendingSave("flush");
  return h;
}

beforeEach(() => {
  vi.useFakeTimers();
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  vi.stubGlobal("location", { hostname: "forma.invalid" });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No external requests in this test")));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("workspace continuity beyond recent history", () => {
  it("preserves personally edited tools across a thirteenth request, interruption and reload", () => {
    const earliest = { ...space("ws-custom-original"), note: "Conserver", state: { $days: 19 } };
    const recent = Array.from({ length: 10 }, (_, i) => ({ ...space("local-" + i, i + 3), localOnly: true }));
    writeFromPeer(earliest, space("ws-custom-second", 2), ...recent);
    const tab = openTab();
    const run = { kind: "create" as const, prompt: "Nouveau dessin", startedAt: 20, viaAi: true };
    expect(tab.persistNow({ ...space("ws-custom-late", 20), code: "", state: {}, run })).toBe(true);
    const reopened = openTab().workspacesRef.current;
    expect(reopened.find(ws => ws.id === earliest.id)).toMatchObject(earliest);
    expect(reopened.find(ws => ws.id === "ws-custom-late")?.run).toMatchObject(run);
    expect(reopened).toHaveLength(13);
  });

  it("retains all generated tools even when their controls still have the initial values", () => {
    const tab = openTab();
    for (let i = 0; i < 15; i++) {
      const item = { ...space("ws-custom-" + i, i + 1), prompt: "Durée " + i, state: {} };
      expect(tab.persistNow(item)).toBe(true);
    }
    const originalIds = Array.from({ length: 15 }, (_, i) => "ws-custom-" + (14 - i));
    expect(tab.workspacesRef.current.map(item => item.id)).toEqual(originalIds);
    expect(readCheckedMirror()?.map(item => item.id)).toEqual(originalIds);
  });
});

describe("a conflict never writes twice to the peer's original", () => {
  it.each(["edited", "deleted"])("cancels the old 220 ms save after a peer %s the original", async action => {
    const item = space("ws-custom-rename");
    writeFromPeer(item);
    const tab = openTab();
    const drag = { ...item, state: { $days: 7 }, updatedAt: 2 };
    tab.stageWorkspace(drag);
    await vi.advanceTimersByTimeAsync(100);
    const peer = { ...item, state: { $days: 16 }, updatedAt: 3 };
    const other = action === "edited" ? [peer] : [];
    writeFromPeer(...other);
    tab.persistNow({ ...drag, title: "Mon atelier", updatedAt: 4 });
    await vi.advanceTimersByTimeAsync(150);
    const disk = readCheckedMirror()!;
    const original = disk.find(row => row.id === item.id);
    if (action === "edited") expect(original).toMatchObject(peer);
    else expect(original).toBeUndefined();
    expect(disk).toHaveLength(other.length + 1);
    expect(disk.find(row => row.id !== item.id)).toMatchObject({
      localOnly: true, title: expect.stringContaining("Mon atelier"), state: { $days: 7 },
    });
  });

  it("starts the next gesture from the local copy when flushing separates two edits", async () => {
    const item = space("ws-custom-next-gesture");
    writeFromPeer(item);
    const h = createSessionHarness();
    const tab = openTab((id, _peer, copy) => {
      if (id === h.activeId.current && copy) h.ctx.show(copy);
    });
    withRuns(tab, h);
    h.ctx.show(item);
    const peer = { ...item, state: { $days: 14 }, updatedAt: 3 };
    h.ctx.liveState.current = { $days: 6 };
    tab.stageWorkspace({ ...item, state: h.ctx.liveState.current, updatedAt: 2 });
    writeFromPeer(peer);
    const edited = code.replace("Durée", "Temps de séchage");
    vi.spyOn(stream, "streamOpenUiPatch").mockResolvedValueOnce({
      mergedCode: edited, patchCode: edited.split("\n")[2]!, engine: "local-fallback", durationMs: 1,
    });
    await h.actions.runPatch("refine-in-place", "Nom", "Renomme Durée en Temps de séchage");
    const disk = readCheckedMirror()!;
    expect(disk.find(row => row.id === item.id)).toMatchObject(peer);
    const mine = disk.filter(row => row.id !== item.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id: h.activeId.current, state: { $days: 6 }, code: edited, patchCount: 1 });
  });

  it("does not restore the progress marker cleared by another tab", () => {
    const item = { ...space("ws-custom-kept"), run: { kind: "create" as const, prompt: "Durée", startedAt: 15 } };
    writeFromPeer(item);
    const tab = openTab();
    const kept: SavedWorkspace = { ...item, updatedAt: 2 };
    delete kept.run;
    writeFromPeer(kept);
    expect(tab.persistNow({ ...item, title: "Mon atelier", updatedAt: 3 })).toBe(false);
    const disk = readCheckedMirror()!;
    const original = disk.find(row => row.id === item.id);
    expect(original?.run).toBeUndefined();
    expect(original?.title).toBe("Atelier");
    expect(disk.filter(row => row.id !== item.id)).toMatchObject([{ title: "Mon atelier · 2", localOnly: true }]);
  });

  it("keeps the original and the final result when another tab edits a streaming preview", async () => {
    const tab = openTab();
    const h = withRuns(tab);
    let peer: SavedWorkspace | undefined;
    h.ctx.stage = frame => {
      tab.stageWorkspace(frame);
      if (!frame.code || peer) return;
      peer = { ...frame, state: { $days: 9 }, title: "Autre onglet" };
      delete peer.run;
      writeFromPeer(peer);
    };
    await h.actions.startSurface({ prompt: "Un graphique vertical pour ajouter des jours. Il reste 4 jours." });
    expect(peer).toBeDefined();
    await vi.advanceTimersByTimeAsync(250);
    const disk = readCheckedMirror()!;
    expect(disk.find(item => item.id === peer?.id)).toMatchObject({ title: "Autre onglet", state: { $days: 9 } });
    const mine = disk.filter(item => item.id !== peer?.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.code).toContain("DayMeasure(");
    expect(mine[0]?.run).toBeUndefined();
  });

  it("discards a late reply once a timed conflict has split the two versions", async () => {
    const item = space("ws-custom-slow-refinement");
    writeFromPeer(item);
    const h = createSessionHarness();
    const tab = openTab((id, _peer, copy) => {
      if (h.registry.stop(id)) h.registry.forget(id);
      if (id === h.activeId.current && copy) h.ctx.show(copy);
    });
    withRuns(tab, h);
    h.ctx.show(item);
    const edited = code.replace("Durée", "Temps de séchage");
    let deliver!: () => void;
    vi.spyOn(stream, "streamOpenUiPatch").mockImplementationOnce(() => new Promise(resolve => {
      deliver = () => resolve({
        mergedCode: edited, patchCode: edited.split("\n")[2]!, engine: "local-fallback", durationMs: 350,
      });
    }));
    const inFlight = h.actions.runPatch("refine-in-place", "Nom", "Renomme Durée en Temps de séchage");
    const mine = { ...item, state: { $days: 6 }, updatedAt: 2 };
    const peer = { ...item, state: { $days: 14 }, updatedAt: 3 };
    h.ctx.liveState.current = mine.state;
    tab.stageWorkspace(mine);
    writeFromPeer(peer);
    await vi.advanceTimersByTimeAsync(221);
    expect(h.activeId.current).not.toBe(item.id);
    deliver();
    await inFlight;
    const disk = readCheckedMirror()!;
    expect(disk.find(row => row.id === item.id)).toMatchObject(peer);
    expect(disk.find(row => row.id === h.activeId.current)).toMatchObject({ state: mine.state, code, patchCount: 0 });
  });

  it("a late refinement and a pending drag stay together, separate from the peer's values", async () => {
    const item = space("ws-custom-refine");
    writeFromPeer(item);
    const tab = openTab();
    const h = withRuns(tab);
    h.ctx.show(item);
    const peer = { ...item, state: { $days: 13 }, updatedAt: 3 };
    const edited = code.replace("Durée", "Temps de séchage");
    vi.spyOn(stream, "streamOpenUiPatch").mockImplementationOnce(async () => {
      h.ctx.liveState.current = { $days: 6 };
      tab.stageWorkspace({ ...item, state: h.ctx.liveState.current, updatedAt: 2 });
      writeFromPeer(peer);
      return { mergedCode: edited, patchCode: edited.split("\n")[2]!, engine: "live-gateway", durationMs: 1 };
    });
    await h.actions.runPatch("refine-in-place", "Nom", "Renomme Durée en Temps de séchage");
    await vi.advanceTimersByTimeAsync(250);
    const disk = readCheckedMirror()!;
    expect(disk.find(row => row.id === item.id)).toMatchObject(peer);
    expect(disk.filter(row => row.id !== item.id)).toMatchObject([
      { code: edited, state: { $days: 6 }, patchCount: 1, localOnly: true },
    ]);
  });
});

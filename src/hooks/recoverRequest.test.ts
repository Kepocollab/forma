import { afterEach, describe, expect, it, vi } from "vitest";
import * as streams from "./sessionStream";
import { createSessionHarness } from "./sessionTestHarness";
import { readCheckedMirror, type SavedWorkspace } from "@/engine/workspaceStore";

const plain = {
  id: "ws-custom-ink", scenarioId: "live", title: "Atelier",
  code: 'root = Surface([measure])\n$days = 4\nmeasure = DayMeasure("Temps", $days, 30, "fr")',
  state: { $days: 6 }, patchCount: 1, prompt: "Durée de séchage", updatedAt: 1,
};
function fromStorage(record: SavedWorkspace): SavedWorkspace {
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify([record]) });
  return readCheckedMirror()![0]!;
}

afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("a retry after reopening never silently changes engine or shares private data", () => {
  it.each([true, false])("preserves an explicit viaAi=%s on a completed tool and on a stopped request", viaAi => {
    const saved = { ...plain, viaAi };
    expect(fromStorage(saved)).toMatchObject({ viaAi });
    expect(fromStorage({ ...saved, run: { viaAi, kind: "create", startedAt: 2, prompt: "Essai" } })).toMatchObject({ run: { viaAi } });
  });

  it.each([true, false])("a completed tool knows the engine used even after reload: AI %s", async viaAi => {
    const live = vi.spyOn(streams, "executeLiveSurface").mockResolvedValue(undefined);
    const local = vi.spyOn(streams, "executeInstantSurface").mockResolvedValue(undefined);
    const h = createSessionHarness();
    h.ctx.mode.current = "live";
    const saved = { ...plain, viaAi };
    h.upsert(fromStorage(saved));
    await h.actions.relaunch(plain.id);
    expect(live).toHaveBeenCalledTimes(viaAi ? 1 : 0);
    expect(local).toHaveBeenCalledTimes(viaAi ? 0 : 1);
  });

  it("asks the user to switch back rather than feeding an AI prompt to the offline planner", async () => {
    const h = createSessionHarness();
    const local = vi.spyOn(streams, "executeInstantSurface").mockResolvedValue(undefined);
    const saved = { ...plain, viaAi: true };
    h.upsert(fromStorage(saved));
    await h.actions.relaunch(plain.id);
    expect(local).not.toHaveBeenCalled();
    expect(h.notes.at(-1)).toMatch(/Resume with AI|IA/);
    expect(h.find(plain.id)?.state).toEqual(plain.state);
  });

  it("does not submit a locally imported or private tool just because it records a previous AI route", async () => {
    const h = createSessionHarness();
    h.ctx.mode.current = "live";
    const live = vi.spyOn(streams, "executeLiveSurface").mockResolvedValue(undefined);
    const saved = { ...plain, viaAi: true, localOnly: true };
    h.upsert(fromStorage(saved));
    await h.actions.relaunch(plain.id);
    expect(live).not.toHaveBeenCalled();
  });
});

describe("editing an interrupted request is scoped to that exact empty AI space", () => {
  const prompt = "Place Paris et Londres sur une carte interactive.";
  const saved = { ...plain, code:"", state:{}, patchCount:0, viaAi:true, prompt, run:{ prompt, startedAt:18, kind:"create" as const, viaAi:true } };
  const change = { original:prompt, startedAt:18, text:"Recommence la teinture avec 24 g de garance." };
  function opened(item:SavedWorkspace=saved) {
    const h = createSessionHarness();
    h.upsert(item); h.select(item.id); h.ctx.mode.current = "live";
    const live = vi.spyOn(streams, "executeLiveSurface").mockResolvedValue(undefined);
    const local = vi.spyOn(streams, "executeInstantSurface").mockResolvedValue(undefined);
    return {h, live, local};
  }
  it("uses the actual revision, not the old text or a second draft, and keeps the id", async () => {
    const {h,live,local} = opened();
    await h.actions.relaunch(saved.id, change);
    expect(live).toHaveBeenCalledTimes(1);
    expect(live.mock.calls[0]?.[0]).toMatchObject({
      prompt:change.text, workspaceId:saved.id, submittedHomePrompt:prompt, pushHistory:false,
    });
    expect(local).not.toHaveBeenCalled();
    expect(h.workspaces.current).toHaveLength(1);
  });
  it("does not silently replace a failed AI request with a local tool when the mode changes",async()=>{
    const {h,live,local}=opened();
    h.ctx.mode.current="instant";
    await h.actions.relaunch(saved.id,{...change,text:prompt});
    expect(live).not.toHaveBeenCalled();
    expect(local).not.toHaveBeenCalled();
    expect(h.find(saved.id)).toMatchObject({run:saved.run});
  });
  it.each(["private","other workspace","new run","changed prompt","completed","source","refine","unsent","old","overflow","new mode"])("rejects %s before sending or replacing any result", async detail => {
    const run = { ...saved.run };
    const base: SavedWorkspace = {...saved,run};
    const edit = { ...change };
    if (detail === "private") base.localOnly=true;
    if (detail === "new run") run.startedAt++;
    if (detail === "changed prompt") run.prompt="A different request";
    if (detail === "completed") base.code=plain.code;
    if (detail === "source") base.code="map = PlaceBoard(";
    if (detail === "refine") base.run={...run,kind:"refine"};
    if (detail === "unsent") edit.text="   ";
    if (detail === "old") delete base.run;
    if (detail === "overflow") edit.text="X".repeat(2001);
    const {h,live,local} = opened(base);
    if (detail === "other workspace") h.ctx.activeId.current="other";
    if (detail === "new mode") h.ctx.mode.current="instant";
    await h.actions.relaunch(base.id, edit);
    expect(local).not.toHaveBeenCalled();
    expect(live).not.toHaveBeenCalled();
    expect(h.persisted).toHaveLength(0);
  });
});

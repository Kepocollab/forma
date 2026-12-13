import { expect, vi } from "vitest";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { toLiveStatus } from "@/engine/liveShared";
import { ChangeDesk } from "./sessionChange";
import { createSessionHarness } from "./sessionTestHarness";

export const id = "ws-custom-visible-edits";
export const lines = (...entries: string[]) => entries.join("\n");

export function arrange(code: string, state: Record<string, unknown>) {
  expect(validateOpenUiProgram(code)).toEqual({ ok: true, errors: [] });
  const h = createSessionHarness();
  h.ctx.mode.current = "live";
  h.upsert({
    id, title: "Fictional workspace", scenarioId: "live", prompt: "Build my counters",
    viaAi: true, code, state, patchCount: 2, updatedAt: 1,
  });
  h.select(id);
  return h;
}

export function fixtureGateway(...replies: string[]) {
  let index = 0;
  const fake = vi.fn(async (url: string) => {
    expect(url).toBe("/api/live");
    const code = replies[index++];
    if (!code) throw new Error("Unexpected request in the fully synthetic SSE fixture");
    return new Response(
      'event: delta\ndata: ' + JSON.stringify({ delta: code }) + '\n\nevent: done\ndata: {"ok":true}\n\n',
      { status: 200, headers: { "content-type": "text/event-stream" } },
    );
  });
  vi.stubGlobal("fetch", fake);
  return fake;
}


const route = { source:"env", origin:"https://api.thesys.dev", provider:"openui-gateway", model:"local-fixture", revision:"0192abcd0192abcd0192abcd0192abcd" } as const;
const status = toLiveStatus({ ...route, available:true, models:[route.model], reviewedRoute:route, supportsApprovedVariant:true, supportsApprovedEdit:true })!;

/** A refused proposal does not buy the server a second turn. Every retry
 * in the synthetic fixture must pass through an explicit fresh approval. */
export async function edit(h:ReturnType<typeof arrange>,label:string,instruction:string,confirmRetry=false) {
  const workspace=h.find(id)!;
  const desk=new ChangeDesk();
  desk.received(id,workspace.code,status);
  async function approve() {
    const page=desk.review(workspace,status,instruction,"edit");
    const consent=desk.approve(page,workspace,status,instruction,"edit")!;
    expect(consent).toBeDefined();
    const fetch=vi.mocked(globalThis.fetch);
    const before=fetch.mock.calls.length;
    await h.actions.runPatch("refine-in-place",label,instruction,false,{id,code:workspace.code,patchCount:workspace.patchCount,consent,unchanged:()=>h.find(id)?.code===workspace.code});
    expect(fetch.mock.calls.length).toBe(before+1);
    const options=fetch.mock.calls[before]![1]!;
    expect(JSON.parse(String(options.body))).toEqual({approvedEdit:{route,instruction,program:page.program},currentCode:null,model:null});
  }
  await approve();
  if (confirmRetry && h.registry.get(id)?.phase==="error") {
    expect(h.find(id)).toEqual(workspace);
    await approve();
  }
}

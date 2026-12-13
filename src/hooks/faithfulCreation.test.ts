import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionHarness } from "./sessionTestHarness";

const prompt = "Fais un tableau de mes essais.\nLot 14 — Durée : 42 s; Lot 15 — Durée : 12 s.";
function panel(a: number,b: number) {
  return 'root = Surface([tool])\ntool = DataTable("Essais", ["Nom", "Durée (s)"], [left, right])\n' +
    'left = TableRow("row-A", ["Lot 14", "' + a + '"])\nright = TableRow("row-B", ["Lot 15", "' + b + '"])';
}
const wrong=panel(12,42), right=panel(42,12);
function service(second: string) {
  const sent: string[] = [];
  vi.stubGlobal("fetch",vi.fn(async (_:RequestInfo, init?:RequestInit) => {
    sent.push(String(init?.body));
    const program=sent.length === 1 ? wrong : second;
    return new Response("event: delta\ndata: "+JSON.stringify({delta:program})+'\n\nevent: done\ndata: {"ok":true}\n\n',
      {headers:{"Content-Type":"text/event-stream"}});
  }));
  const h=createSessionHarness();
  h.ctx.mode.current="live";
  const history: string[]=[];
  h.ctx.setCode=code=>{ h.screen.code=code; history.push(code); };
  const stage=h.ctx.stage;
  h.ctx.stage=ws=>{history.push(ws.code);stage(ws);};
  return {h,sent,history};
}

afterEach(()=>vi.unstubAllGlobals());

describe("a model must not swap two real observations in an ordinary data table",()=>{
  it("repairs the swap without letting an incorrect result appear or become a saved tool",async()=>{
    const {h,sent,history}=service(right);
    await h.actions.startSurface({prompt});
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain("measurement");
    expect(h.screen.code).toBe(right);
    expect(h.find(h.activeId.current)?.code).toBe(right);
    expect(history).not.toContain(wrong);
    expect(h.persisted.map(w=>w.code)).not.toContain(wrong);
  });
  it("keeps the original request recoverable if the one permitted correction is also wrong",async()=>{
    const {h,sent,history}=service(wrong);
    await h.actions.startSurface({prompt});
    expect(sent).toHaveLength(2);
    expect(h.registry.get(h.activeId.current)).toMatchObject({phase:"error",error:expect.stringMatching(/measurement/i)});
    expect(h.find(h.activeId.current)).toMatchObject({code:"",run:{prompt}});
    expect(h.screen.code).toBe("");
    expect(history).not.toContain(wrong);
  });
  it("does not silently retry or treat quotations in a private bundle as a free text request",async()=>{
    const {h,sent}=service(right);
    await h.actions.startSurface({prompt,localOnly:true,approvedVariant:{ origin:"https://api.thesys.dev", provider:"openui-gateway", model:"test-local", source:"env", revision:"0192abcd0192abcd0192abcd0192abcd" }});
    expect(sent).toHaveLength(1);
    expect(h.find(h.activeId.current)?.localOnly).toBe(true);
  });
});

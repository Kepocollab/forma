import { afterEach, describe, expect, it, vi } from "vitest";
import { isReviewedResult, reviewedPatch } from "./reviewedPatch";

const route = { source:"env", origin:"https://api.thesys.dev", provider:"openui-gateway", model:"local-fixture", revision:"0192abcd0192abcd0192abcd0192abcd" } as const;
const current = 'root = Surface([head,grid,action])\nhead = SurfaceHeader("Mes matériaux")\ngrid = ChecklistBoard("Chantier", [item])\nitem = CheckItem("a", "Bois", $done)\n$done = false\naction = ActionButton("Suite", "primary", @ToAssistant("private-1"))';
const program=current.replace(/action = ActionButton.+/, "action = null");
const instruction = "Renomme le titre en Matières";
const edit = { kind:"edit" as const, instruction, program, route };
const accepted = 'head = SurfaceHeader("Matières")';
const signal = new AbortController().signal;
const state = { $done:true, $alias:"private-2" };

function reply(delta:string,done=true) {
  const text='event: delta\ndata: '+JSON.stringify({delta})+'\n\n'+(done?'event: done\ndata: {"ok":true}\n\n':'');
  const fetch = vi.fn(async (_url:string,_opts:RequestInit)=>new Response(text,{headers:{"Content-Type":"text/event-stream"}}));
  vi.stubGlobal("fetch",fetch);
  return fetch;
}
afterEach(()=>vi.unstubAllGlobals());

describe("consented edits have one request, with no ambient state",()=>{
  it("edits the original, not a copy containing the restored defaults",async()=>{
    const fetch=reply(accepted);
    const result=await reviewedPatch(edit,current,state,signal);
    expect(fetch).toHaveBeenCalledOnce();
    const [path,opts]=fetch.mock.calls[0]!;
    expect(path).toBe("/api/live");
    expect(JSON.parse(String(opts.body))).toEqual({approvedEdit:{route,instruction,program},currentCode:null,model:null});
    expect(String(opts.body)).not.toContain("private");
    expect(result.mergedCode).toContain(accepted);
    expect(result.mergedCode).toContain("private-1");
    expect(result.mergedCode).not.toContain("private-2");
  });
  it.each([["broken",true],[accepted,false],['root = Surface([])',true],['action = ActionButton("Suite", "primary", @ToAssistant("other"))',true]] as const)(
    "never sends a repair turn or replaces an old action (%#)",async(code,done)=>{
      const fetch=reply(code,done);
      await expect(reviewedPatch(edit,current,state,signal)).rejects.toThrow();
      expect(fetch).toHaveBeenCalledOnce();
    });
  it("does not retry a stale destination or echo its message",async()=>{
    const fetch=vi.fn(async()=>new Response('{"error":{"type":"reviewed_route_changed","message":"private-error"}}',{status:409}));
    vi.stubGlobal("fetch",fetch);
    await expect(reviewedPatch(edit,current,state,signal)).rejects.toMatchObject({info:{type:"reviewed_route_changed"}});
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("a later edit never inherits trust from an addition or reconstructed data",()=>{
  it("marks the exact unrepaired result, not a copied or amended result",async()=>{
    reply(accepted);
    const result=await reviewedPatch(edit,current,state,signal);
    expect(isReviewedResult(result)).toBe(true);
    expect(isReviewedResult({...result})).toBe(false);
    result.mergedCode+="\n$private = 13";
    expect(isReviewedResult(result)).toBe(false);
  });
});

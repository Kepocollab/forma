import { afterEach, describe, expect, it, vi } from "vitest";
import { streamLiveOpenUi, type LiveStreamOptions } from "./liveClient";
import { toLiveStatus } from "./liveShared";
import type { ReviewedRoute } from "./types";

const target:ReviewedRoute={
  provider:"openui-gateway",model:"original",source:"env",revision:"abcdefgh1234567890ijkl",
  origin:"https://api.thesys.dev",
};
const status={
  provider:target.provider,source:target.source,available:true,model:target.model,models:[target.model],
  reviewedRoute:target,supportsApprovedEdit:true,
};
const prompt="Liste de fournitures du tissage.";
const code='root = Surface([head,board])\nhead = SurfaceHeader("Tissage")\nboard = ChecklistBoard("Fils", [cotton])\ncotton = CheckItem("cotton", "Coton", $done)\n$done = false';
const done='event: done\ndata: {"ok":true}\n\n';
function result({program=code,mime="text/event-stream; charset=utf-8",revision=target.revision,end=done}={}) {
  return new Response("event: delta\ndata: "+JSON.stringify({delta:program})+"\n\n"+end,{
    headers:{"Content-Type":mime,...(revision?{"X-Forma-Creation-Revision":revision}:{})},
  });
}
function options(extra:Partial<LiveStreamOptions>={}):LiveStreamOptions {
  return {prompt,approvedCreation:target,signal:new AbortController().signal,onChunk:vi.fn(),...extra};
}
function wire(response:Response) {
  const send=vi.fn<(url:string,init:RequestInit)=>Promise<Response>>().mockResolvedValue(response);
  vi.stubGlobal("fetch",send);
  return send;
}

afterEach(()=>vi.unstubAllGlobals());
describe("Choose a route now to recognize only its own result tomorrow",()=>{
  it("requires a real explicit capability on the health probe",()=>{
    for(const value of [false,1,{},null,"true",undefined]) {
      expect(toLiveStatus({...status,supportsCreationRevision:value})).not.toHaveProperty("supportsCreationRevision");
    }
    expect(toLiveStatus({...status,supportsCreationRevision:true})).toHaveProperty("supportsCreationRevision",true);
  });
  it("the only payload is the declared route plus the new user request",async()=>{
    const send=wire(result());
    await expect(streamLiveOpenUi(options())).resolves.toMatchObject({code});
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("/api/live",expect.objectContaining({redirect:"error",referrerPolicy:"no-referrer"}));
    expect(JSON.parse(String(send.mock.calls[0]?.[1].body))).toEqual({
      approvedCreation:{route:target,prompt},currentCode:null,model:null,
    });
  });
  it.each([ {revision:""}, {revision:target.revision+"x"},{mime:"application/json"},{mime:"text/event-streaming"} ])(
    "rejects a mismatched receipt before showing a partial change %j",async(change)=>{
      const send=wire(result(change)); const opts=options();
      await expect(streamLiveOpenUi(opts)).rejects.toMatchObject({info:{type:"reviewed_route_changed"}});
      expect(opts.onChunk).not.toHaveBeenCalled();
      expect(send).toHaveBeenCalledTimes(1);
    });
  it.each(["","data: [DONE]\n\n",'event: done\ndata: {"ok":false}\n\n','event: done\ndata: {"ok":true,"extra":1}\n\n'])(
    "a receipt with no service confirmation is not proof: %j",async(end)=>{
      const send=wire(result({end}));
      await expect(streamLiveOpenUi(options())).rejects.toMatchObject({info:{type:"stream_error"}});
      expect(send).toHaveBeenCalledTimes(1);
    });
  it.each([{currentCode:code},{systemAddendum:"extra"},{model:"x"},{approvedVariant:target},{reviewedSelection:true},
    {approvedCreation:{...target,source:"session" as const}},{approvedCreation:{...target,revision:"bad"}}])(
    "rejects unrelated material and route changes before the request, %j",async(extra)=>{
      const send=wire(result());
      await expect(streamLiveOpenUi(options(extra))).rejects.toMatchObject({info:{type:"reviewed_route_changed"}});
      expect(send).not.toHaveBeenCalled();
    });
  it("performs one silent auto-repair when an approved creation has unresolved refs",async()=>{
    const send=vi.fn<(url:string,init:RequestInit)=>Promise<Response>>()
      .mockResolvedValueOnce(result({program:'root = Surface([missing])\nhead = SurfaceHeader("Unfinished")'}))
      .mockResolvedValueOnce(result({program:code}));
    vi.stubGlobal("fetch",send);
    const repair=vi.fn();
    await expect(streamLiveOpenUi(options({onRepair:repair}))).resolves.toMatchObject({code});
    expect(repair).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("a legacy, unpinned request isn't silently promoted, even if a header came back",async()=>{
    const send=wire(result());
    await expect(streamLiveOpenUi(options({approvedCreation:undefined}))).resolves.toMatchObject({code});
    expect(JSON.parse(String(send.mock.calls[0]?.[1].body))).toEqual({prompt,currentCode:null,model:null});
  });
});

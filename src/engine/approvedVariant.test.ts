import { afterEach, describe, expect, it, vi } from "vitest";
import { clearLiveKey, configureLiveKey, fetchLiveStatus, streamLiveOpenUi } from "./liveClient";
import { toLiveStatus, variantDestination } from "./liveShared";
import type { LiveStatus } from "./types";

const route={ origin:"https://api.thesys.dev", provider:"openui-gateway", model:"test-local", source:"env", revision:"0192abcd0192abcd0192abcd0192abcd" } as const;
const base={ available:true, provider:route.provider, model:route.model, models:[route.model], source:route.source,
  reviewedRoute:route, supportsApprovedVariant:true, supportsApprovedField:true } satisfies LiveStatus;
const excerpt="  Lin : 14 mm, 2 rouleaux.\n\n";
const sample='root = Surface([deck])\n$cards = ""\ndeck = ReviewDeck("Tissus", [{question:"Étoffe",answer:"Lin"}], $cards, "fr")';
const delta="event: delta\ndata: "+JSON.stringify({delta:sample})+"\n\n";
const done='event: done\ndata: {"ok":true}\n\n';
const sse=(text:string)=>new Response(text,{headers:{"Content-Type":"text/event-stream"}});
const provider=(text=sample)=>"data: "+JSON.stringify({choices:[{delta:{content:text}}]})+"\n\ndata: [DONE]\n\n";
function fake(frames:string){
  const fetch=vi.fn(async (_url:RequestInfo|URL,_init?:RequestInit)=>sse(frames));
  vi.stubGlobal("fetch",fetch);
  return fetch;
}
function send(approvedVariant:Parameters<typeof streamLiveOpenUi>[0]["approvedVariant"]){
  return streamLiveOpenUi({ approvedVariant, reviewedSelection:true, prompt:excerpt, currentCode:"PRIVATE_SEED",
    model:"OTHER_MODEL",systemAddendum:"PRIVATE_POLICY",signal:new AbortController().signal,onChunk:vi.fn() });
}
afterEach(async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(null,{status:503})));
  await clearLiveKey();
  vi.unstubAllGlobals();
});
describe("approved variants are a separate one-shot transport",()=>{
  it("requires an affirmative capability from the configured server, not just a model name",()=>{
    const live=toLiveStatus({...base});
    expect(live?.supportsApprovedVariant).toBe(true);
    expect(live?.supportsApprovedField).toBe(true);
    expect(variantDestination(live!)).toEqual(route);
    for (const supportsApprovedVariant of [false,null,"true",1,undefined]) {
      const legacy=toLiveStatus({...base,supportsApprovedVariant});
      expect(legacy?.available).toBe(true);
      expect(variantDestination(legacy!)).toBeUndefined();
    }
  });
  it("keeps a private selection out of reach of an older server",async()=>{
    const called=fake(delta+done);
    await expect(send(route)).resolves.toMatchObject({code:sample});
    expect(called).toHaveBeenCalledTimes(1);
    const [url,req]=called.mock.calls[0]!;
    expect(url).toBe("/api/live");
    expect(req?.redirect).toBe("error");
    expect(JSON.parse(String(req?.body))).toEqual({approvedVariant:{route,prompt:excerpt},currentCode:null,model:null});
  });
  it("requires a positive end marker from the approved server",async()=>{
    for (const last of ["",'event: done\ndata: {"ok":false}\n\n','event: done\ndata: {"error":"rejected"}\n\n']) {
      const called=fake(delta+last);
      await expect(send(route)).rejects.toBeDefined();
      expect(called).toHaveBeenCalledTimes(1);
    }
  });
  it("never sends without a route or with an invented endpoint",async()=>{
    const called=fake(delta+done);
    for(const bad of [undefined,{...route,origin:"https://other.example"},{...route,revision:"short"}]) {
      await expect(send(bad)).rejects.toMatchObject({info:{type:"reviewed_route_changed"}});
    }
    expect(called).not.toHaveBeenCalled();
  });
  it("does not escape through automatic browser fallback or a new browser credential",async()=>{
    vi.stubGlobal("location",new URL("https://workspace.example"));
    const config={apiKey:"synthetic-a",provider:"openui-gateway" as const,model:"browser-only"};
    const first=await configureLiveKey(config);
    const target=variantDestination(first);
    const called=fake(provider());
    expect(target).toMatchObject({source:"browser",origin:route.origin,model:config.model});
    expect(JSON.stringify(target)).not.toContain(config.apiKey);
    await configureLiveKey({...config,apiKey:"synthetic-b"});
    await expect(send(target)).rejects.toMatchObject({info:{type:"reviewed_route_changed"}});
    await expect(send(route)).rejects.toMatchObject({info:{type:"reviewed_route_changed"}});
    expect(called).not.toHaveBeenCalled();
  });
  it("sends approved browser excerpts only to the exact personal destination shown",async()=>{
    vi.stubGlobal("location",new URL("https://workspace.example"));
    const config={apiKey:"synthetic-a",provider:"openui-gateway" as const,model:"browser-only"};
    const status=await configureLiveKey(config);
    const target=variantDestination(status);
    const called=fake(provider());
    await expect(send(target)).resolves.toMatchObject({code:sample});
    expect(called).toHaveBeenCalledTimes(1);
    const [url,req]=called.mock.calls[0]!;
    expect(url).toBe("https://api.thesys.dev/v1/chat/completions");
    expect(req).toMatchObject({redirect:"error",credentials:"omit",referrerPolicy:"no-referrer"});
    const body=JSON.parse(String(req?.body));
    expect(body.provider).toEqual({allow_fallbacks:false});
    expect(body.model).toBe("browser-only");
    expect(body.messages.map((m:{role:string})=>m.role)).toEqual(["system","user"]);
    expect(body.messages[1].content).toBe(excerpt);
    expect(String(req?.body)).not.toMatch(/PRIVATE_SEED|PRIVATE_POLICY|OTHER_MODEL|synthetic-a/u);
    const partial=fake(provider().replace("data: [DONE]",""));
    await expect(send(target)).rejects.toBeDefined();
    expect(partial).toHaveBeenCalledTimes(1);
    const unverified=await configureLiveKey({...config,baseUrl:"https://custom.example/other"});
    expect(variantDestination(unverified)).toBeUndefined();
  });
  it("prevents redirect of the configuration and status requests",async()=>{
    vi.stubGlobal("location",new URL("http://localhost:9000"));
    const called=vi.fn(async (_url:RequestInfo|URL,_init?:RequestInit)=>Response.json(base));
    vi.stubGlobal("fetch",called);
    await configureLiveKey({apiKey:"synthetic-local",provider:"openui-gateway"});
    await fetchLiveStatus();
    await clearLiveKey();
    expect(called.mock.calls.map(([url])=>url)).toEqual(["/api/live/config","/api/live/status","/api/live/config"]);
    expect(called.mock.calls.every(([,req])=>req?.redirect==="error")).toBe(true);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewedRoute } from "./types";
import type { WorkspaceContextRecord } from "@/context/types";
import { STORAGE_KEY, type SavedWorkspace } from "./workspaceStore";
import { loadWorkspaceContext } from "@/context/sources/contextDb";
import { clearOrigin, freshContext, originKey } from "./originKey";
import { recognizeOriginal, rememberOriginal } from "./originReceipt";

vi.mock("@/context/sources/contextDb",()=>({loadWorkspaceContext:vi.fn()}));
const load = vi.mocked(loadWorkspaceContext);
const route:ReviewedRoute={provider:"openui-gateway",source:"env",origin:"https://api.thesys.dev",
  revision:"0192abcd0192abcd0192abcd0192abcd",model:"local-fixture"};
const id="ws-custom-cotton";
const code='root = Surface([head])\nhead = SurfaceHeader("Cotton")';
const owner:SavedWorkspace={
  id,viaAi:true,scenarioId:"live",title:"Not part of reference",note:"do-not-share",
  prompt:"Not a code value",code,updatedAt:10,patchCount:0,state:{$done:true},
};
const data=new Map<string,string>();
const mirror=(...items:SavedWorkspace[])=>data.set(STORAGE_KEY,JSON.stringify(items));
function empty():WorkspaceContextRecord {
  return {workspaceId:id,revision:0,updatedAt:22,hasPrivateSources:false,sources:[],excerpts:[],facts:[],provenance:{},appliedFingerprints:[]};
}
const storage={
  setItem:(key:string,v:string)=>data.set(key,v),getItem:(key:string)=>data.get(key)??null,removeItem:(key:string)=>data.delete(key),
};
const valid=()=>recognizeOriginal(owner,route);
const record=()=>rememberOriginal(id,code,route);
beforeEach(()=>{
  data.clear();mirror(owner);
  vi.stubGlobal("localStorage",storage);
  vi.stubGlobal("indexedDB",{});
  load.mockReset().mockResolvedValue(null);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

describe("a receipt is a local match for one original, not permission",()=>{
  it("no generation receipt, no reference, even for a saved AI tool",async()=>{
    expect(await valid()).toBeUndefined();
    expect(data.size).toBe(1);
  });
  it("saves only a local digest and recognizes the same version next day, independently of local entries",async()=>{
    await record();
    const digest=data.get(originKey(id));
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect([...data.keys()]).toEqual([STORAGE_KEY,originKey(id)]);
    expect(JSON.parse(data.get(STORAGE_KEY)!)).toEqual([owner]);
    const next={...owner,note:"fresh",title:"new title",state:{$done:false,$new:"secret"},updatedAt:18};
    mirror(next);
    load.mockResolvedValue(empty());
    const proof=await recognizeOriginal(next,{...route});
    expect(proof?.current()).toBe(true);
    expect(await proof?.confirm()).toBe(true);
    expect(load).toHaveBeenLastCalledWith(id,{requireReadable:true});
    clearOrigin(id);
    expect(proof?.current()).toBe(false);
    expect(await proof?.confirm()).toBe(false);
  });
  it("duplicating a workspace and even copying the digest is not enough",async()=>{
    await record();
    const copy={...owner,id:id+"-copy"};
    mirror(owner,copy);
    data.set(originKey(copy.id),data.get(originKey(id))!);
    expect(await recognizeOriginal(copy,route)).toBeUndefined();
    expect(await valid()).toBeDefined();
  });
  it.each([
    {...route,revision:route.revision+"2"},{...route,model:"other"},{...route,source:"session" as const},
    {...route,origin:"https://example.org"},
  ])("won’t follow a new route with the original %#",async(other)=>{
    await record();
    expect(await recognizeOriginal(owner,other)).toBeUndefined();
  });
  it.each([{...owner,code:code+" "},{...owner,localOnly:true},{...owner,viaAi:undefined},
    {...owner,patchCount:1},{...owner,run:{prompt:"x",startedAt:1,kind:"create" as const}}])(
    "does not mark an unverified version %#",async(other)=>{
      mirror(other);
      await record();
      expect(data.has(originKey(id))).toBe(false);
      mirror(owner);
      await record();
      const token=await valid();
      mirror(other);
      expect(token?.current()).toBe(false);
      expect(await token?.confirm()).toBe(false);
      expect(await recognizeOriginal(other,route)).toBeUndefined();
    });
  it("rejects deletion, duplicate owners and unreadable disks",async()=>{
    await record();
    const token=await valid();
    mirror();
    expect(token?.current()).toBe(false);
    mirror(owner,owner);
    expect(await valid()).toBeUndefined();
    data.set(STORAGE_KEY,"bad");
    expect(await valid()).toBeUndefined();
    vi.stubGlobal("localStorage",{getItem:()=>{throw Error("blocked")}});
    expect(await valid()).toBeUndefined();
    await expect(record()).resolves.toBeUndefined();
    expect(()=>clearOrigin(id)).not.toThrow();
  });
  it("cannot resurrect an invalidation during a pending digest",async()=>{
    const saving=record();
    clearOrigin(id);
    await saving;
    expect(data.has(originKey(id))).toBe(false);
    await record();
    const lookup=valid();
    clearOrigin(id);
    expect(await lookup).toBeUndefined();
  });
  it("cannot advertise raw sources when verification is unavailable",async()=>{
    vi.stubGlobal("crypto",undefined);
    await record();
    expect(data.has(originKey(id))).toBe(false);
    expect(await valid()).toBeUndefined();
  });
  it("keeps private history detached, even during an open prompt",async()=>{
    await record();
    const token=await valid();
    load.mockResolvedValue({...empty(),hasPrivateSources:true});
    expect(await token?.confirm()).toBe(false);
    expect(await valid()).toBeUndefined();
    load.mockResolvedValue(null);
    expect(await valid()).toBeUndefined();
  });
  it("a blocked context store or suspended browser is not an empty workspace",async()=>{
    await record();
    load.mockRejectedValueOnce(Error("read denied"));
    expect(await valid()).toBeUndefined();
    vi.stubGlobal("indexedDB",undefined);
    expect(await valid()).toBeUndefined();
  });
  it("an unrelated or partially cleared source record cannot pass as empty",()=>{
    expect(freshContext(id,empty())).toBe(true);
    for (const changed of [
      {workspaceId:"elsewhere"},{revision:1},{hasPrivateSources:true},{sources:[{}]},{excerpts:[{}]},{facts:[{}]},
      {briefQuote:"private"},{briefSourceId:"x"},{targetDate:"tomorrow"},{provenance:{a:1}},{pending:{}},
      {appliedFingerprints:["x"]},{sources:{length:0}},{excerpts:undefined},{provenance:null},
    ]) expect(freshContext(id,{...empty(),...changed} as WorkspaceContextRecord)).toBe(false);
    expect(freshContext(id,undefined)).toBe(false);
  });
});

describe("consecutive reviews are still one edit at a time",()=>{
  const second = { ...owner,patchCount:1,code:code.replace("Cotton","Bamboo") };
  const third = { ...second,patchCount:2,code:code.replace("Cotton","Flax") };
  function save(item:SavedWorkspace) {
    mirror(item);
    clearOrigin(id);
  }
  it("recognizes the exact next version, including fresh days, but no earlier or local replacement",async()=>{
    await record();
    const first=await valid();
    expect(first).toBeDefined();
    await first!.carry(second.code,()=>save(second));
    expect(first!.current()).toBe(false);
    const next=await recognizeOriginal(second,route);
    expect(next?.current()).toBe(true);
    const prior=data.get(originKey(id));
    expect(prior).toMatch(/^[a-f0-9]{64}$/);
    mirror({...second,state:{$private:"not in code"},title:"My bamboo",note:"separate"});
    expect(await next?.confirm()).toBe(true);
    await next!.carry(third.code,()=>save(third));
    expect(data.get(originKey(id))).not.toBe(prior);
    expect(await recognizeOriginal(third,route)).toBeDefined();
    expect(await recognizeOriginal(third,{...route,model:"changed"})).toBeUndefined();
    for (const other of [owner,second,{...third,patchCount:3},{...third,localOnly:true},{...third,code:third.code+" "}]){
      mirror(other);
      expect(await recognizeOriginal(other,route)).toBeUndefined();
    }
  });
  it.each(["stale","changed","missing","private","interrupted","skipped","unrelated"] as const)(
    "saves the edit without giving a later review a reference on %s",async(mode)=>{
      await record();
      const proof=(await valid())!;
      if (mode==="stale") clearOrigin(id);
      const commit=vi.fn(()=>{
        if (mode==="missing") return;
        if (mode==="private") return save({...second,localOnly:true});
        if (mode==="skipped") return save({...second,patchCount:2});
        if (mode==="changed") return save({...second,code:second.code+" "});
        if (mode==="unrelated") load.mockResolvedValue({...empty(),revision:1});
        save(second);
      });
      const job=proof.carry(second.code,commit);
      if (mode==="interrupted") clearOrigin(id);
      await job;
      expect(commit).toHaveBeenCalledOnce();
      mirror(second);
      expect(await recognizeOriginal(second,route)).toBeUndefined();
    });
  it("does not reset a different tab’s latest version or mark an unsuccessful save",async()=>{
    await record();
    const proof=(await valid())!;
    expect(()=>proof.carry(second.code,()=>{throw Error("denied");})).toThrow("denied");
    expect(await valid()).toBeDefined();
    await proof.carry(second.code,()=>{ save(second);data.set(originKey(id),"peer"); });
    expect(data.get(originKey(id))).toBe("peer");
    expect(await recognizeOriginal(second,route)).toBeUndefined();
  });
});

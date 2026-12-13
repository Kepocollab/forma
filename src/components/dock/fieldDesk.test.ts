import { describe, expect, it, vi } from "vitest";
import { LiveStreamError } from "@/engine/liveShared";
import { FieldDesk, type FieldView, type FieldOwner } from "./fieldDesk";

const route={ origin:"https://api.thesys.dev", provider:"openui-gateway", model:"test-local", source:"env", revision:"0192abcd0192abcd0192abcd0192abcd" } as const;
const defaultService = { supportsApprovedField:true as const,available:true, provider:route.provider, model:route.model, models:[route.model], source:route.source, reviewedRoute:route };
const site:FieldOwner = { id:"room-a", status:defaultService, code:"source-a", patchCount:3, writable:true };
const field:FieldView = { id:"room-a", address:"line/b", name:"Quantité", place:"Ligne 2", value:"21 mL", put:vi.fn(), focus:vi.fn(), current:()=>true };
const proposal=() => Promise.resolve("0,021 L");

describe("temporary native numbers",()=>{
  it("tracks only owners while editing and won't replace a second draft",()=>{
    const desk=new FieldDesk();
    const first=desk.holdNumber(site.id);
    expect(desk.unsaved()).toBe(true);
    expect(desk.dirtyEditor(site.id)).toBe(true);
    expect(desk.isolatedNumber(site.id)).toBe(true);
    const other=desk.holdNumber(site.id);
    expect(desk.isolatedNumber(site.id)).toBe(false);
    other();
    expect(desk.isolatedNumber(site.id)).toBe(true);
    desk.keepOwners(new Set());
    first();
    expect(desk.unsaved()).toBe(false);
  });
});

describe("a proposal is not an edit",()=>{
  it.each([
    ["25 mL","Convertis en litres","25 L","wrong"],
    ["25 mL","Convertis en litres","1 kg","wrong"],
    ["25","Convertis en litres","0,025 L","unverified"],
    ["25 mL","Convertis en litres","0,025 L et 125 L pour la seconde ligne","unverified"],
    ["32 €","Convertis en dollars US","35 USD","unverified"],
  ])("refuse une transformation non démontrée de %s (%#)",async(value,instruction,answer,reason)=>{
    const chosen={...field,value,put:vi.fn()};
    const request=vi.fn().mockResolvedValueOnce(answer).mockResolvedValue("0,025 L");
    const desk=new FieldDesk(request);
    await desk.ask(desk.open(chosen,site)!,site,chosen,instruction);
    const rejected=desk.get(site.id)!;
    expect(rejected).toMatchObject({phase:"error",problem:"field_unit_"+reason,instruction});
    expect(rejected).not.toHaveProperty("result");
    expect(desk.insert(rejected,site,chosen)).toBe(false);
    expect(chosen.put).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    if (value==="25 mL") {
      await desk.ask(rejected,site,chosen,instruction);
      const ready=desk.get(site.id)!;
      expect(ready).toMatchObject({phase:"preview",result:"0,025 L"});
      expect(chosen.put).not.toHaveBeenCalled();
      expect(desk.insert(ready,site,chosen)).toBe(true);
      expect(chosen.put).toHaveBeenCalledWith("0,025 L");
    }
  });
  it("stays with its owner, including when a neighbour has exactly the same value",async()=>{
    const desk=new FieldDesk(proposal);
    const row=desk.open(field,site)!;
    expect(desk.get("room-b")).toBeUndefined();
    const request=desk.ask(row,site,field,"en litres");
    expect(desk.get("room-a")?.phase).toBe("waiting");
    await request;
    const ready=desk.get("room-a")!;
    expect(ready.result).toBe("0,021 L");
    expect(field.put).not.toHaveBeenCalled();
    expect(desk.insert(ready,site,{...field,address:"line/a"})).toBe(false);
    expect(desk.insert(ready,{...site,id:"room-b"},field)).toBe(false);
    expect(desk.insert(ready,site,{...field,value:"22"})).toBe(false);
    expect(desk.insert(ready,site,{...field,current:()=>false})).toBe(false);
    expect(desk.insert(ready,site,{...field,accept:()=>false})).toBe(false);
    expect(desk.get(site.id)).toBe(ready);
    expect(desk.insert(ready,site,field)).toBe(true);
    expect(desk.insert(ready,site,field)).toBe(false);
    expect(field.put).toHaveBeenCalledTimes(1);
  });
  it.each([{writable:false},{status:{...defaultService}},{code:"edited elsewhere"},{patchCount:4}])("requires a new approval after a change (%#)",async change=>{
    const request=vi.fn(proposal);
    const desk=new FieldDesk(request);
    const row=desk.open(field,site)!;
    await desk.ask(row,{...site,...change},field,"reformule");
    expect(request).not.toHaveBeenCalled();
    expect(desk.get("room-a")?.phase).toBe("compose");
  });
  it("cancels exactly one call, ignores a late answer, never accepts a double tap",async()=>{
    let finish!:(result:string)=>void;
    let signal:AbortSignal|undefined;
    const request=vi.fn((args:Parameters<typeof import("@/engine/fieldSuggestion").suggestFieldText>[0])=>{
      signal=args.signal;
      return new Promise<string>(resolve=>{finish=resolve;});
    });
    const desk=new FieldDesk(request);
    const row=desk.open(field,site)!;
    const first=desk.ask(row,site,field,"une");
    await desk.ask(row,site,field,"deux");
    desk.close(desk.get(site.id)!);
    expect(signal?.aborted).toBe(true);
    finish("late answer");
    await first;
    expect(request).toHaveBeenCalledTimes(1);
    expect(desk.get(site.id)).toBeUndefined();
  });
  it("keeps unsent instructions only while the matching field ticket is open",async()=>{
    const request=vi.fn(proposal);
    const desk=new FieldDesk(request);
    const row=desk.open(field,site)!;
    desk.writeInstruction(row,"Sans changer le nombre");
    const copy=desk.get(site.id)!;
    expect(copy.instruction).toBe("Sans changer le nombre");
    desk.writeInstruction(row,"obsolete");
    expect(desk.get(site.id)).toBe(copy);
    expect(request).not.toHaveBeenCalled();
    desk.close(copy);
    expect(desk.open(field,site)?.instruction).toBeUndefined();
  });
  it("clears a removed owner's pending answer without erasing another owner's",async()=>{
    const desk=new FieldDesk(proposal);
    const a=desk.open(field,site)!;
    const pending=desk.ask(a,site,field,"en litres");
    const b=desk.open({...field,id:"b"},{...site,id:"b"});
    desk.keepOwners(new Set(["b"]));
    await pending;
    expect(desk.get("room-a")).toBeUndefined();
    expect(desk.get("b")).toBe(b);
  });
  it("refuses a destination known to be unavailable",()=>{
    const desk=new FieldDesk(proposal);
    for (const bad of [{supportsApprovedField:undefined},{available:false},{reviewedRoute:undefined},{provider:"none" as const},{model:"other"},{source:"browser" as const}]) {
      expect(desk.open(field,{...site,status:{...defaultService,...bad}})).toBeUndefined();
    }
  });
  it("never resends a rejected destination, even on explicitly repeated Enter", async () => {
    const ask=vi.fn(proposal).mockRejectedValueOnce(new LiveStreamError({type:"reviewed_route_changed",message:"private"}));
    const desk=new FieldDesk(ask);
    await desk.ask(desk.open(field,site)!,site,field,"en litres");
    const obsolete=desk.get(site.id)!;
    expect(obsolete).toMatchObject({phase:"error",problem:"reviewed_route_changed",instruction:"en litres"});
    expect(obsolete).not.toHaveProperty("message");
    await desk.ask(obsolete,site,field,"en litres");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(desk.get(site.id)).toBe(obsolete);
  });

  it("requires a fresh review and explicit submit to use a changed connection",async()=>{
    const ask=vi.fn(proposal).mockRejectedValueOnce(new LiveStreamError({type:"reviewed_route_changed",message:"private"}));
    const desk=new FieldDesk(ask);
    await desk.ask(desk.open(field,site)!,site,field,"en litres");
    const ticket=desk.get(site.id)!;
    const fresh={...defaultService, reviewedRoute:{...route,revision:"0192abcd0192abcd0192abcd0192bbbb"}};
    const next={...site,status:fresh};
    expect(desk.retarget(ticket,site,field,{...defaultService})).toBe(false);
    expect(desk.retarget(ticket,site,field,{...fresh,available:false})).toBe(false);
    expect(desk.retarget(ticket,site,field,{...fresh,supportsApprovedField:undefined})).toBe(false);
    expect(desk.retarget(ticket,site,{...field,current:()=>false},fresh)).toBe(false);
    expect(desk.retarget(ticket,{...site,patchCount:4},field,fresh)).toBe(false);
    expect(desk.retarget(ticket,site,{...field,address:"other"},fresh)).toBe(false);
    expect(desk.retarget(ticket,site,field,fresh)).toBe(true);
    const review=desk.get(site.id)!;
    expect(review.phase).toBe("compose");
    expect(review.problem).toBeUndefined();
    expect(review.instruction).toBe("en litres");
    expect(ask).toHaveBeenCalledTimes(1);
    await desk.ask(review,site,field,"en litres");
    expect(ask).toHaveBeenCalledTimes(1);
    await desk.ask(review,next,field,"en litres");
    expect(ask).toHaveBeenLastCalledWith({value:field.value,instruction:"en litres",route:fresh.reviewedRoute,signal:expect.any(AbortSignal)});
    expect(desk.get(site.id)?.phase).toBe("preview");
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("does not recreate a ticket from a late service check",async()=>{
    const ask=vi.fn(proposal).mockRejectedValueOnce(new LiveStreamError({type:"reviewed_route_changed",message:"private"}));
    const desk=new FieldDesk(ask);
    await desk.ask(desk.open(field,site)!,site,field,"en litres");
    const ticket=desk.get(site.id)!;
    desk.close(ticket);
    const fresh={...defaultService, reviewedRoute:{...route,revision:"0192abcd0192abcd0192abcd0192bbbb"}};
    expect(desk.retarget(ticket,site,field,fresh)).toBe(false);
    expect(desk.get(site.id)).toBeUndefined();
  });

  it("recognises any HTTP 429 as a limit without storing provider messages",async()=>{
    const ask=vi.fn(proposal).mockRejectedValueOnce(new LiveStreamError({type:"nonstandard",status:429,message:"not-for-display"}));
    const desk=new FieldDesk(ask);
    await desk.ask(desk.open(field,site)!,site,field,"en litres");
    expect(desk.get(site.id)).toMatchObject({phase:"error",problem:"rate_limited",instruction:"en litres"});
    expect(JSON.stringify(desk.get(site.id))).not.toContain("not-for-display");
  });
  it("sends only the selected value, instruction, signal and original route",async()=>{
    const request=vi.fn(proposal);
    const desk=new FieldDesk(request);
    const row=desk.open(field,site)!;
    await desk.ask(row,site,field,"en litres");
    expect(request).toHaveBeenCalledWith({value:"21 mL",instruction:"en litres",route,signal:expect.any(AbortSignal)});
  });
});

describe("a pending field owns an in-memory editor, not just a reply", () => {
  const key = { slot: "line", stamp: "version 4" };
  const draft = { ...key, values: ["neighbour not to send", "21"], index: 1 };
  const edit = { ...field, value:"21", draft };
  it("distinguishes unsaved writing from merely putting focus in a field",()=>{
    const desk = new FieldDesk(proposal);
    const full = { ...edit, baseline:["A","21"] };
    const clean = { ...full, draft:{...draft,values:full.baseline} };
    desk.claim(clean,site);
    expect(desk.unsaved(site.id)).toBe(false);
    desk.claim(full,site);
    desk.release(full);
    expect(desk.unsaved(site.id)).toBe(true);
    expect(desk.unsaved("room-b")).toBe(false);
    expect(desk.unsaved()).toBe(true);
    expect(desk.resume(site,key)?.values).toEqual(draft.values);
    desk.claim(clean,site);
    expect(desk.unsaved()).toBe(false);
    desk.claim(full,site);
    desk.discard(site.id,key);
    expect(desk.unsaved()).toBe(false);
  });
  it("warns on pending or unconfirmed results, never on empty review and never after dismissal",async()=>{
    const desk=new FieldDesk(proposal);
    desk.open(edit,site);
    expect(desk.unsaved(site.id)).toBe(false);
    const ticket=desk.get(site.id)!;
    desk.writeInstruction(ticket,"litres");
    expect(desk.unsaved()).toBe(true);
    await desk.ask(desk.get(site.id)!,site,edit,"litres");
    expect(desk.unsaved()).toBe(true);
    desk.close(desk.get(site.id)!);
    expect(desk.unsaved()).toBe(false);
    const again=desk.open(edit,site)!;
    await desk.ask(again,site,edit,"litres");
    desk.insert(desk.get(site.id)!,site,edit);
    expect(desk.unsaved()).toBe(true);
    desk.keepOwners(new Set());
    expect(desk.unsaved()).toBe(false);
  });
  it("restores only for the same workspace, actual revision and exact row", () => {
    const desk = new FieldDesk(proposal);
    desk.open(edit, site);
    desk.release(edit);
    expect(desk.resume(site, key)).toEqual(draft);
    for (const owner of [{ ...site, id: "room-b" }, { ...site, code: "other" }, { ...site, patchCount: 4 }, { ...site, writable: false }]) {
      expect(desk.resume(owner, key)).toBeUndefined();
    }
    expect(desk.resume(site, { ...key, slot:"another" })).toBeUndefined();
    expect(desk.resume(site, { ...key, stamp:"version 5" })).toBeUndefined();
    desk.keepOwners(new Set(["room-b"]));
    expect(desk.resume(site,key)).toBeUndefined();
  });
  it("keeps the neighbour in RAM, even after insertion, never in the request", async () => {
    const request = vi.fn(proposal);
    const desk = new FieldDesk(request);
    const slip = desk.open(edit, site)!;
    const pending = desk.ask(slip, site, edit, "litres");
    const other = { ...field, address:"line/a", draft:{ ...draft, index:0, values:["new private text","21"] } };
    desk.claim(other);
    await pending;
    expect(desk.resume(site,key)).toEqual({ ...draft, values:["new private text","21"] });
    expect(JSON.stringify(request.mock.calls)).not.toMatch(/private|neighbour|version 4/);
    const ready = desk.get(site.id)!;
    expect(desk.insert(ready,site,edit)).toBe(true);
    expect(desk.resume(site,key)?.values).toEqual(["new private text","0,021 L"]);
    desk.discard(site.id,key);
    expect(desk.resume(site,key)).toBeUndefined();
  });
  it("discards on explicit cancellation, not on navigation to a look-alike", async () => {
    const desk = new FieldDesk(proposal);
    const pending = desk.ask(desk.open(edit,site)!, site, edit, "litres");
    desk.claim({ ...edit, id:"room-b", draft:{ ...draft, values:["other","21"] } });
    desk.discard("room-b", key);
    desk.discard(site.id, { ...key, stamp:"another" });
    expect(desk.resume(site,key)).toEqual(draft);
    desk.discard(site.id,key);
    await pending;
    expect(desk.get(site.id)).toBeUndefined();
    expect(desk.resume(site,key)).toBeUndefined();
  });
});

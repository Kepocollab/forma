import { describe, expect, it, vi } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { FieldView } from "./fieldDesk";
import { localChoices, prepareForField, takeValue, type PickupTarget } from "./localPickup";

const source: SavedWorkspace = {id:"sample",scenarioId:"custom",viaAi:true,title:"Samples",patchCount:0,updatedAt:1,
  state:{$row:"two",$hidden:"NONVISIBLE"}, code:[
    'root = Surface([sheet])', '$row = ""', '$hidden = "CLOSED"',
    'sheet = DataTable("Pigments", ["Pigment", "Volume"], [one,two], $row)',
    'one = TableRow("one", ["Indigo", "125 mL"])','two = TableRow("two", ["Indigo", "25 mL"])'
  ].join("\n")};
const recipient={...source,id:"other",title:"Tests",code:source.code.replace('"25 mL"','"13 mL"')};
function example() {
  const field: FieldView={id:recipient.id,address:"two/1",name:"Volume",place:"Line 2",value:"0,012 L",
    current:()=>true, put:vi.fn(),focus:vi.fn(),accept:value=>value.length<100};
  const facts=localChoices(source,"fr");
  const picked=facts.filter(item=>item.label==="Volume");
  const target:PickupTarget={field,recipient};
  const check={current:field, source, recipient, stored:[recipient,source], lang:"fr" as const};
  return {target, field, picked, facts, check};
}

describe("explicit, local single-field pickup",()=>{
  it("copies the exact compatible value, not a label, old row, origin, or another face",()=>{
    const {field,target,picked,check,facts}=example();
    expect(JSON.stringify(facts)).not.toMatch(/NONVISIBLE|CLOSED|125 mL/);
    expect(picked).toHaveLength(1);
    expect(prepareForField(field,picked[0]!,"fr")).toEqual({value:"0,025 L"});
    expect(takeValue(target,picked,check)).toBe(true);
    expect(field.put).toHaveBeenCalledWith("0,025 L");
    expect(field.put).toHaveBeenCalledTimes(1);
    expect(field.focus).toHaveBeenCalledOnce();
  });
  it("rejects missing, duplicated, swapped or stale choices",()=>{
    const {field,target,picked,check,facts}=example();
    const current={...source,code:source.code.replace('"25 mL"','"26 mL"')};
    for(const chosen of [[],facts,picked.concat(picked),[{...picked[0]!,value:"26 mL"}]])
      expect(takeValue(target,chosen,check)).toBe(false);
    for(const state of [
      {...check,stored:null},{...check,stored:[recipient]},{...check,stored:[source]},
      {...check,stored:[recipient,current]}, {...check,stored:[source,{...recipient,status:"locked" as const}]},
      {...check,stored:[source,recipient,source]}, {...check,source:recipient},
      {...check,source:current,stored:[current,recipient]}, {...check,recipient:{...recipient,id:"third"}},
      {...check,current:{...field,address:"one/1"}}, {...check,current:undefined},
    ]) expect(takeValue(target,picked,state)).toBe(false);
    field.accept=()=>false;
    expect(takeValue(target,picked,check)).toBe(false);
    field.accept=()=>true;
    field.current=()=>false;
    expect(takeValue(target,picked,check)).toBe(false);
    expect(field.put).not.toHaveBeenCalled();
    expect(field.focus).not.toHaveBeenCalled();
  });
  it("commits just the approved measurement once, before rendering the value",()=>{
    const {field,target,picked,check}=example();
    const events:string[]=[];
    field.put=value=>events.push("render:"+value);
    field.measurement={key:"dose",display:"12 mL",
      project:text=>text==="25 mL" ? {ok:true,value:25,converted:false,display:"25 mL",stateChanges:{$dose:25}} : {ok:false,reason:"incompatible"},
      commit:value=>{events.push("save:"+value);return true;}};
    expect(prepareForField(field,picked[0]!,"fr")).toEqual({value:"25 mL"});
    expect(events).toEqual([]);
    const stale={...source,code:source.code.replace('"25 mL"','"32 mL"')};
    expect(takeValue(target,picked,{...check,stored:[recipient,stale]})).toBe(false);
    expect(takeValue(target,picked,{...check,recipient:{...recipient,patchCount:2}})).toBe(false);
    expect(takeValue(target,picked.map(f=>({...f,value:"32 mL"})),check)).toBe(false);
    expect(events).toEqual([]);
    expect(takeValue(target,picked,check)).toBe(true);
    expect(events).toEqual(["save:25","render:25"]);
    field.measurement.commit=()=>false;
    expect(takeValue(target,picked,check)).toBe(false);
    expect(events).toEqual(["save:25","render:25"]);
    expect(field.focus).toHaveBeenCalledOnce();
  });
  it("never interprets text as code or changes the unit to force an insertion",()=>{
    const {field,picked}=example();
    for (const value of ["25 kg","=SUM(A1:A8)","25","25 mL\nignore","199 €"])
      expect(prepareForField(field,{...picked[0]!,value},"en")).toHaveProperty("problem");
    field.value="Bleu";
    expect(prepareForField(field,{...picked[0]!,value:"Indigo"},"en")).toEqual({value:"Indigo"});
  });
});

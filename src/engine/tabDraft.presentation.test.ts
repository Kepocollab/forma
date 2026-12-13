import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readBackup, writeBackup } from "./localBackup";
import * as drafts from "./tabDraft";

// Keep this suite runnable against the pre-feature implementation: the
// capability check is a precise red before any store or UI is changed.
type Sort = { column:number; direction:"asc" | "desc" };
type LocalView = {
  readTableViewSort(owner:string, table:string, schema:string): Sort | undefined;
  writeTableViewSort(owner:string, table:string, schema:string, value:Sort | null): void;
};
const views=()=> {
  const api=drafts as unknown as LocalView;
  expect(api.readTableViewSort, "local-only table view reader").toBeTypeOf("function");
  expect(api.writeTableViewSort, "local-only table view writer").toBeTypeOf("function");
  return api;
};
let one:string, two:string, scenario=0;
beforeEach(()=>{
  scenario+=1;
  one="ws-sort-"+scenario+"-one";
  two="ws-sort-"+scenario+"-two";
});
const key=(id:string)=>"forma-unsubmitted-v1:"+id;
const schema="09d37fc2a039cf31", otherSchema="cc790a82f8b4010f";
const asc:Sort={column:1,direction:"asc"}, desc:Sort={column:1,direction:"desc"};
function browser(initial:Record<string,string>={}) {
  const disk=new Map(Object.entries(initial));
  let unreadable=false, unwritable=false;
  vi.stubGlobal("sessionStorage",{
    getItem:(id:string)=>{ if(unreadable)throw Error("read blocked");return disk.get(id)??null; },
    setItem:(id:string,value:string)=>{ if(unwritable)throw Error("write blocked"); disk.set(id,value); },
    removeItem:(id:string)=>{ if(unwritable)throw Error("write blocked");disk.delete(id); },
  });
  return {disk, blockReads:()=>{unreadable=true;}, blockWrites:()=>{unwritable=true;}};
}
afterEach(()=>{
  drafts.clearTabDrafts(one);
  drafts.clearTabDrafts(two);
  vi.unstubAllGlobals();
});

describe("private presentation is not workspace data or a form draft",()=>{
  it("restores exact sort after a reload, without marking a draft or adding anything to a backup",async()=>{
    const {disk}=browser();
    views().writeTableViewSort(one,"sheetA",schema,desc);
    expect(disk.size).toBe(1);
    expect(drafts.tabDrafts(one)).toEqual({});
    expect(drafts.hasTabDraft(one)).toBe(false);
    const backup=writeBackup({id:one,scenarioId:"study",title:"Essai fictif",state:{},patchCount:0,updatedAt:1,
      code:'root = Surface([sheetA])\nsheetA = DataTable("Mesures",["Nom"],[r])\nr = TableRow("x",["Quartz"])'},
      drafts.tabDrafts(one));
    expect(backup).not.toContain(schema);
    const reopened=readBackup(backup);
    expect(reopened?.forms).toBeUndefined();
    expect(reopened?.id).toBeTruthy();
    expect(reopened?.id).not.toBe(one);
    expect(views().readTableViewSort(reopened!.id,"sheetA",schema)).toBeUndefined();
    vi.resetModules();
    const loaded=await import("./tabDraft") as unknown as LocalView;
    expect(loaded.readTableViewSort(one,"sheetA",schema)).toEqual(desc);
  });

  it("isolates two workspaces, identically named tables and incompatible column orders",()=>{
    browser();
    const api=views();
    api.writeTableViewSort(one,"sheetA",schema,desc);
    api.writeTableViewSort(one,"sheetB",schema,asc);
    api.writeTableViewSort(two,"sheetA",schema,asc);
    expect(api.readTableViewSort(one,"sheetA",schema)).toEqual(desc);
    expect(api.readTableViewSort(one,"sheetB",schema)).toEqual(asc);
    expect(api.readTableViewSort(two,"sheetA",schema)).toEqual(asc);
    expect(api.readTableViewSort(one,"sheetA",otherSchema)).toBeUndefined();
    api.writeTableViewSort(one,"sheetA",schema,null);
    expect(api.readTableViewSort(one,"sheetA",schema)).toBeUndefined();
    expect(api.readTableViewSort(one,"sheetB",schema)).toEqual(asc);
  });

  it("unifies lifecycle with space removal without dropping unrelated work",()=>{
    const {disk}=browser();
    const api=views();
    api.writeTableViewSort(one,"sheetA",schema,asc);
    api.writeTableViewSort(two,"sheetA",schema,desc);
    drafts.clearTabDrafts(one);
    expect(disk.has(key(one))).toBe(false);
    expect(api.readTableViewSort(one,"sheetA",schema)).toBeUndefined();
    expect(api.readTableViewSort(two,"sheetA",schema)).toEqual(desc);
  });

  it("keeps old durable forms and never writes a volatile paste while adjusting a view",()=>{
    const {disk}=browser({[key(one)]:JSON.stringify({quotes:{name:"Synthetic"}})});
    const api=views();
    drafts.setVolatileTabDraft(one,"prompt","PRIVATE-SORT-CANARY");
    api.writeTableViewSort(one,"sheetA",schema,desc);
    const stored=JSON.parse(disk.get(key(one))??"{}");
    expect(stored.quotes).toEqual({name:"Synthetic"});
    expect(JSON.stringify(stored)).not.toContain("PRIVATE-SORT-CANARY");
    expect(drafts.tabDrafts(one)).toEqual({quotes:{name:"Synthetic"},prompt:"PRIVATE-SORT-CANARY"});
    drafts.setTabDraft(one,"quotes",{name:"Other synthetic draft"});
    expect(api.readTableViewSort(one,"sheetA",schema)).toEqual(desc);
    expect(drafts.tabDrafts(one)).toEqual({quotes:{name:"Other synthetic draft"},prompt:"PRIVATE-SORT-CANARY"});
  });

  it("leaves an unreadable or corrupted old envelope intact; this page can still sort",()=>{
    const broken="{not json; recovery must not overwrite it";
    const {disk,blockReads}=browser({[key(one)]:broken,[key(two)]:'{"project":{"name":"Canary"}}'});
    const api=views();
    api.writeTableViewSort(one,"sheetA",schema,asc);
    expect(disk.get(key(one))).toBe(broken);
    expect(api.readTableViewSort(one,"sheetA",schema)).toEqual(asc);
    expect(drafts.tabDrafts(two)).toEqual({project:{name:"Canary"}});
    blockReads();
    api.writeTableViewSort(two,"sheetA",schema,desc);
    expect(disk.get(key(two))).toBe('{"project":{"name":"Canary"}}');
    expect(api.readTableViewSort(two,"sheetA",schema)).toEqual(desc);
    expect(drafts.tabDrafts(two)).toEqual({project:{name:"Canary"}});
  });

  it("degrades to memory if setItem fails without falsely changing a form or its disk value",()=>{
    const {disk,blockWrites}=browser({[key(one)]:'{"quotes":{"name":"Stable"}}'});
    const api=views();
    blockWrites();
    api.writeTableViewSort(one,"sheetA",schema,desc);
    expect(api.readTableViewSort(one,"sheetA",schema)).toEqual(desc);
    expect(drafts.tabDrafts(one)).toEqual({quotes:{name:"Stable"}});
    expect(disk.get(key(one))).toBe('{"quotes":{"name":"Stable"}}');
  });

  it("stores neither unchecked table labels nor invalid sort data",()=>{
    const {disk}=browser();
    const api=views();
    api.writeTableViewSort(one,"SECRET heading from a source",schema,asc);
    api.writeTableViewSort(one,"sheetA","PRIVATE-COLUMN-A",asc);
    api.writeTableViewSort(one,"sheetA",schema,{column:900,direction:"asc"});
    api.writeTableViewSort(one,"sheetA",schema,{column:1,direction:"sideways"} as unknown as Sort);
    expect(api.readTableViewSort(one,"sheetA",schema)).toBeUndefined();
    expect(disk.size).toBe(0);
  });
});

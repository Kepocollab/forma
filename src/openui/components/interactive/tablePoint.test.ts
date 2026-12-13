import { afterEach, describe, expect, it, vi } from "vitest";
import { clearTabDrafts, hasTabDraft, readTabView, writeTabView } from "@/engine/tabDraft";
import { readTablePoint, saveTablePoint } from "./tablePoint";

const owner="room_A", table="secret_table";
const columns=["client privé","Prix sensible","Observations"];
const first={id:"secret-owner",statement:"secretRow"};
const current={owner,table,columns};
afterEach(()=>{clearTabDrafts(owner);vi.unstubAllGlobals();});

describe("le signet du tableau reste un repère de cet onglet",()=>{
  it("ne recopie ni le nom de la ligne, ni le libellé, ni le symbole",async()=>{
    let disk="";
    vi.stubGlobal("sessionStorage",{getItem:()=>disk||null,setItem:(_:string,v:string)=>{disk=v;},removeItem:()=>{disk="";}});
    expect(saveTablePoint(current,first,1)).toBe(true);
    expect(readTablePoint(current, first)).toBe(1);
    expect(hasTabDraft(owner)).toBe(false);
    expect(disk).toContain("table-point");
    for(const word of [...columns,first.id,first.statement,table]) expect(disk).not.toContain(word);
    vi.resetModules();
    const again=await import("./tablePoint");
    expect(again.readTablePoint(current,first)).toBe(1);
  });
  it("conserve la bonne ligne et le bon schéma, ou ne désigne rien",()=>{
    expect(saveTablePoint(current,first,2)).toBe(true);
    expect(readTablePoint(current,{...first,id:"other"})).toBeUndefined();
    expect(readTablePoint(current,{...first,statement:"other"})).toBeUndefined();
    expect(readTablePoint({...current,columns:[...columns].reverse()},first)).toBeUndefined();
    expect(readTablePoint({...current,owner:"room_B"},first)).toBeUndefined();
    expect(readTablePoint({...current,table:"another"},first)).toBeUndefined();
    expect(saveTablePoint(current,first,3)).toBe(false);
    expect(saveTablePoint({...current,columns:["p","p"]},first,1)).toBe(false);
    expect(saveTablePoint({...current,readOnly:true},first,0)).toBe(false);
    expect(saveTablePoint(current,{...first,statement:undefined},1)).toBe(false);
    expect(readTablePoint(current,first)).toBe(2);
    const previous = readTabView(owner,"table-point",table)!;
    writeTabView(owner,"table-point",table,{...previous,column:52});
    expect(readTablePoint(current,first)).toBeUndefined();
  });
});

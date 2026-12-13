import { describe, expect, it } from "vitest";
import { previewOf } from "./homePreview";
import type { SavedWorkspace } from "./workspaceStore";
import { requestTableLine, takeTableLine } from "@/components/studio/tableLine";

const src = [
  'root = Surface([inventory])',
  '$current = ""',
  'inventory = DataTable("En stock", ["Pigment", "Volume"], [r1,r2,r3,r4,r5], $current)',
  ...["AB", "AB", "CD", "EF", "GH"].map((ink,i)=>'r'+(i+1)+' = TableRow("k'+i+'", ["'+ink+'", "'+(i+1)+' ml"])'),
].join("\n");

function data(key:string, code=src): SavedWorkspace {
  return { id:"a",title:"Studio",scenarioId:"custom",code,state:{$current:key},patchCount:0,updatedAt:10 };
}

describe("Returning to a table", () => {
  it("separates namesakes, reads the value now, and fits the correct window of rows", () => {
    const card=previewOf(data("k1",src.replace("2 ml","71 ml")),"fr");
    expect(card).toMatchObject({tool:"table",primary:"AB",secondary:"Reprendre à la ligne 2 sur 5",
      chart:{type:"sheet",target:"inventory",key:"k1",lines:[
        {index:1,name:"AB",value:"1 ml",chosen:false}, {index:2,name:"AB",value:"71 ml",chosen:true},
        {index:3,name:"CD",value:"3 ml",chosen:false}]}});
    expect(previewOf(data("k4"),"en").chart).toMatchObject({key:"k4",lines:[{index:3},{index:4},{index:5}]});
  });

  it("never guesses a line, reads hidden rows or lets an orphaned field take over", () => {
    for (const key of ["", "k0-broken"]) {
      const card=previewOf(data(key,src+'\nextra = TableRow("k0-broken",["PRIVATE","SECRET"])'),"en");
      expect(card).toMatchObject({primary:"5 rows",chart:{type:"sheet",key:""}});
      expect(JSON.stringify(card)).not.toContain("SECRET");
    }
    expect(previewOf(data("k0",src.replace('["AB", "1 ml"]','["AB", $amount]')),"fr").chart).toBeUndefined();
    expect(previewOf(data("k0",src.replace('"k1"','"k0"')),"fr").chart).toBeUndefined();
  });

  it("does not imply a source fact, amount or editable current row from a computed or ambiguous table", () => {
    expect(previewOf(data("k0",src.replace("r1,r2", "r1,r1")),"fr").chart).toBeUndefined();
    expect(previewOf(data("k0",src.replace("Surface([inventory])", "Surface([])")),"en").chart).toBeUndefined();
    expect(previewOf(data("k0",src.replace('["AB", "1 ml"]','["AB", "1 ml"],"pending"')),"en").chart).toBeUndefined();
  });

  it("uses a one-shot target, scoped to a workspace, declaration and saved row", () => {
    requestTableLine("a","inventory","k1");
    expect(takeTableLine("b","inventory","k1")).toBe(false);
    expect(takeTableLine("a","another","k1")).toBe(false);
    expect(takeTableLine("a","inventory","k0")).toBe(false);
    expect(takeTableLine("a","inventory","k1")).toBe(true);
    expect(takeTableLine("a","inventory","k1")).toBe(false);
    requestTableLine("a","inventory","k0");
    requestTableLine("b");
    expect(takeTableLine("a","inventory","k0")).toBe(false);
  });
});

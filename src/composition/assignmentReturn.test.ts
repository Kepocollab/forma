import { describe, expect, it } from "vitest";
import { previewOf } from "@/engine/homePreview";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { requestPlacement, takePlacement } from "./assignmentReturn";

const spec={
  lang:"fr",title:"Atelier",limit:0,
  groups:[{id:"a",name:"Sec",cap:2},{id:"b",name:"Humide",cap:2}],
  people:[{id:"1",name:"80 g"},{id:"2",name:"80 g"},{id:"3",name:"90 g"}],
  fields:[{id:"f",name:"Épreuve"}],rules:[],
};
const code=['root = Surface([tray])','$places = ""','tray = AssignmentBoard('+JSON.stringify(JSON.stringify(spec))+', $places)'].join("\n");
const ws:SavedWorkspace={id:"ws-a",scenarioId:"live",title:"Impression",updatedAt:1,patchCount:0,code,state:{}};
const placed={slots:{"1":"a","2":"a","3":"b"},extra:[],values:{"1":{"f":"Privé"}}};
const sample=(raw=JSON.stringify(placed), extra:Partial<SavedWorkspace>={})=>{
  const card=previewOf({...ws,state:{$places:raw},...extra},"fr");
  if (card.chart?.type!=="placement") throw new Error("missing placement chart");
  return card.chart;
};

describe("a real way back to the placement",()=>{
  it("draws actual empty seats, not a coloured placeholder",()=>{
    const chart=sample("");
    expect(chart.groups).toEqual([{name:"Sec",size:2,used:0},{name:"Humide",size:2,used:0}]);
    expect(chart.next).toMatchObject({person:"1",label:"80 g · 1"});
    expect(chart.next?.field).toBeUndefined();
  });
  it("chooses an unanswered field on the right ticket without revealing responses",()=>{
    const chart=sample();
    expect(chart.next).toMatchObject({person:"2",label:"80 g · 2",field:"f",fieldName:"Épreuve"});
    expect(chart.groups.map(g=>g.used)).toEqual([2,1]);
    expect(JSON.stringify(chart)).not.toContain("Privé");
    const done={...placed,values:{"1":{f:"A"},"2":{f:"B"},"3":{f:"C"}}};
    expect(sample(JSON.stringify(done)).next).toBeUndefined();
  });
  it("keeps locked, ambiguous, unreadable and orphaned state from promising an edit",()=>{
    expect(sample(undefined,{status:"locked"}).next).toBeUndefined();
    expect(sample(undefined,{code:code.replace("[tray]","[tray,tray]")}).next).toBeUndefined();
    for (const invalid of ["broken",JSON.stringify({...placed,slots:{"2":"removed"}})]) {
      const issue=previewOf({...ws,state:{$places:invalid}},"fr");
      expect(issue.primary).toContain("vérifier");
      expect(issue.chart).toBeUndefined();
    }
  });
  it("a navigation request is one use, never resolved from the name alone",()=>{
    const chart=sample();
    requestPlacement(ws.id,chart);
    expect(takePlacement("other",chart.target,chart.next)).toBe(false);
    expect(takePlacement(ws.id,"other",chart.next)).toBe(false);
    expect(takePlacement(ws.id,chart.target,{...chart.next!,person:"3"})).toBe(false);
    requestPlacement(ws.id,chart);
    expect(takePlacement(ws.id,chart.target,chart.next)).toBe(true);
    expect(takePlacement(ws.id,chart.target,chart.next)).toBe(false);
  });
});

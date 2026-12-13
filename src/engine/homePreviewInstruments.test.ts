import { describe, expect, it } from "vitest";
import { previewOf } from "./homePreview";
import { instrument } from "./homePreviewInstruments";
import { readRefineProgram } from "./refineLists";
import { clearTabDrafts, writeTableViewSort } from "./tabDraft";
import { tableSchema } from "@/openui/components/interactive/tableSort";
import type { SavedWorkspace } from "./workspaceStore";
import { requestPinnedInstrument, takePinRequest } from "@/components/studio/pinnedInstrument";

const source = [
  'root = Surface([lead, room, funds])',
  '$layout = "{}"', '$moves = "{}"', '$days = 7', '$ticks = "{}"',
  'room = SpatialBoard("Atelier", 8, 6, [{id:"p", label:"Pièce", w:null, h:null, kind:"object"}], $layout, "fr")',
  'funds = EnvelopeBoard("Budget", [{id:"x", label:"Pièce", amount:202.5, group:"À faire"}], ["À faire","Payé"], "€", $moves, "fr", 900)',
  'lead = DayMeasure("Délai", $days, 30, "fr", [{id:"r", label:"Réception", daysBefore:4}], $ticks)',
].join("\n");
function workspace(code=source, state:SavedWorkspace["state"]={}):SavedWorkspace {
  return {id:"ws-a",scenarioId:"synthetic",title:"Atelier",updatedAt:1,patchCount:0,code,state};
}

describe("Coming home to an instrument", () => {
  it("shows the plan alone and the actual budget only when that tool is pinned, independent of source order", () => {
    const ws=workspace(source,{
      $layout:JSON.stringify({selected:"p",pieces:{p:{x:6,y:1.5,placed:true,w:2,h:1,name:"Buste"}}}),
      $moves:JSON.stringify({amounts:{x:250}}),
    });
    const card=previewOf(ws,"fr");
    expect(card.primary).toBe("1/1 en place");
    expect(card.tool).toBe("room");
    expect(card.secondary).toBe("Sélection : Buste");
    expect(JSON.stringify(card)).not.toContain("650");
    const budget=previewOf(ws,"fr",undefined,"funds");
    expect(budget.tool).toBe("budget");
    expect(budget.primary).toMatch(/650\s+€ disponibles/);
    expect(budget.secondary).toBe("1 enveloppe");
    expect(JSON.stringify(budget)).not.toContain("Buste");
    expect(card.chart).toMatchObject({type:"spatial",marks:[{x:.75,y:.25,placed:true,active:true}]});
    expect(previewOf({...ws,code:ws.code.replace("lead, room, funds","funds, lead, room")},"fr")).toEqual(card);
    expect(card.dayEdit).toBeUndefined();
  });

  it("suggests only an unplaced object that really exists and does not call an unrecorded first object recent", () => {
    const first=previewOf(workspace(source),"fr");
    expect(first.secondary).toBe("À placer : Pièce");
    expect(first.chart).toMatchObject({type:"spatial",marks:[{placed:false,active:true}]});
    const saved=workspace(source,{$layout:JSON.stringify({pieces:{p:{x:2,y:3,placed:true,name:"Réserve"}}})});
    expect(previewOf(saved,"en").secondary).toBe("8 × 6 m");
    expect(previewOf({...workspace(source),status:"locked"},"en").secondary).toBe("Pièce");
  });

  it("keeps the pin across reordering but never edits a removed or locked section", () => {
    const ws=workspace(source.replace("lead, room, funds","funds, room, lead"),{$days:3});
    const card=previewOf(ws,"fr",undefined,"lead");
    expect(card.dayEdit).toEqual({field:"$days",value:3,max:30});
    expect(card.primary).toBe("3 j");
    expect(card.secondary).toBe("Réception : 1 j de retard");
    const done = {...ws,state:{$days:3,$ticks:JSON.stringify({r:true})}};
    expect(previewOf(done,"fr",undefined,"lead").secondary).toBe("Tout est terminé");
    expect(previewOf({...ws,state:{$days:4}},"fr",undefined,"lead").secondary).toBe("Aucune étape en retard");
    expect(previewOf({...ws,status:"locked"},"fr",undefined,"lead").dayEdit).toBeUndefined();
    const removed=previewOf({...ws,code:ws.code.replace(", lead]","]")},"fr",undefined,"lead");
    expect(removed.pin).toBeUndefined();
    expect(removed.dayEdit).toBeUndefined();
    expect(removed.chart?.type).toBe("spatial");
  });

  it("distinguishes an unknown amount, an edited zero, and an overrun", () => {
    const program=readRefineProgram(source);
    const funds=(x:number|null) => instrument("funds",program,workspace(source,{$moves:JSON.stringify({amounts:{x}})}),true);
    expect(funds(null)?.remainingCents).toBeNull();
    expect(funds(0)?.remainingCents).toBe(90000);
    expect(funds(901.5)?.remainingCents).toBe(-150);
    expect(funds(901.5)?.primary).toContain("hors budget");
  });

  it("shows a real missed question without revealing its answer", () => {
    const ws=workspace([
      "root = Surface([review])", '$deck = "{}"',
      'review = ReviewDeck("Encre",[{question:"A", answer:"Alfa"},{question:"B", answer:"Bravo"}], $deck, "en")',
    ].join("\n"),{$deck:JSON.stringify({i:0,back:false,known:[0],missed:[1]})});
    const card=previewOf(ws,"en");
    expect(card.review).toEqual({front:"B",back:"Bravo"});
    expect(card.primary).toBe("1 to review");
    expect(card.secondary).not.toContain("Bravo");
  });

  it("matches the full 40-card limit and does not count a learned item twice", () => {
    const cards=Array.from({length:40},(_,i)=>({question:"Question "+i,answer:"Answer "+i}));
    const ws=workspace('root = Surface([deck])\n$state = "{}"\ndeck = ReviewDeck("Encre",'+JSON.stringify(cards)+', $state, "fr")',
      {$state:JSON.stringify({i:0,back:false,known:[0],missed:[0,38,38]})});
    const card=previewOf(ws,"fr");
    expect(card.review?.front).toBe("Question 38");
    expect(card.primary).toBe("1 à revoir");
  });
  it("targets a named section in one workspace only, and only on its next opening", () => {
    requestPinnedInstrument("ws-a","lead");
    expect(takePinRequest("ws-b","lead")).toBe(false);
    expect(takePinRequest("ws-a","funds")).toBe(false);
    expect(takePinRequest("ws-a","lead")).toBe(true);
    expect(takePinRequest("ws-a","lead")).toBe(false);
  });
});

describe("Returning to a sorted table",()=>{
  it("counts the selected row in the actual remembered order, without reordering the program",()=>{
    const ws=workspace([
      'root = Surface([measures])', '$pick = ""',
      'measures = DataTable("Fictive", ["Nom", "Atténuation (dB)"], [wool,paper,cork], $pick)',
      'wool = TableRow("wool", ["Wool","24"])',
      'paper = TableRow("paper", ["Paper","7"])',
      'cork = TableRow("cork", ["Cork","16"])',
    ].join("\n"),{$pick:"cork"});
    const code=ws.code;
    try {
      expect(previewOf(ws,"fr").secondary).toBe("Reprendre à la ligne 3 sur 3");
      writeTableViewSort(ws.id,"measures",tableSchema(["Nom","Atténuation (dB)"]),{column:1,direction:"desc"});
      const result=previewOf(ws,"fr");
      expect(result.secondary).toBe("Reprendre à la ligne 2 sur 3");
      expect(result.chart).toMatchObject({type:"sheet",key:"cork",lines:[
        {index:1,name:"Wool",chosen:false},{index:2,name:"Cork",chosen:true},{index:3,name:"Paper",chosen:false},
      ]});
      expect(previewOf({...ws, id:"another-space"},"fr").secondary).toBe("Reprendre à la ligne 3 sur 3");
      expect(ws.code).toBe(code);
    } finally { clearTabDrafts(ws.id); }
  });
});

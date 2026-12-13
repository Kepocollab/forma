import { describe, expect, it } from "vitest";
import { previewOf } from "./homePreview";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";
import type { SavedWorkspace } from "./workspaceStore";
import { boardKey } from "./instrumentOwnership";
import { requestPinnedInstrument, takePinRequest } from "@/components/studio/pinnedInstrument";

const title="Préparation de l’atelier";
const list=[
  'root = Surface([header, tasks])','header = SurfaceHeader("Atelier")',
  'tasks = ChecklistBoard("Préparation de l’atelier", [loom])',
  'loom = CheckItem("loom", "Set up", $done)','$done = true',
].join("\n");
const timeline=[
  'root = Surface([steps])',
  'steps = TimelineBoard("Atelier", $phase, [yarn, dye])','$phase = "Tissage"',
  'yarn = TimelineItem("a", "Tissage", "Préparer", "8:00", $a)',
  'dye = TimelineItem("b", "Teinture", "Teindre", "11:00", $b)',
  '$a = false','$b = false',
].join("\n");
const here=boardKey("ChecklistBoard","tasks");
const addition={customItems:[{id:"my-thread",label:"CANARY-WOOL",checked:false}],renamed:{loom:"CANARY-NEW-NAME"}};
const later={customItems:[{id:"mine",title:"CANARY-SHADE",phase:"Teinture",done:false}],renamed:{}};
const sample=(code=list,state:Record<string,unknown>={[here]:addition}):SavedWorkspace=>({
  id:"sample",scenarioId:"live",title,code,state,patchCount:0,updatedAt:4,note:"CANARY-NOTE",
});

describe("a truthful count without exposing rows or pretending to change them",()=>{
  it("counts a local addition and the generated default, from the actual owner",()=>{
    const card=previewOf(sample(),"fr");
    expect(card).toMatchObject({primary:"1 tâche restante",tool:"checklist",progress:{target:"tasks",done:1,total:2}});
    expect(card.chart).toBeUndefined();
    const { note: _note, ...cardWithoutNote } = card;
    expect(JSON.stringify(cardWithoutNote)).not.toMatch(/CANARY|Set up/u);
    expect(deriveWorkspaceVerdict(sample())).toMatchObject({pill:"1/2 done",numericValue:1});
    expect(previewOf(sample(),"en").primary).toBe("1 task left");
  });
  it("bookmarks only the actual next entry and its two neighbours, with no labels",()=>{
    const extras=Array.from({length:24},(_,i)=>({id:"entry-"+i,label:"CANARY-"+i,checked:i!==14 && i!==16}));
    const card=previewOf(sample(list,{[here]:{customItems:extras}}),"fr");
    expect(card.progress?.leaves).toEqual([
      {rank:15,done:true},{rank:16,done:false},{rank:17,done:true},
    ]);
    const { note: _note, ...cardWithoutNote } = card;
    expect(JSON.stringify(cardWithoutNote)).not.toContain("CANARY");
    expect(previewOf(sample(list,{}),"fr").progress).toEqual({done:1,total:1,leaves:[{rank:1,done:true}]});
    expect(previewOf({...sample(),status:"locked"},"fr").progress?.leaves).toBeUndefined();
    expect(previewOf(sample(timeline,{}),"fr").progress?.leaves).toBeUndefined();
  });
  it("does not promise to take the user directly to a board in a merged or nested group",()=>{
    const nested=list.replace("header, tasks","header, grid")+'\ngrid = SectionGrid("2", [tasks])';
    expect(previewOf(sample(nested),"fr").progress?.target).toBeUndefined();
    expect(previewOf(sample(nested),"fr").progress?.leaves).toBeUndefined();
  });
  it("counts a changed boolean, a checked custom row, its unwrapped value and a unique legacy field",()=>{
    const completed={...addition,customItems:[{...addition.customItems[0],checked:true}]};
    for (const field of [here,"checklist:"+title]) {
      const done=sample(list,{[field]:{value:completed}});
      expect(previewOf(done,"fr")).toMatchObject({primary:"Liste terminée",progress:{done:2,total:2}});
      expect(previewOf(done,"en").primary).toBe("List complete");
      expect(deriveWorkspaceVerdict(done).pill).toBe("2/2 done");
    }
    const undone=sample(list,{[here]:addition,$done:false});
    expect(previewOf(undone,"fr").primary).toBe("2 tâches restantes");
    expect(previewOf(undone,"en").primary).toBe("2 tasks left");
  });
  it("groups multiple boards, gives a pin its own count and never guesses an old title",()=>{
    const together=list.replace("header, tasks","header, tasks, more")+
      '\nmore = ChecklistBoard("Préparation de l’atelier", [weft])\nweft = CheckItem("loom", "Reed", $reed)\n$reed = false';
    const ws=sample(together,{[here]:addition,["checklist:"+title]:addition});
    expect(previewOf(ws,"fr")).toMatchObject({primary:"2 tâches restantes",progress:{done:1,total:3}});
    expect(previewOf(ws,"fr").progress?.leaves).toBeUndefined();
    expect(previewOf(ws,"fr",undefined,"more").progress?.leaves).toEqual([{rank:1,done:false}]);
    expect(previewOf(ws,"fr",undefined,"more")).toMatchObject({primary:"1 tâche restante",progress:{done:0,total:1,target:"more"}});
    expect(previewOf(ws,"fr",undefined,"tasks")).toMatchObject({progress:{done:1,total:2,target:"tasks"}});
    expect(deriveWorkspaceVerdict(ws).pill).toBe("1/3 done");
  });
  it("includes local timeline milestones, even when in a different phase, not dangling declarations",()=>{
    const code=timeline+'\njunk = CheckItem("never", "Dangling", $a)\nunseen = TimelineItem("extra", "Other", "More", "9:00", $a)';
    const state={ [boardKey("TimelineBoard","steps")]:later,$a:true };
    const ws=sample(code,state);
    expect(deriveWorkspaceVerdict(ws).pill).toBe("1/3 done");
    expect(previewOf(ws,"fr")).toMatchObject({primary:"2 étapes restantes",tool:"timeline",progress:{done:1,total:3}});
    expect(previewOf(ws,"en").primary).toBe("2 steps left");
    const { note: _note, ...previewWithoutNote } = previewOf(ws, "en");
    expect(JSON.stringify(previewWithoutNote)).not.toContain("CANARY");
  });
  it("never shows orphan controls, a source directive or a private decision note as an achievement",()=>{
    const ws=sample(list.replace("header, tasks","header"));
    expect(deriveWorkspaceVerdict(ws).pill).toBe("");
    const card=previewOf(ws,"fr");
    expect(card.chart).toBeUndefined();
    const { note: _note, ...cardWithoutNote } = card;
    expect(JSON.stringify(cardWithoutNote)).not.toMatch(/CANARY|1\/1|done/);
  });
  it("has a genuine empty state rather than 'all done' and a title match is not a pin",()=>{
    const ws=sample(list.replace("[loom]","[]"),{});
    expect(previewOf(ws,"fr",undefined,"loom").primary).toBe("Liste vide");
    expect(previewOf(ws,"en").primary).toBe("Empty list");
    expect(previewOf(ws,"fr").pin).toBeUndefined();
  });
  it("retains unrelated instrument priorities unless the list is pinned explicitly",()=>{
    const code=list.replace("header, tasks","header, tasks, cards")+
      '\ncards = ReviewDeck("Connaissances", [{question:"Fibre ?",answer:"Lin"}], $progress, "fr")\n$progress = "{}"';
    const ws=sample(code);
    expect(previewOf(ws,"fr").tool).toBe("review");
    expect(previewOf(ws,"fr",undefined,"tasks").tool).toBe("checklist");
    expect(previewOf({...ws,status:"locked"},"fr",undefined,"tasks").progress?.target).toBeUndefined();
  });
  it("a resumed row is dispatched to one workspace only",()=>{
    requestPinnedInstrument("original","tasks");
    expect(takePinRequest("copy","tasks")).toBe(false);
    expect(takePinRequest("original","sibling")).toBe(false);
    expect(takePinRequest("original","tasks")).toBe(true);
    expect(takePinRequest("original","tasks")).toBe(false);
  });
});

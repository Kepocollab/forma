import { describe, expect, it } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { listWorkspaceFacts } from "./visibleFacts";
import { snapshotFacts } from "./factSelection";
import { refreshFact, reviewFacts, undoFact } from "./factReview";

const sheet = [
  'root = Surface([sheet])', '$line = ""', '$unused = "DO-NOT-COPY"',
  'sheet = DataTable("Test swatches", ["Pigment","Volume"], [one,two], $line)',
  'one = TableRow("one", ["Cerulean","22 mL"])',
  'two = TableRow("two", ["Indigo","25 mL"])',
].join("\n");
const origin:SavedWorkspace={id:"synthetic-library",scenarioId:"custom",title:"Samples",viaAi:true,
  code:sheet,updatedAt:1,patchCount:0,state:{$line:"two",$unused:"HIDDEN"}};
const volume=listWorkspaceFacts(origin,"fr").find(row=>row.label==="Volume")!;
const chosen=snapshotFacts("draft",origin,0,[volume],"fr");
const revised={...origin,code:sheet.replace("25 mL","32 mL"),updatedAt:2,patchCount:1,localOnly:true,note:"PRIVATE NOTE"};

describe("a manually edited row stays local; only the chosen fact is reviewable",()=>{
  it("undo only accepts the exact last update, without restoring another field",()=>{
    const pigment=listWorkspaceFacts(origin,"fr").find(row=>row.label==="Pigment")!;
    const snap=snapshotFacts("draft",origin,0,[volume,pigment],"fr");
    const decision=reviewFacts(snap,revised)[0]!;
    const next=refreshFact(snap,revised,decision)!;
    expect(typeof undoFact).toBe("function");
    expect(undoFact(snap,decision)).toBeUndefined();
    expect(undoFact(next,{...decision})).toBeUndefined();
    const neighbor={...next.excerpts[1]!,selected:false};
    const undone=undoFact({...next,excerpts:[next.excerpts[0]!,neighbor]},decision)!;
    expect(undone.source.rawText).toBe("Volume: 25 mL\nPigment: Indigo");
    expect(undone.excerpts[1]).toBe(neighbor);
    expect(undone.source.version).toBe(next.source.version+1);
    expect(reviewFacts(undone,revised)[0]?.state).toBe("changed");
    expect(undoFact(undone,decision)).toBeUndefined();
    const newer=refreshFact(undone,revised,reviewFacts(undone,revised)[0]!)!;
    expect(undoFact(newer,decision)).toBeUndefined();
  });
  it("a visible changed cell can be taken once without opening the menu to private sources",()=>{
    expect(listWorkspaceFacts(revised,"fr").map(row=>row.label)).toEqual(["Titre"]);
    const review=reviewFacts(chosen,revised);
    expect(review).toEqual([{id:chosen.excerpts[0]!.id,label:"Volume",before:"25 mL",after:"32 mL",state:"changed"}]);
    const copy=refreshFact(chosen,revised,review[0]!)!;
    expect(copy.source.rawText).toBe("Volume: 32 mL");
    expect(JSON.stringify(copy)).not.toMatch(/Cerulean|22 mL|Indigo|HIDDEN|DO-NOT-COPY|PRIVATE NOTE/u);
    expect(reviewFacts(copy,revised)[0]?.state).toBe("same");
    expect(chosen.source.rawText).toBe("Volume: 25 mL");
    expect(refreshFact(copy,revised,review[0]!)).toBeUndefined();
  });
  it.each([
    {...revised,state:{$line:"one"}},
    {...revised,code:revised.code.replace("Indigo","Another pigment")},
    {...revised,code:revised.code.replace("Test swatches","Another study")},
    {...revised,code:revised.code.replace("Volume","Strength")},
    {...revised,code:revised.code.replace("Surface([sheet])","Surface([sheet, hidden])")+'\n$ev = ""\nhidden = EvidenceGrid(["A", "B"], "Comparison", "en", $ev)'},
    {...revised,code:revised.code.replace("Surface([sheet])","Surface([])")},
    {...revised,viaAi:false}, {...revised,patchCount:0},
  ])("does not substitute a different subject or a protected source",workspace=>{
    expect(reviewFacts(chosen,workspace)[0]?.state).toBe("unavailable");
  });
  it("rejects reassignment of the same ID even in a public revision",()=>{
    const other={...origin,code:revised.code.replace("Indigo","Another pigment")};
    expect(reviewFacts(chosen,other)[0]?.state).toBe("unavailable");
  });
});

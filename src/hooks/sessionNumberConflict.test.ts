import { describe, expect, it } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { readNumericReceipt } from "@/openui/components/interactive/numericReceipt";
import { inspectNumber, resolveNumber } from "./sessionNumberConflict";

const program = [
  '$dose = 12', '$batches = 3', 'root = Surface([panel, metrics])',
  'panel = ControlPanel("Réglages", [dose, batches])',
  'dose = SliderControl("volume-input", "Volume", $dose, 0, 100, 1, null, "mL")',
  'batches = SliderControl("batch-input", "Volume", $batches, 1, 9, 1)',
  'metrics = MetricStrip([total, next])',
  'total = MetricTile("Total", @Round($dose * $batches, 0) + " mL")',
  'next = MetricTile("Avec réserve", @Round($dose * $batches + 5, 0) + " mL")',
].join("\n");
const active = Object.freeze({ $dose: 20, $batches: 3, $note: "palette froide" });
const workspace: SavedWorkspace = Object.freeze({
  id: "ws-custom-sample", code: program, title: "Nuancier", scenarioId: "live", patchCount: 0, updatedAt: 20, state: active,
});

const receipt=readNumericReceipt(program,active,"dose")!;
const peer={ ...workspace,state:{...active,$dose:38},updatedAt:31 };
const decision = () => inspectNumber(workspace,[peer],receipt,"34")!;

describe("a direct numeric edit interrupted by a second tab",()=>{
  it("requires the actual other version and changes only one field after approval",()=>{
    const review=decision();
    expect(review).toEqual({incoming:38,mine:34});
    expect(JSON.stringify(review)).not.toMatch(/palette froide|Nuancier|workspace|MetricTile/);
    const next=resolveNumber(review,workspace,[peer])!;
    expect(next.previous).toEqual(peer);
    expect(next.workspace).toEqual({...peer,localOnly:true,state:{...peer.state,$dose:34},patchCount:1,updatedAt:expect.any(Number)});
    expect(peer.state.$dose).toBe(38);
    expect(workspace.state.$dose).toBe(20);
  });
  it("blocks a stale, missing, replaced, duplicated or hidden concurrent edit",()=>{
    const review=decision();
    for (const disk of [null,[],[workspace],[peer,peer],[{...peer,updatedAt:32}],
      [{...peer,patchCount:1}],[{...peer,title:"Other"}],[{...peer,code:peer.code+" "}],
      [{...peer,state:{...peer.state,$dose:23}}],[{...peer,status:"locked" as const}],
      [{...peer,state:{...peer.state,$batches:4}}]]) {
      expect(resolveNumber(review,workspace,disk)).toBeUndefined();
    }
    expect(resolveNumber({...review},workspace,[peer])).toBeUndefined();
    expect(resolveNumber(review,{...workspace,id:"new"},[peer])).toBeUndefined();
    expect(resolveNumber(review,{...workspace,state:{...workspace.state,$dose:29}},[peer])).toBeUndefined();
  });
  it("never offers a destructive shortcut for unknown effects, other data or inaccurate input",()=>{
    for (const value of ["","-3","125","1e2","0.001","0x20","20","38","NaN","Infinity","34 kg"]) {
      expect(inspectNumber(workspace,[peer],receipt,value)).toBeUndefined();
    }
    for (const version of [
      {...peer,state:{...peer.state,$batches:5}},{...peer,title:"Different"},
      {...peer,code:peer.code.replace("+ 5","+ 7")},{...peer,status:"locked" as const},
      {...peer,state:{...peer.state,$note:"different"}},
    ]) expect(inspectNumber(workspace,[version],receipt,"34")).toBeUndefined();
    expect(inspectNumber(workspace,[peer],{...receipt},"34")).toBeUndefined();
  });
});

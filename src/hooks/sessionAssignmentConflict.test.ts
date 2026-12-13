import { describe, expect, it } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { inspectAssignment, resolveAssignment } from "./sessionAssignmentConflict";

const spec = {
  lang:"fr", title:"Tirage", limit:0, fields:[{id:"f",name:"Finition"}],
  people:[{id:"a",name:"80 g"},{id:"b",name:"80 g"}],
  groups:[{id:"x",name:"Matin",cap:1},{id:"y",name:"Soir",cap:1}], rules:[],
};
const code=['root = Surface([tool])','$boxes = ""',
  'tool = AssignmentBoard('+JSON.stringify(JSON.stringify(spec))+', $boxes)'].join("\n");
const state={extra:[],slots:{a:"x",b:"y"},values:{b:{f:"Satin"}}};
const source:SavedWorkspace={
  id:"ws-custom-papier",scenarioId:"live",title:"Tirage",code,patchCount:1,updatedAt:10,localOnly:true,
  state:{$boxes:JSON.stringify(state),$other:"ne pas inclure"},
};
const moved={...state,slots:{a:"y",b:"x"}};
const peer={...source,state:{...source.state,$boxes:JSON.stringify(moved)},updatedAt:30,patchCount:2};
const change={tool:"tool",person:"a",key:"f",before:"",draft:"Mat"};
const start=(other=peer)=>inspectAssignment(source,[other],change);

describe("a second tab moved a ticket during a field edit",()=>{
  it("offers the exact field and keeps every rival placement when I choose my text",()=>{
    const review=start()!;
    expect(review).toMatchObject({incoming:"",mine:"Mat"});
    expect(JSON.stringify(review)).not.toMatch(/Tirage|Satin|papier|80 g|ne pas inclure/);
    const {previous,workspace}=resolveAssignment(review,source,[peer])!;
    expect(previous).toEqual(peer);
    expect(workspace.patchCount).toBe(3);
    expect(workspace.state.$other).toBe("ne pas inclure");
    expect(JSON.parse(String(workspace.state.$boxes))).toEqual({...moved,values:{a:{f:"Mat"},b:{f:"Satin"}}});
    expect(JSON.parse(String(peer.state.$boxes))).toEqual(moved);
  });
  it("compares on identity, not label or index, after a same-field edit",()=>{
    const other={...peer,state:{...peer.state,$boxes:JSON.stringify({...moved,values:{a:{f:"Brillant"},b:{f:"Satin"}}})}};
    const review=start(other)!;
    expect(review).toMatchObject({incoming:"Brillant",mine:"Mat"});
    expect(resolveAssignment(review,source,[peer])).toBeUndefined();
    expect(resolveAssignment(review,source,[{...other,updatedAt:31}])).toBeUndefined();
    expect(resolveAssignment({...review},source,[other])).toBeUndefined();
    expect(resolveAssignment(review,source,[other,other])).toBeUndefined();
    expect(resolveAssignment(review,{...source,id:"bar"},[other])).toBeUndefined();
  });
  it("cannot reuse orphaned rows, bad states, another program, or ambiguous permission",()=>{
    for (const alter of [{tool:"main"},{person:"c"},{key:"z"},{before:"stale"},{draft:""},{draft:"x".repeat(81)}]) {
      expect(inspectAssignment(source,[peer],{...change,...alter})).toBeUndefined();
    }
    for (const disk of [null,[],[peer,peer],[{...peer,code:code+" "}],[{...peer,status:"locked" as const}],
      [{...peer,state:{...peer.state,$boxes:"broken"}}],[{...peer,state:{...peer.state,$boxes:JSON.stringify({...moved,slots:{b:"unknown"}})}}]]) {
      expect(inspectAssignment(source,disk,change)).toBeUndefined();
    }
    const duplicate=code.replace("[tool]","[tool, tool]");
    expect(inspectAssignment({...source,code:duplicate},[{...peer,code:duplicate}],change)).toBeUndefined();
  });
  it("refuses if a second tab renamed an extra ticket using its old identity",()=>{
    const extra=(name:string)=>JSON.stringify({...state,extra:[{id:"c",name}]});
    const current={...source,state:{$boxes:extra("320 g")}};
    const other={...peer,state:{$boxes:extra("110 g")}};
    expect(inspectAssignment(current,[other],{...change,person:"c"})).toBeUndefined();
  });
});

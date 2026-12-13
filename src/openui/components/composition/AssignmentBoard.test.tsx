import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AssignmentWorkspace } from "./AssignmentBoard";
import { localEditors } from "@/components/localEditors";
import { FormaHostContext } from "../../hostContext";
import { formaLibrary } from "../../library";
import { getAssignmentEditWitness } from "../instruments/reviewDeckWitness";

const host={readOnly:false,run:null,workspaceId:"test",progress:null,stop(){},regenerate(){}};
const sample={
  lang:"fr",title:"Casiers de sérigraphie",limit:0,
  people:[{name:"320 g",id:"a"},{name:"#2",id:"b"},{name:"8 %",id:"p"},{name:"B (sec)",id:"dry"}],
  groups:[{id:"box1",name:"Gauche",cap:2},{id:"box2",name:"Droite",cap:2}],
  fields:[],rules:[{a:"a",b:"b",relation:"together"}],
};
const encoded=(value:unknown)=>JSON.stringify(JSON.stringify(value));
const program=(spec=sample,start="")=>[
  "root = Surface([tool])", "$places = "+JSON.stringify(start),
  "tool = AssignmentBoard("+encoded(spec)+", $places)",
].join("\n");
function markup(code:string,readOnly=false) {
  const editors=localEditors({code,commitLocalPatch:()=>true},host.workspaceId,"fr");
  return renderToStaticMarkup(<FormaHostContext.Provider value={{...host,...editors,readOnly}}>
    <Renderer library={formaLibrary} response={code} publishObservability={false}/>
  </FormaHostContext.Provider>);
}
describe("concrete placement, not a diagram of empty cards",()=>{
  it("keeps object labels, shows supplied constraint and a real named instrument at first paint",()=>{
    const html=markup(program());
    for (const p of sample.people) expect(html).toContain(">"+p.name+"<");
    expect(html).toContain("320 g et #2 doivent rester ensemble.");
    expect(html).toContain('data-tool-tranche="assignment"');
    expect(html).toContain('data-testid="assignment-suggest"');
    expect(html).not.toContain('data-testid="assignment-apply"');
  });
  it("has no implied approval or writable actions in a locked space",()=>{
    const html=markup(program(),true);
    expect(html).not.toContain('data-testid="assignment-suggest"');
    expect(html).not.toContain('data-testid="assignment-apply"');
    expect(html).not.toContain('draggable="true"');
  });
  it("a stale reference or unreadable state stays readable with no substitute placement",()=>{
    const other={...sample,rules:[{a:"a",b:"gone",relation:"apart"}]};
    // Renderer only hydrates $state in a useEffect, which never runs in SSR.
    // Supply persisted values to the same view it mounts, not its unhydrated blank state.
    const fromStore=(raw:string)=>renderToStaticMarkup(
      <AssignmentWorkspace spec={{...sample,lang:"fr",rules:[]}} raw={raw} identity="tool"
        disabled={false} save={()=>{throw new Error("unexpected save");}}/>);
    for (const html of [markup(program(other)),fromStore("truncated {"),fromStore(JSON.stringify({extra:[],slots:{a:"wrong"},values:{}}))]) {
      expect(html).toContain("320 g");
      expect(html).toContain('data-testid="assignment-invalid"');
      expect(html).not.toContain('data-testid="assignment-suggest"');
      expect(html).not.toContain('data-testid="assignment-apply"');
      expect(html).not.toContain("undefined");
    }
  });
  it("shows an ambiguously owned board without exposing silent linked edits",()=>{
    const html=markup(program().replace("[tool]","[tool,tool]"));
    expect(html).toContain("320 g");
    expect(html).not.toContain('data-testid="assignment-suggest"');
    expect(html).not.toContain('draggable="true"');
  });
  it("assignments and decks use distinct proven string targets, never a matching title",()=>{
    const code=program();
    expect(getAssignmentEditWitness(code,"tool")).toEqual({statementId:"tool",field:"$places",initial:""});
    const commitLocalPatch=vi.fn(()=>true);
    const edit=localEditors({code,commitLocalPatch},host.workspaceId,"fr");
    expect(edit.reviewEdit?.("tool")).toBeUndefined();
    const next=JSON.stringify({extra:[],slots:{a:"box1",b:"box1"},values:{}});
    expect(edit.assignmentEdit?.("tool")?.("",next)).toBe(true);
    expect(commitLocalPatch).toHaveBeenCalledWith(expect.objectContaining({
      editorTarget:{id:"test",code,watch:{field:"$places",before:"",initial:""}},
      stateChanges:{$places:next},
    }));
    for(const source of [code.replace("[tool]","[tool,tool]"),code+'\nother = $places',code.replace("$places)","null)"),code.replace("AssignmentBoard(","ReviewDeck(")]) {
      expect(getAssignmentEditWitness(source,"tool")).toBeNull();
    }
  });
});

import type { SavedWorkspace } from "@/engine/workspaceStore";
import { allPeople, checkedAssignmentState, readSpec, validAssignmentLabel, validateSlots } from "@/composition/assignments";
import { getAssignmentEditWitness } from "@/openui/components/instruments/reviewDeckWitness";
import { readRefineProgram } from "@/engine/refineLists";
import { resolveLocalUpdate } from "./sessionLocalEdit";
import { sameContent } from "./sessionMatch";

export type AssignmentChange={tool:string; person:string; key:string; before:string; draft:string};
export type AssignmentReview=Readonly<{kind:"assignment"; incoming:string; mine:string; move?:string}>;
type Proof={active:string; incoming:string; change:AssignmentChange};
const proofs=new WeakMap<AssignmentReview,Proof>();

function single(disk:readonly SavedWorkspace[] | null,id:string) {
  const candidates=disk?.filter(row=>row.id===id);
  return candidates?.length===1 ? candidates[0] : undefined;
}

/** The template, binding, item and field must remain the same. The group
 * may have changed: do not reapply any earlier position or sibling value. */
function merge(active:SavedWorkspace, other:SavedWorkspace, change:AssignmentChange) {
  if (active.run || active.status==="locked" || active.ink!==other.ink ||
      !sameContent(active,{...other,state:active.state,patchCount:active.patchCount,localOnly:active.localOnly})) return;
  const {tool,person,key,before,draft}=change;
  const value=draft.trim();
  if (value===before || draft.length>80 || /[\p{Cc}]/u.test(draft)) return;
  const witness=getAssignmentEditWitness(active.code,tool);
  const node=readRefineProgram(active.code).get(tool)?.node;
  const declaration=node?.k==="Comp" ? node.args[0] : undefined;
  const spec=declaration?.k==="Str" ? readSpec(declaration.v) : null;
  if (!witness || !spec || !spec.fields.some(f=>f.id===key && validAssignmentLabel(f.name))) return;
  const {field,initial}=witness;
  function read(workspace:SavedWorkspace) {
    if (!spec) return;
    const raw=Object.hasOwn(workspace.state,field) ? workspace.state[field] : initial;
    if (typeof raw!=="string") return;
    const state=checkedAssignmentState(raw);
    if (!state) return;
    const people=allPeople(spec,state), item=people.find(p=>p.id===person);
    if (people.length>24 || !item || !validAssignmentLabel(item.name) || validateSlots(spec,state.slots,people)) return;
    const text=state.values[person]?.[key] ?? "";
    return {name:item.name,text,state,raw};
  }
  const local=read(active), remote=read(other);
  if (!local || !remote || local.text!==before || remote.name!==local.name || remote.text===value) return;
  const {state,raw}=remote;
  const next=JSON.stringify({...state,values:{...state.values,[person]:{...state.values[person],[key]:value}}});
  if (!checkedAssignmentState(next)) return;
  const {id,code}=other;
  const resolved=resolveLocalUpdate({
    editorTarget:{id,code,watch:{field,before:raw,initial}},stateChanges:{[field]:next},
  },other,code,other.state,false);
  if (!resolved || !Number.isSafeInteger(other.patchCount+1) || !Number.isSafeInteger(other.updatedAt+1)) return;
  const workspace:SavedWorkspace={...other,state:resolved.nextState,localOnly:true,patchCount:other.patchCount+1,
    updatedAt:Math.max(Date.now(),other.updatedAt+1)};
  const group=(slots:Record<string,string>)=>spec.groups.find(g=>g.id===slots[person])?.name;
  const from=group(local.state.slots), to=group(remote.state.slots);
  const move=from && to && to!==from ? from+" → "+to : undefined;
  return {workspace,incoming:remote.text,mine:value,move};
}

export function inspectAssignment(active:SavedWorkspace|undefined,disk:readonly SavedWorkspace[]|null,
  change:AssignmentChange):AssignmentReview|undefined {
  if (!active) return;
  const other=single(disk,active.id);
  if (!other || sameContent(active,other)) return;
  const proposed=merge(active,other,change);
  if (!proposed) return;
  const review=Object.freeze({kind:"assignment" as const,incoming:proposed.incoming,mine:proposed.mine,move:proposed.move});
  proofs.set(review,{active:JSON.stringify(active),incoming:JSON.stringify(other),change:{...change}});
  return review;
}

export function resolveAssignment(review:AssignmentReview,active:SavedWorkspace|undefined,disk:readonly SavedWorkspace[]|null) {
  const proof=proofs.get(review);
  if (!active || !proof || JSON.stringify(active)!==proof.active) return;
  const previous=single(disk,active.id);
  if (!previous || JSON.stringify(previous)!==proof.incoming) return;
  const result=merge(active,previous,proof.change);
  return result ? {previous,workspace:result.workspace} : undefined;
}

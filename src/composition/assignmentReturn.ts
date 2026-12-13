import {
  allPeople, assignmentLabelKey, checkedAssignmentState, validAssignmentLabel, validateSlots,
  type AssignmentSpec,
} from "./assignments";

export function assignmentLabels(people:AssignmentSpec["people"]) {
  const keys = people.map(p=>assignmentLabelKey(p.name));
  const reserved = new Set(keys);
  const names = new Map<string,string>();
  const order = new Map<string,number>();
  for (const p of people) {
    const key = assignmentLabelKey(p.name);
    if (keys.indexOf(key)===keys.lastIndexOf(key)) names.set(p.id,p.name);
    else {
      let n = (order.get(key) ?? 0)+1;
      while (reserved.has(key+" · "+n)) n++;
      names.set(p.id,key+" · "+n);
      order.set(key,n);
    }
  }
  return names;
}

export type PlacementFocus={person:string;label:string;field?:string;fieldName?:string;group?:string};
export type PlacementPlot={
  type:"placement";target:string;next?:PlacementFocus;
  groups:{name:string;size:number;used:number}[];
};

/** Recompute the exact unanswered object on both sides of navigation.
 * Neither the thumbnail nor the ticket holds any written answer. */
export function readPlacement(target:string,spec:AssignmentSpec,raw:string,editable:boolean):PlacementPlot|undefined {
  const state=checkedAssignmentState(raw);
  if (!state) return;
  const people=allPeople(spec,state);
  if (people.length>24 || [...people,...spec.groups,...spec.fields].some(p=>!validAssignmentLabel(p.name)) ||
      validateSlots(spec,state.slots,people)) return;
  const groups=spec.groups.map(g=>({
    name:g.name,size:g.cap,used:people.filter(p=>state.slots[p.id]===g.id).length,
  }));
  const plot:PlacementPlot={type:"placement",target,groups};
  if (!editable) return plot;
  const names=assignmentLabels(people);
  const free=people.find(p=>!state.slots[p.id]);
  if (free && groups.some(g=>g.used<g.size)) {
    plot.next={person:free.id,label:names.get(free.id)!};
    return plot;
  }
  for (const {id} of people) {
    const open=spec.fields.find(f=>!state.values[id]?.[f.id]?.trim());
    if (!open) continue;
    plot.next={person:id,label:names.get(id)!,field:open.id,fieldName:open.name,group:state.slots[id]};
    break;
  }
  return plot;
}

let pending:{owner:string;target:string;next:PlacementFocus;time:number}|undefined;
export function requestPlacement(owner:string,plot?:PlacementPlot) {
  pending=plot?.next ? {owner,target:plot.target,next:{...plot.next},time:Date.now()} : undefined;
}

export function takePlacement(owner:string,target:string,next?:PlacementFocus) {
  if (!pending || pending.owner!==owner || pending.target!==target) return false;
  const {next:expected,time}=pending;
  const age=Date.now()-time;
  if (age<0 || age>=3000) { pending=undefined;return false; }
  // The renderer first supplies an empty frame, then its saved bindings.
  if (!next || expected.person!==next.person || expected.label!==next.label ||
      expected.field!==next.field || expected.fieldName!==next.fieldName || expected.group!==next.group) return false;
  pending=undefined;
  return true;
}

import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useLayoutEffect, useMemo, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  allPeople, assignmentStructureConflict, checkedAssignmentState, nextAssignmentPersonId,
  previewMove, readAssignmentState, readSpec, suggestSlots, validAssignmentLabel, validateSlots,
  type AssignmentSpec, type AssignmentState, type Conflict, type Slots,
} from "@/composition/assignments";
import { assignmentLabels, readPlacement, takePlacement } from "@/composition/assignmentReturn";
import { useFormaHost } from "@/openui/hostContext";
import { AssignmentRacks } from "./AssignmentRacks";
import { useAssignmentJourney } from "./useAssignmentJourney";

export const AssignmentBoard = defineComponent({
  name: "AssignmentBoard",
  description: "Move or swap supplied items between groups and preview the placement before applying. Pass a JSON string with lang, title, limit (explicit count or 0), groups [{id,name,cap}], people [{id,name}], rules [{a,b,relation}] using item IDs and together/apart, and fields ([] unless requested). Bind a fresh empty string only on creation. Never invent items, capacities or rules.",
  props: z.object({ spec: z.string(), state: reactive(z.string()) }),
  component: ({ props, bindSource, statementId }) => {
    const field = useStateField("assignment", props.state);
    const raw = typeof field.value === "string" ? field.value : "";
    const spec = useMemo(() => readSpec(props.spec), [props.spec]);
    const host = useFormaHost();
    const resolve = host?.assignmentEdit;
    const commit = useMemo(() => resolve?.(statementId), [resolve, statementId]);
    return <div {...(bindSource?.() ?? {})}>{spec
      ? <AssignmentWorkspace tool={statementId} spec={spec} raw={raw} identity={JSON.stringify([host?.workspaceId,statementId,props.spec])}
          disabled={!!host && (host.readOnly || !commit)} save={next=>{
            if (commit && !commit(raw, next)) return false;
            field.setValue(next);
            return true;
          }}/>
      : <p role="status" className="p-3 text-sm">Répartition indisponible / Assignments unavailable</p>}</div>;
  },
});

type Pending = { before:string; identity:string; slots:Slots; from?:string };

export function AssignmentWorkspace({ spec, raw, identity, disabled, save, tool }: {
  spec:AssignmentSpec; raw:string; identity:string; tool?:string; disabled:boolean; save:(next:string)=>boolean;
}) {
  const checked = useMemo(()=>checkedAssignmentState(raw),[raw]);
  const state = checked ?? readAssignmentState(raw);
  const people = allPeople(spec, state);
  const names = assignmentLabels(people);
  const invalid = !checked || assignmentStructureConflict(spec,people,state.slots) ||
    people.length>24 || [...people,...spec.groups,...spec.fields].some(p=>!validAssignmentLabel(p.name));
  const locked = !!invalid || disabled;
  const fr = spec.lang==="fr";
  const {root,stage,interrupt} = useAssignmentJourney();
  const host=useFormaHost();
  const owner=host?.workspaceId;
  const [picked,setPicked] = useState("");
  const [pending,setPending] = useState<Pending|null>(null);
  const [message,setMessage] = useState("");
  const [name,setName] = useState("");
  const preview = !locked && pending?.before===raw && pending.identity===identity ? pending : null;
  const slots = preview?.slots ?? state.slots;
  const cap = Math.min(24,spec.groups.reduce((sum,g)=>sum+g.cap,0));
  const missing = Math.max(0,spec.limit-people.length);
  const placed = people.filter(p=>Object.hasOwn(slots,p.id) && spec.groups.some(g=>g.id===slots[p.id])).length;
  const stale = fr ? "Le placement a changé. Réessaie." : "The assignment changed. Try again.";
  const unsafe = fr ? "Placement à vérifier. Les données d’origine sont conservées." : "Check this placement. The original data is preserved.";

  useLayoutEffect(()=>{
    if (pending && !preview) { setPending(null); setMessage(stale); }
  },[pending,preview,stale]);

  useLayoutEffect(()=>{
    const board=root.current;
    if (locked || !tool || !owner || !board) return;
    const next=readPlacement(tool,spec,raw,true)?.next;
    if (!next || !takePlacement(owner,tool,next)) return;
    const ticket=Array.from(board.querySelectorAll<HTMLButtonElement>("button[data-item]"))
      .find(b=>b.dataset.item===next.person);
    const field=Array.from(ticket?.closest("li")?.querySelectorAll<HTMLInputElement>("input[data-assignment-key]") ?? [])
      .find(input=>input.dataset.assignmentKey===next.field);
    const focus=next.field ? field : ticket;
    if (!focus || focus.disabled || (field && field.value.trim())) return;
    if (!field) setPicked(next.person);
    focus.focus({preventScroll:true});
    const box=focus.getBoundingClientRect();
    if (box.top<62 || box.bottom>window.innerHeight-78) focus.scrollIntoView({block:"center",behavior:"instant"});
  },[locked,tool,owner,raw,spec,root]);

  function warning(error: Conflict) {
    if (error.type==="structure") return unsafe;
    if (error.type==="capacity") return fr ? error.group+" est complet." : error.group+" is full.";
    const a=names.get(error.a), b=names.get(error.b);
    if (!a || !b) return unsafe;
    return fr ? a+" et "+b+(error.relation==="together" ? " doivent rester ensemble." : " doivent rester séparés.")
      : a+" and "+b+(error.relation==="together" ? " must stay together." : " must stay apart.");
  }
  const rules = spec.rules.map(r=>warning({type:"rule",...r}));
  const violation = validateSlots(spec,state.slots,people);
  const problem = message || (!invalid && !preview && violation ? warning(violation) : "");
  function reject(reason:string) {
    stage({kind:"problem"});
    setMessage(reason);
  }
  function write(next:AssignmentState) {
    if (locked) return false;
    const value=JSON.stringify(next);
    if (!checkedAssignmentState(value) || !save(value)) {
      reject(fr ? "Modification non enregistrée. Vérifie l’espace avant de réessayer."
        : "Change not saved. Check the space before trying again.");
      return false;
    }
    setMessage("");
    return true;
  }
  function show(next:Slots, from?:string) {
    const conflict=validateSlots(spec,next,people);
    if (conflict) return reject(warning(conflict));
    stage({kind:"preview"});
    setPending({slots:next,before:raw,identity,from});
    setPicked("");
    setMessage("");
  }
  function move(id:string, group:string, exchange?:string) {
    if (locked || pending || !names.has(id) || exchange && !names.has(exchange)) return;
    show(previewMove(state.slots,id,group,exchange),id);
  }
  function suggest() {
    if (locked || pending) return;
    const proposal=suggestSlots(spec,people,state.slots);
    if (proposal.kind==="ok") show(proposal.value);
    else if (proposal.kind==="limit") reject(fr ? "Place un élément pour réduire les possibilités." : "Place one item to narrow the search.");
    else if (proposal.kind==="incomplete") reject(fr ? "Ajoute les noms manquants." : "Add the missing names.");
    else if (proposal.kind==="structure") reject(unsafe);
    else reject(fr ? "Aucune solution avec ces places. Retire un élément ou vérifie les règles." : "No match. Unassign an item or check the rules.");
  }
  function cancel() {
    const id=preview?.from || picked;
    if (id || preview) stage(id ? {kind:"ticket",id} : {kind:"suggest"});
    setPending(null); setPicked(""); setMessage("");
  }
  function apply() {
    if (!preview || preview.before!==raw || preview.identity!==identity) return reject(stale);
    const conflict=validateSlots(spec,preview.slots,people);
    if (conflict) return reject(warning(conflict));
    stage(preview.from ? {kind:"ticket",id:preview.from} : {kind:"heading"});
    if (write({...state,slots:preview.slots})) setPending(null);
  }
  function edited(id:string,key:string,value:string) {
    if (pending || !names.has(id) || !spec.fields.some(f=>f.id===key)) return false;
    return write({...state,values:{...state.values,[id]:{...state.values[id],[key]:value}}});
  }
  function add(event:FormEvent) {
    event.preventDefault();
    if (locked || pending || people.length>=cap) return;
    const clean=name.trim();
    if (!validAssignmentLabel(clean)) return reject(fr ? "Saisis un nom de 48 caractères au maximum." : "Use up to 48 characters.");
    const id=nextAssignmentPersonId(spec,state);
    stage({kind:"ticket",id});
    if (write({...state,extra:[...state.extra,{name:clean,id}]})) setName("");
  }

  return <section ref={root} className="fa-board" data-testid="assignment-board" onPointerDownCapture={interrupt}
    onKeyDown={event=>{
      if (event.key==="Escape" && (pending || picked || message)) {
        event.preventDefault(); event.stopPropagation(); cancel();
      }
    }}>
    <header className="fa-head">
      <h2 data-assignment-focus="heading" tabIndex={-1}>{spec.title.trim() || (fr?"Répartition":"Assignments")}</h2>
      {!invalid && <span>{placed}/{people.length} {fr?"placés":"placed"}</span>}
    </header>
    {invalid ? <p role="status" data-testid="assignment-invalid">{unsafe}</p> : <>
      {problem ? <p role="alert" tabIndex={-1} data-testid="assignment-conflict" data-assignment-focus="problem">
        {problem}</p> : rules[0] && <p className="fa-rule">{rules[0]}</p>}
      {rules.length>1 && <details>
        <summary>{fr?"Toutes les règles":"All rules"} ({rules.length})</summary>
        <ul>{rules.map((rule,i)=><li key={i}>{rule}</li>)}</ul>
      </details>}
      {preview ? <div className="fa-rail">
        <span data-assignment-focus="preview" role="status" tabIndex={-1}>{fr?"Aperçu":"Preview"}</span>
        <button type="button" className="forma-press" onClick={cancel}>{fr?"Annuler":"Cancel"}</button>
        <button type="button" className="forma-press fa-main" data-testid="assignment-apply" onClick={apply}>
          {fr?"Appliquer":"Apply"}</button>
      </div> : !locked && (placed<people.length || missing>0) ? <div className="fa-rail">
        <button type="button" className="forma-press fa-main" data-testid="assignment-suggest" data-assignment-focus="suggest"
          onClick={suggest} disabled={missing>0 || !people.length}>{fr?"Proposer un placement":"Suggest assignments"}</button>
      </div> : null}
    </>}
    <AssignmentRacks tool={tool} spec={spec} state={state} people={people} slots={slots} picked={picked} names={names}
      disabled={locked} preview={!!preview} edited={edited} select={id=>{setPicked(id);setMessage("");}} move={move}/>
    {spec.fields.map(field => {
      const counts = new Map<string, number>();
      for (const p of people) {
        const answer = Object.hasOwn(state.values, p.id) && Object.hasOwn(state.values[p.id]!, field.id)
          ? state.values[p.id]?.[field.id]?.trim() : undefined;
        if (answer) counts.set(answer, (counts.get(answer) ?? 0) + 1);
      }
      const remaining = Math.max(spec.limit, people.length) - [...counts.values()].reduce((sum, n) => sum + n, 0);
      return <p key={field.id} className="break-words text-sm tabular-nums" data-testid="assignment-count">
        {field.name} : {[...counts].map(([value, n]) => n + " " + value).join(", ")}{counts.size ? " · " : ""}{remaining} {fr ? "à confirmer" : "unconfirmed"}
      </p>;
    })}
    {!locked && !preview && people.length<cap && <form onSubmit={add}>
      <input aria-label={fr?"Nom à ajouter":"Name to add"} value={name} onChange={event=>setName(event.currentTarget.value)}
        maxLength={48} placeholder={missing ? (fr ? missing+" nom(s) à ajouter" : missing+" name(s) missing") : (fr?"Nom à ajouter":"Name to add")}/>
      <button className="forma-press" type="submit" disabled={!name.trim()}>{fr?"Ajouter":"Add"}</button>
    </form>}
  </section>;
}

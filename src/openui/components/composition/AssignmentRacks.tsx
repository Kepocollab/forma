import { useRef } from "react";
import { AssignmentNote } from "./AssignmentNote";
import { GripVertical, Undo2 } from "lucide-react";
import type { AssignmentSpec, AssignmentState, Slots } from "@/composition/assignments";

type Ticket=AssignmentSpec["people"][number];
type Props={
  tool?:string; spec:AssignmentSpec; state:AssignmentState; people:Ticket[]; slots:Slots; picked:string;
  disabled:boolean; preview:boolean; names:Map<string,string>; edited:(id:string,key:string,value:string)=>boolean;
  select:(id:string)=>void; move:(id:string,group:string,other?:string)=>void;
};

const position=(slots:Slots,id:string)=>Object.hasOwn(slots,id) ? slots[id] : undefined;

export function AssignmentRacks({tool,spec,state,people,slots,picked,preview,disabled,names,edited,select,move}:Props) {
  const fr=spec.lang==="fr";
  type Origin={id:string;node:HTMLButtonElement;state:AssignmentState;spec:AssignmentSpec};
  const start=useRef<Origin|undefined>(undefined);
  const moving=useRef<Origin|undefined>(undefined);
  const groups=new Set(spec.groups.map(group=>group.id));
  const reserved=people.filter(p=>!position(slots,p.id));
  const missing=people.filter(p=>position(slots,p.id) && !groups.has(position(slots,p.id)!));
  const active=position(slots,picked) ?? "";
  const locked=disabled || preview;
  const linked=new Set(spec.rules.flatMap(rule=>[rule.a,rule.b]));

  function ticket(person:Ticket,index:number,seat?:number) {
    const id=person.id;
    const label=names.get(id) ?? person.name;
    const selected=picked===id;
    const canSwap=picked && !selected && (position(slots,id)??"")!==active;
    const changed=preview && position(slots,id)!==position(state.slots,id);
    return <li className="fa-item" key={disabled ? index : id} data-preview={changed || undefined}>
      <button type="button" data-item={id} data-testid="assignment-person" aria-pressed={selected}
        className="fa-ticket forma-press" data-linked={linked.has(id)||undefined}
        disabled={locked} draggable={!locked}
        aria-description={canSwap ? fr?"Échanger avec "+names.get(picked):"Swap with "+names.get(picked) : undefined}
        onPointerDown={event=>{
          if (event.isPrimary && event.button===0) start.current={id,node:event.currentTarget,state,spec};
        }}
        onPointerUp={()=>{start.current=undefined;}}
        onPointerCancel={()=>{start.current=undefined;}}
        onDragStart={event=>{
          // Auto-scroll may put another row under the pointer before dragstart.
          // The origin is the ticket actually pressed, never that later row.
          const origin=start.current;
          if (!origin || !origin.node.isConnected || origin.state!==state || origin.spec!==spec) {
            event.preventDefault(); return;
          }
          moving.current=origin;
          event.dataTransfer.setData("application/x-forma-assignment",origin.id);
          if (id!==origin.id) event.dataTransfer.setDragImage(origin.node,14,16);
          event.dataTransfer.effectAllowed="move";
        }}
        onDragEnd={()=>{start.current=undefined; moving.current=undefined;}}
        onClick={()=>canSwap ? move(picked,position(slots,id)??"",id) : select(selected?"":id)}>
        {seat!==undefined ? <span aria-hidden="true" className="fa-index">{String(seat).padStart(2,"0")}</span>
          : !locked && <GripVertical aria-hidden="true" size={14}/>}
        <bdi>{label}</bdi>
      </button>
      {!preview && spec.fields.map(field=>{
        const value=Object.hasOwn(state.values,id) && Object.hasOwn(state.values[id]!,field.id) ? state.values[id]![field.id] ?? "" : "";
        return <AssignmentNote key={JSON.stringify([tool,id,field.id,value])} fr={fr} tool={tool} person={id} field={field}
          label={label} value={value} disabled={locked} commit={next=>edited(id,field.id,next)}/>;
      })}
      {selected && !locked && spec.fields.length>0 &&
        <div className="fa-choice">
          {spec.groups.filter(g=>g.id!==active && people.filter(p=>position(slots,p.id)===g.id).length<g.cap)
            .map(g=><button key={g.id} className="fa-place forma-press" type="button"
              onClick={()=>move(id,g.id)} aria-label={(fr?"Placer dans ":"Place in ")+g.name}>→ {g.name}</button>)}
          {active && <button type="button" className="fa-withdraw forma-press" onClick={()=>move(id,"")}>
            <Undo2 aria-hidden="true" size={15}/>{fr?"Retirer":"Unassign"}</button>}
        </div>}
    </li>;
  }

  function rack(group:AssignmentSpec["groups"][number]) {
    const members=people.filter(p=>position(slots,p.id)===group.id);
    const places=group.cap-members.length;
    const canPlace=!locked && !!picked && group.id!==active && places>0 && !spec.fields.length;
    return <section key={group.id} data-testid="assignment-group" aria-label={group.name}
      className="fa-rack" data-full={places===0 || undefined} data-target={canPlace||undefined}
      onDragOver={event=>{if (!locked && moving.current) event.preventDefault();}}
      onDrop={event=>{
        const origin=moving.current;
        moving.current=undefined;
        if (!origin || locked || origin.state!==state || origin.spec!==spec || !origin.node.isConnected) return;
        const id=origin.id;
        event.preventDefault();
        if (position(slots,id)===group.id) return;
        const target=event.target instanceof Element ? event.target.closest<HTMLElement>("button[data-item]") : null;
        move(id,group.id,places<=0 ? target?.dataset.item : undefined);
      }}>
      <h3><bdi>{group.name}</bdi><span>{members.length}/{group.cap}</span></h3>
      <ul>{members.map((p,i)=>ticket(p,i,i+1))}</ul>
      {places>0 && (canPlace ? <button className="fa-place forma-press" type="button" onClick={()=>move(picked,group.id)}>
        {fr?"Placer ici":"Place here"}</button>
        : <div className="fa-open" aria-hidden="true">{Array.from({length:Math.min(places,4)},(_,i)=>
          <span key={i}>{String(members.length+i+1).padStart(2,"0")}</span>)}</div>)}
    </section>;
  }

  const free=fr?"À placer":"Unassigned";
  return <div className="fa-trays" data-fields={!preview && spec.fields.length || undefined} data-assignment-preview={preview||undefined}>
    {!!missing.length && <section className="fa-stock" data-testid="assignment-orphans">
      <h3>{fr?"À vérifier":"Check placement"}</h3>
      <ul>{missing.map((p,i)=>ticket(p,i))}</ul>
    </section>}
    {!!reserved.length && <section data-testid="assignment-group" aria-label={free} className="fa-stock">
      <h3>{free}</h3><ul>{reserved.map((p,i)=>ticket(p,i))}</ul>
    </section>}
    <div className="fa-destinations">{spec.groups.map(rack)}</div>
    {picked && active && !locked && !spec.fields.length && <button type="button" className="fa-withdraw forma-press"
      onClick={()=>move(picked,"")}><Undo2 aria-hidden="true" size={15}/>
      {fr?"Retirer ":"Unassign "}{names.get(picked)}</button>}
  </div>;
}

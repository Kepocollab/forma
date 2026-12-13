import { useRef, useState } from "react";
import { DraftConflict, usePrimitiveDraft } from "@/components/dock/NumberConflict";
import { useWritingField } from "@/components/dock/useWritingField";
import { useFormaHost } from "../../hostContext";
import { clamp } from "../../format";

type Props={
  label:string; name:string; unit?:string; prefix?:string; field?:string; statement?:string;
  min:number; max:number; step:number; value:number;
  write:(value:number)=>void; close:(restoreFocus:boolean)=>void;
};

/** One native input for both paths. Only a pristine, independently bound,
 * unit-bearing number can receive a value from another saved workspace. */
export function MeasureEntry({label,name,unit,prefix,statement,field,min,max,step,value,write,close}:Props) {
  const host=useFormaHost();
  const [start]=useState(value);
  const [source]=useState(()=>field && statement && unit && !host?.readOnly
    ? host?.numericEdit?.(statement,field,value,unit) : undefined);
  const [draft,setDraft]=useState(String(value));
  const [typed,setTyped]=useState(false);
  const [received,setReceived]=useState<number>();
  const done=useRef(false);
  const before=received ?? start;
  const valid=!host?.readOnly && Object.is(value,before);
  const id=host?.workspaceId;
  const conflict=usePrimitiveDraft(id,typed && draft!==String(before));
  const measurement=valid && !typed && received===undefined ? source : undefined;
  const claim=useWritingField(!!measurement);
  function commit(restore:boolean,accept:boolean) {
    if (done.current) return;
    done.current=true;
    const next=Number(draft);
    if (accept && valid && typed && draft.trim() && Number.isFinite(next) && next!==value)
      write(clamp(next,min,max));
    close(restore);
  }
  return <span className="fm-number-entry" data-pickup-row="">
    {prefix && <span>{prefix}</span>}
    <input type="number" inputMode="decimal" min={min} max={max} step={step} autoFocus
      aria-label={label} value={draft} readOnly={conflict}
      onFocus={event=>{
        const node=event.currentTarget;
        node.select();
        if (measurement) claim(node,{
          address:measurement.key,place:name,name,measurement,
          put:next=>{
            // The guarded edit is already in the local mirror. The renderer
            // now updates its range and dependents, never a second save.
            setReceived(Number(next));
            setDraft(next);
            write(Number(next));
          },
        });
      }}
      onChange={event=>{setTyped(true);setDraft(event.currentTarget.value);}}
      onBlur={event=>{
        if (conflict) return;
        const target=event.relatedTarget;
        if (measurement && target instanceof Element &&
          target.closest('[data-pickup-seat],[data-forma-portal="mention-menu"][data-pickup="true"]')) return;
        commit(false,true);
      }}
      onKeyDown={event=>{
        if (conflict || event.key!=="Enter" && event.key!=="Escape") return;
        event.preventDefault();
        commit(true,event.key==="Enter");
      }}/>
    {unit && <span>{unit}</span>}
    <span data-pickup-seat=""/>
    {id && conflict && <DraftConflict id={id} fr={host?.lang==="fr"} label={name} draft={draft}
      unit={unit} prefix={prefix} source={source} discard={()=>commit(false,false)}/>}
  </span>;
}

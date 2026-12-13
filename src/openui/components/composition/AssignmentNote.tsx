import { useRef, useState } from "react";
import { DraftConflict, usePrimitiveDraft } from "@/components/dock/NumberConflict";
import { useFormaHost } from "@/openui/hostContext";

type Props={
  tool?:string; person:string; field:{id:string;name:string}; label:string;
  value:string; disabled:boolean; fr:boolean; commit:(value:string)=>boolean;
};

/** Only the edited field is held. The board can be rebased onto a different
 * placement if the same person and field are still identifiable on disk. */
export function AssignmentNote({tool,person,field,label,value,disabled,fr,commit}:Props) {
  const host=useFormaHost(), id=host?.workspaceId;
  const [draft,setDraft]=useState(value);
  const [later,setLater]=useState(false);
  const title=field.name+" : "+label;
  const conflict=usePrimitiveDraft(id,!disabled && draft!==value);
  const escape=useRef(false);
  return <div className="fa-note">
    <input aria-label={title} placeholder={field.name} data-testid="assignment-field" data-assignment-key={field.id}
      maxLength={80} disabled={disabled} value={draft} readOnly={conflict}
      onChange={event=>setDraft(event.currentTarget.value)}
      onKeyDown={event=>{
        if (event.nativeEvent.isComposing) return;
        if (event.key==="Enter") { event.preventDefault(); event.currentTarget.blur(); }
        if (event.key==="Escape") {
          event.stopPropagation(); event.preventDefault();
          if (conflict) { setLater(false); return; }
          escape.current=true; setDraft(value); event.currentTarget.blur();
        }
      }}
      onBlur={event=>{
        if (escape.current) { escape.current=false; return; }
        if (disabled || conflict) return;
        const next=event.currentTarget.value.trim();
        if (next===value) setDraft(value);
        else if (commit(next)) setDraft(next);
      }}/>
    {conflict && id && (later
      ? <button type="button" onClick={()=>setLater(false)}>{fr?"Comparer les versions":"Compare versions"}</button>
      : <DraftConflict id={id} fr={fr} label={title} draft={draft} discard={()=>{setLater(false);setDraft(value);}}
          note={{
            compare:()=>tool ? host?.assignmentCompare?.(tool,person,field.id,value,draft) : undefined,
            returnToDraft:()=>{setLater(true);},
          }}/>)}
  </div>;
}

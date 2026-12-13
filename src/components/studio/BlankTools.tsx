import { useRef, useState } from "react";
import { ChevronDown, PanelsTopLeft } from "lucide-react";
import { Popup } from "./Popup";
import { ToolMark } from "./ToolMark";
import type { EverydayTool } from "@/engine/homePreview";
import { tabDrafts } from "@/engine/tabDraft";

export function BlankTools({fr,onCreate}:{fr:boolean;onCreate:(id:EverydayTool)=>void}) {
  const [open,setOpen]=useState(false);
  const anchor=useRef<HTMLButtonElement>(null);
  const heading = fr ? "Outils vierges" : "Blank tools";
  const draft = !!tabDrafts("home").quotes;
  const names = fr ? ["Ma journée","Mes dépenses","Mon projet",draft?"Reprendre les devis":"Mes devis"] :
    ["My day","My spending","My project",draft?"Resume quotes":"My quotes"];
  return <>
    <button className="fs-blank-link forma-press" data-testid="open-blank-tools" type="button" ref={anchor}
      aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <PanelsTopLeft size={15} aria-hidden="true"/><span>{heading}</span><ChevronDown size={14} aria-hidden="true"/>
    </button>
    <Popup anchor={anchor} label={heading} kind="menu" open={open} close={()=>setOpen(false)} testId="blank-tools">
      {(["day","ledger","project","quotes"] as const).map((id,i)=>
        <button type="button" key={id} role="menuitem" className="fs-item forma-press" data-testid={"start-"+id}
          onClick={()=>{setOpen(false);onCreate(id);}}><ToolMark kind={id}/><span>{names[i]}</span></button>)}
    </Popup>
  </>;
}


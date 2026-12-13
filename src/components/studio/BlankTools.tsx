import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Popup } from "./Popup";
import { ToolMark } from "./ToolMark";
import type { EverydayTool } from "@/engine/homePreview";
import type { StarterToolId } from "@/engine/starterTools";
import { tabDrafts } from "@/engine/tabDraft";

const EVERYDAY: readonly EverydayTool[] = ["day", "ledger", "project", "quotes"];
const STARTERS: readonly (EverydayTool | StarterToolId)[] = ["map", "room", "review", "budget", "matrix", "projection", "media"];

export function BlankTools({fr,onCreate}:{fr:boolean;onCreate:(id:EverydayTool)=>void}) {
  const [open,setOpen]=useState(false);
  const anchor=useRef<HTMLButtonElement>(null);
  const heading = fr ? "Outils prêts" : "Starter tools";
  const draft = !!tabDrafts("home").quotes;
  const labels: Record<EverydayTool | StarterToolId, string> = {
    day: fr ? "Ma journée" : "My day",
    ledger: fr ? "Mes dépenses" : "My spending",
    project: fr ? "Mon projet" : "My project",
    quotes: fr ? (draft ? "Reprendre les devis" : "Mes devis") : (draft ? "Resume quotes" : "My quotes"),
    map: fr ? "Carte du monde" : "World map",
    room: fr ? "Plan d’espace" : "Room layout",
    review: fr ? "Cartes mémo" : "Flashcards",
    budget: fr ? "Budget mensuel" : "Budget split",
    matrix: fr ? "Matrice de choix" : "Decision matrix",
    projection: fr ? "Simulateur" : "Projection simulator",
    media: fr ? "Galerie média" : "Media board",
  };
  return <>
    <button className="fs-blank-link forma-press" data-testid="open-blank-tools" type="button" ref={anchor}
      aria-haspopup="menu" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <span>{heading}</span><ChevronDown size={14} aria-hidden="true"/>
    </button>
    <Popup anchor={anchor} label={heading} kind="menu" open={open} close={()=>setOpen(false)} testId="blank-tools">
      {EVERYDAY.map((id)=>
        <button type="button" key={id} role="menuitem" className="fs-item forma-press" data-testid={"start-"+id}
          onClick={()=>{setOpen(false);onCreate(id);}}><ToolMark kind={id}/><span>{labels[id]}</span></button>)}
      <hr/>
      {STARTERS.map((id)=>
        <button type="button" key={id} role="menuitem" className="fs-item forma-press" data-testid={"start-"+id}
          onClick={()=>{setOpen(false);onCreate(id as EverydayTool);}}><ToolMark kind={id}/><span>{labels[id]}</span></button>)}
    </Popup>
  </>;
}


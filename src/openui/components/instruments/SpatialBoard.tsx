import { useId, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { Link2, Unlink, Undo2, LocateFixed, RotateCw, AlertTriangle } from "lucide-react";
import { useFormaHost } from "../../hostContext";
import { byKind, collisions, groupPieces, isFitting, movePiece, readLayout, siblings, size, staged, validId, type Piece, type Pieces } from "./spatialModel";
import { SpatialFloor } from "./SpatialFloor";

const entry = z.object({ id:z.string(), label:z.string(), w:z.number().nullable().optional(), h:z.number().nullable().optional(), kind:z.string() });
const fmt = (n:number,fr:boolean) => n.toLocaleString(fr ? "fr-FR":"en-US",{ maximumFractionDigits:3 });

function Length({ value, label, max, onChange, fr, locked }:{
  value:number|null; label:string; max:number; onChange:(v:number|null)=>void; fr:boolean; locked:boolean;
}) {
  const format = (n:number|null) => n===null ? "" : fr ? String(n).replace(".",",") : String(n);
  const [draft,setDraft] = useState<string>();
  const input = draft ?? format(value);
  const n = /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(input.trim()) ? size(Number(input.trim().replace(",","."))) : null;
  const invalid = !!input.trim() && (n===null || n>max);
  return <label>{label}
    <input type="text" inputMode="decimal" value={input} disabled={locked} placeholder="—" maxLength={14}
      aria-invalid={invalid} onChange={event => setDraft(event.currentTarget.value)}
      onBlur={() => { if (!invalid && draft!==undefined) { onChange(n); setDraft(undefined); } }}
      onKeyDown={event => {
        if (event.key==="Enter") { event.preventDefault(); if (!invalid) event.currentTarget.blur(); }
        if (event.key==="Escape") { event.stopPropagation(); setDraft(undefined); }
      }}/>
    {invalid && <span role="alert">{fr?"Maximum ":"Max "}{fmt(max,fr)} m</span>}
  </label>;
}

export const SpatialBoard = defineComponent({
  name:"SpatialBoard",
  description:"An overhead layout in metres. Drag, group and resize named objects, check clashes for measured footprints. Supply real room widthM and heightM. Each item needs unique id, label, w and h in metres (null if unknown), kind object, wall, fixture, zone or door-south/north/east/west. Bind layout to a fresh JSON string state. Never invent sizes.",
  props:z.object({ title:z.string(), widthM:z.number(), heightM:z.number(), items:z.array(entry),
    layout:reactive(z.string()), lang:z.enum(["fr","en"]) }),
  component:({props, bindSource}) => {
    const field=useStateField("layout",props.layout);
    const locked=Boolean(useFormaHost()?.readOnly), uid=useId(), fr=props.lang==="fr";
    const [active,setActive]=useState<string>();
    const [undo,setUndo]=useState<string>();
    const [link,setLink]=useState(false);
    const [preview,setPreview]=useState<{ pieces:Pieces; id:string }>();
    const [rename,setRename]=useState<string>();
    const width=size(props.widthM), height=size(props.heightM);
    const entries=Array.isArray(props.items) ? props.items.filter(item=>item && typeof item.kind==="string") : [];
    const door=entries.find(item => /^door-(north|south|east|west)$/.test(item.kind));
    const items=entries.filter(item => !item.kind.startsWith("door-"))
      .map(item=>({...item,w:item.w??null,h:item.h??null})).sort(byKind);
    const ids=new Set(items.map(item=>item.id));
    if (!width || !height || !items.length || items.length>48 || ids.size!==items.length || items.some(item=>!validId(item.id))) {
      return <section className="fm-spatial" {...bindSource?.()}><h2>{props.title}</h2><p role="status">{fr ?
        "Indique la largeur, la profondeur et le nom des objets à placer." :
        "Enter the room dimensions and name the items to place."}</p></section>;
    }
    const saved=readLayout(field.value);
    const fixed=staged(items,saved.pieces,width,height);
    const draft=preview && items.every(item=>Object.hasOwn(preview.pieces,item.id)) ? preview : undefined;
    const pieces=draft?.pieces ?? fixed;
    const subjects=items.filter(item => !isFitting(item.kind));
    const countable=subjects.length ? subjects : items;
    const current=items.find(item=>item.id===(draft?.id ?? active ?? saved.selected)) ?? countable[0]!;
    const id=current.id, piece=pieces[id]!, confirmed=fixed[id]!.placed;
    const name=(key:string) => pieces[key]?.name || items.find(item=>item.id===key)?.label || key;
    const placed=countable.filter(item=>fixed[item.id]?.placed).length;
    const fittings=subjects.length ? items.filter(item=>isFitting(item.kind)) : [];
    const fitted=fittings.filter(item=>fixed[item.id]?.placed).length;
    const pairs=collisions(pieces);
    const missing=items.filter(item=>!pieces[item.id]?.w || !pieces[item.id]?.h).length;
    const outside=items.find(({id:key})=>(pieces[key]?.w ?? 0)>width || (pieces[key]?.h ?? 0)>height);
    const combined=siblings(pieces,id);
    function save(next:Pieces, selected = id) {
      if (locked) return;
      const raw=JSON.stringify({pieces:next,selected});
      if (field.value!==raw) { setUndo(field.value); field.setValue(raw); }
      setActive(selected); setLink(false);
    }
    function edit(changes:Partial<Piece>) {
      const updated={...fixed[id]!, ...changes};
      save(staged(items,{...fixed,[id]:updated},width!,height!));
    }
    function select(key:string) {
      if (locked) return;
      setRename(undefined);
      if (link && id!==key) save(groupPieces(fixed,id,key));
      else { setLink(false); setActive(key); }
    }
    const arrowTip=fr?"Glisse un objet ou déplace-le avec les flèches.":"Drag an item or move it with the arrow keys.";
    const note=pairs[0] ? name(pairs[0][0])+" / "+name(pairs[0][1])+(fr?" : chevauchement":" overlap")+
      (pairs.length>1 ? " +"+(pairs.length-1) : "") :
      outside ? name(outside.id)+(fr?" : dépasse les limites":" exceeds boundaries") :
      missing ? (fr?"Chevauchements vérifiés pour les objets mesurés uniquement.":"Only measured items are checked for overlaps.") :
      items.every(item=>pieces[item.id]?.placed) ? (fr?"Aucun chevauchement.":"No overlaps.") :
      (fr?"Les pointillés indiquent un emplacement possible.":"Dashed lines show a possible placement.");
    return <section className="fm-spatial" data-testid="spatial-board" aria-labelledby={uid} {...bindSource?.()}>
      <div className="fm-spatial-head">
        <h2 id={uid}>{props.title}</h2>
        <button type="button" className="forma-press" data-testid="spatial-undo" aria-label={fr?"Annuler dans le plan":"Undo on plan"}
          disabled={locked || undo===undefined} onClick={()=>{
            if (undo===undefined) return;
            field.setValue(undo); setUndo(undefined); setActive(undefined); setLink(false); setRename(undefined);
          }}><Undo2 size={17}/></button>
      </div>
      <div className="fm-spatial-grid" data-gesture={draft!==undefined}>
        <SpatialFloor items={items} width={width} height={height} door={door} current={id} members={combined}
          pieces={pieces} base={fixed} clashes={pairs} fr={fr} locked={locked} link={link}
          select={select} onPreview={setPreview} save={save}>
          <div className="fm-rack-label" aria-live="polite" aria-atomic="true">
            <span data-testid="spatial-count">{fr?"Objets":"Items"} <b>{placed}/{countable.length}</b></span>
            {fittings.length>0 && <span>{fr?"Équipements":"Fittings"} <b>{fitted}/{fittings.length}</b></span>}
          </div>
        </SpatialFloor>
        <div className="fm-spatial-inspector">
          <div className="fm-location">
            <span className="fm-location-state" data-placed={confirmed}>
              {draft ? fr?"En main":"Moving" : confirmed ? fr?"En place":"Placed" : fr?"À placer":"To place"}
            </span>
            <span>{draft || confirmed ? "X "+fmt(piece.x,fr)+" · Y "+fmt(piece.y,fr)+" m" :
              fr?"Glisse ou touche le plan":"Drag or tap the plan"}</span>
          </div>
          <div className="fm-spatial-name">
            <input key={id} aria-label={fr?"Nom de l’objet":"Object name"} maxLength={64} disabled={locked}
              value={rename ?? name(id)} onChange={e=>setRename(e.currentTarget.value)}
              onBlur={()=>{ if(rename?.trim() && rename.trim()!==name(id)) edit({name:rename.trim()});setRename(undefined); }}
              onKeyDown={e=>{ if(e.key==="Enter"){e.preventDefault(); e.currentTarget.blur();} if(e.key==="Escape"){e.stopPropagation();setRename(undefined);} }}/>
            <button type="button" className="forma-press" disabled={locked || !piece.w || !piece.h || piece.w>height || piece.h>width}
              aria-label={fr?"Tourner de 90 degrés":"Rotate 90 degrees"} onClick={()=>edit({w:piece.h,h:piece.w})}><RotateCw size={17}/></button>
          </div>
          <div className="fm-spatial-actions">
            <button type="button" disabled={locked} className="forma-press" data-primary={!confirmed} data-testid="spatial-place"
              onClick={()=>confirmed ? edit({placed:false,group:undefined}) : save(movePiece(fixed,id,piece.x,piece.y,width,height))}>
              <LocateFixed size={15}/>{confirmed ? fr?"Retirer du plan":"Unplace" : fr?"Placer ici":"Place here"}</button>
            {items.length>1 && <button type="button" className="forma-press" data-testid="spatial-pair"
              disabled={locked} aria-pressed={link} onClick={()=>combined.length>1 ? save(groupPieces(fixed,id)) : setLink(!link)}>
              {combined.length>1 ? <Unlink size={15}/> : <Link2 size={15}/>}
              {combined.length>1 ? fr?"Délier":"Unlink" : link ? fr?"Annuler":"Cancel" : fr?"Lier":"Link"}
            </button>}
          </div>
          <p className="fm-spatial-status" aria-live="polite" data-testid="spatial-conflicts" data-conflicts={pairs.length}
            data-warning={!!pairs.length || !!outside}>{(pairs.length>0 || outside) && <AlertTriangle size={16}/>}{note}</p>
          <p className="fm-format-note">{piece.w && piece.h ? (fr?"Dimensions au sol":"Footprint") : fr?"Format non renseigné":"Size not provided"}</p>
          <div className="fm-spatial-sizes" key={id}>
            <Length label={fr?"Largeur (m)":"Width (m)"} fr={fr} max={width} locked={locked} value={piece.w} onChange={w=>edit({w})}/>
            <Length label={fr?"Profondeur (m)":"Depth (m)"} fr={fr} max={height} locked={locked} value={piece.h} onChange={h=>edit({h})}/>
          </div>
          <p className="fm-spatial-tip">{link ? fr?"Sélectionne le deuxième objet.":"Select a second item." : combined.length>1 ?
            combined.map(name).join(" + ") : arrowTip}</p>
        </div>
      </div>
    </section>;
  },
});

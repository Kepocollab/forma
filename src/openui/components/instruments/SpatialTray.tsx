import { Fragment, type ButtonHTMLAttributes } from "react";
import { isFitting, type Item, type Pieces } from "./spatialModel";

type Props = {
  items:Item[]; width:number; height:number; pieces:Pieces; base:Pieces; members:string[];
  clashes:[string,string][]; current:string; fr:boolean;
  actions:(id:string,rack:boolean)=>ButtonHTMLAttributes<HTMLButtonElement>;
};

// Symbols never purport to be measured dimensions or an image of the object.
function SymbolMark({kind,index}:{kind:string; index:number}) {
  return <span aria-hidden="true" className="fm-piece-mark">
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      {kind==="wall" ? <path d="M3 11H29V21H3ZM3 16H29"/> :
        kind==="fixture" ? <path d="M6 7H26Q28 7 28 9V23Q28 25 26 25H6Q4 25 4 23V9Q4 7 6 7ZM8 10V22M24 10V22"/> :
        kind==="zone" ? <><circle cx="16" cy="16" r="13" strokeDasharray="4 3"/><circle cx="16" cy="16" r="5"/></> :
        <path d="M5 2H21L27 8V30H5ZM21 2V8H27"/>}
    </svg>
    {kind==="object" && <span>{index+1}</span>}
  </span>;
}

/**
 * Each item owns one button across both coordinate systems. A second handle
 * stays in its rack slot when on the floor, for overlapping items and groups.
 * The same DOM node keeps focus and pointer capture through a placement.
 */
export function SpatialTray({items,width,height,pieces,base,members,clashes,current,fr,actions}:Props) {
  return <>{items.map((item,index)=>{
    const id=item.id, p=pieces[id]!;
    const kind=isFitting(item.kind)?item.kind:"object";
    const selected=id===current, conflict=clashes.some(pair=>pair.includes(id));
    const measured=p.w!==null && p.h!==null;
    const label=p.name || item.label;
    const confirmed=base[id]!.placed;
    const inHand=pieces!==base && members.includes(id);
    const position=inHand?"preview":confirmed?"placed":selected?"proposal":"reserve";
    const rack=position==="reserve";
    const style=rack ? undefined : {
      left:"calc(50% + var(--room-span) * "+(p.x/width-.5)+")", top:(100*p.y/height)+"%",
      ...(measured ? {width:"calc(var(--room-span) * "+Math.min(1,p.w!/width)+")",height:Math.min(100,p.h!*100/height)+"%"} : {}),
    };
    const state=conflict ? fr?"Chevauchement":"Overlap" : inHand ? fr?"En déplacement":"Moving" :
      confirmed ? fr?"En place":"Placed" :
      selected ? fr?"Position proposée":"Suggested position" : fr?"En réserve":"In reserve";
    const mark=<SymbolMark kind={kind} index={index}/>;
    return <Fragment key={id}>
      <button type="button" className={rack?"fm-object fm-slot":"fm-object fm-plot"} style={style}
        data-testid={"spatial-item-"+id} data-position={position} data-kind={kind}
        aria-label={label} aria-description={state} title={label} aria-pressed={selected}
        data-confirmed={confirmed} data-measured={measured} data-member={members.includes(id)}
        data-hit={conflict} data-x={p.x} data-y={p.y} {...actions(id,rack)}>
        {rack ? <span data-testid={"spatial-card-"+id}>{mark}</span> : mark}
      </button>
      {!rack && <button type="button" className="fm-slot" data-testid={"spatial-card-"+id}
        aria-label={(fr?"Choisir ":"Select ")+label} aria-description={state} title={label}
        aria-pressed={selected} data-confirmed={confirmed} data-hit={conflict} data-member={members.includes(id)}
        {...actions(id,true)}>{mark}</button>}
    </Fragment>;
  })}</>;
}

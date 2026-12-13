import { useId, useRef, type ButtonHTMLAttributes, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { movePiece, type Item, type Pieces } from "./spatialModel";
import { SpatialTray } from "./SpatialTray";

type Props = {
  width:number; height:number; items:Item[]; current:string; members:string[]; fr:boolean;
  pieces:Pieces; base:Pieces; clashes:[string,string][]; door?:Pick<Item,"kind">; locked:boolean; link:boolean;
  select:(id:string)=>void; save:(next:Pieces,key:string)=>void;
  onPreview:(next:{ pieces:Pieces; id:string }|undefined)=>void; children:ReactNode;
};
type Drag = {
  pointer:number; id:string; x:number; y:number; ox:number; oy:number;
  rack:boolean; moved:boolean; target:HTMLButtonElement;
};

const arrows:Record<string,[number,number]>={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};

function entrance(door:Props["door"],fr:boolean) {
  const pos=door?.kind.split("-")[1] ?? "";
  const labels:Record<string,string> = fr ? {east:"Est",west:"Ouest",north:"Nord",south:"Sud"} :
    {east:"East",west:"West",north:"North",south:"South"};
  return labels[pos] ? <span className="fm-entry" data-side={pos}>
    {fr?"Entrée · ":"Entry · "}{labels[pos]}</span> : null;
}

export function SpatialFloor({width,height,items,current,members,fr,pieces,base,clashes,door,locked,link,select,onPreview,save,children}:Props) {
  const plane=useRef<HTMLDivElement>(null), drag=useRef<Drag|null>(null);
  const skipClick=useRef(false);
  const marker=useId(), grid=useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const selected=pieces[current]!;
  const step=Math.min(.1,Math.min(width,height)/10);
  const format=(n:number)=>n.toLocaleString(fr?"fr-FR":"en-US",{maximumSignificantDigits:6});
  const span=Math.min(960,590*width/height);
  const unit=Math.max(1,Math.ceil(Math.max(width,height)/20));

  function begin(e:PointerEvent<HTMLButtonElement>, id:string, rack:boolean) {
    if (e.button!==0 || !e.isPrimary || drag.current || locked || link || !plane.current) return;
    skipClick.current=false;
    const rect=plane.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { return; }
    e.currentTarget.focus({preventScroll:true});
    // Keep the grab point, even when a rack button becomes a footprint.
    const box=e.currentTarget.getBoundingClientRect();
    drag.current={id,rack,pointer:e.pointerId,x:e.clientX,y:e.clientY,moved:false,target:e.currentTarget,
      ox:(e.clientX-box.left-box.width/2)*width/rect.width,
      oy:(e.clientY-box.top-box.height/2)*height/rect.height};
  }

  function stop(pointer?:number) {
    const d=drag.current;
    if (!d || (pointer!==undefined && d.pointer!==pointer)) return;
    d.target.style.removeProperty("--rack-travel");
    drag.current=null;
    skipClick.current=d.moved;
    onPreview(undefined);
  }

  function move(e:PointerEvent<HTMLButtonElement>,finish=false) {
    const d=drag.current;
    if (!d || e.pointerId!==d.pointer || e.currentTarget!==d.target) return;
    if (locked || link || !plane.current || !base[d.id]) return stop();
    const dx=e.clientX-d.x, dy=e.clientY-d.y;
    if (!d.moved && Math.abs(dx)+Math.abs(dy)<3) { if (finish) stop(); return; }
    d.moved=true;
    // The plane may have moved beneath a finger (scroll or resize). Never integrate deltas.
    const r=plane.current.getBoundingClientRect();
    if (!r.width || !r.height) return stop();
    const x=(e.clientX-r.left)/r.width, y=(e.clientY-r.top)/r.height;
    if (d.rack) {
      // Only a rack slot uses this offset. The plane takes over in the same paint
      // as the preview, never flashing the button back in its original slot.
      d.target.style.setProperty("--rack-travel","translate3d("+dx+"px,"+dy+"px,0)");
      if (x<0 || x>1 || y<0 || y>1) {
        if (finish) return stop();
        onPreview(undefined);
        return;
      }
    }
    const next=movePiece(base,d.id,x*width-d.ox,y*height-d.oy,width,height);
    if (finish) { stop(); save(next,d.id); } else onPreview({pieces:next,id:d.id});
  }

  function actions(id:string, rack:boolean):ButtonHTMLAttributes<HTMLButtonElement> {
    return {
      disabled:locked, "aria-describedby":marker,
      onClick:e=>{
        e.stopPropagation();
        if (!locked && (!skipClick.current || e.detail===0 || link)) select(id);
        skipClick.current=false;
      },
      onPointerDown:e=>begin(e,id,rack), onPointerMove:e=>move(e), onPointerUp:e=>move(e,true),
      onLostPointerCapture:e=>stop(e.pointerId), onPointerCancel:e=>stop(e.pointerId),
      onBlur:e=>{ if (drag.current?.target===e.currentTarget) stop(); },
      onKeyDown:e=>{
        if (e.key==="Escape" && drag.current) { e.preventDefault(); e.stopPropagation(); stop(); return; }
        if (locked || link || drag.current) return;
        const p=base[id]!;
        if (e.key==="Enter" && !rack) { e.preventDefault(); save(movePiece(base,id,p.x,p.y,width,height),id); return; }
        const delta=arrows[e.key];
        if (!delta) return;
        e.preventDefault(); e.stopPropagation();
        const unit=e.shiftKey?step*5:step;
        save(movePiece(base,id,p.x+unit*delta[0],p.y+unit*delta[1],width,height),id);
      },
    };
  }

  return <div className="fm-floor-mat">
    <div className="fm-floor" data-testid="spatial-floor" style={{"--room-span":"min(100%, "+span+"px)"} as CSSProperties}>
      <div className="fm-plane" data-testid="spatial-plane" ref={plane} data-door={door?.kind.slice(5)}
        style={{aspectRatio:width+"/"+height}} onClick={e=>{
          if (e.target!==e.currentTarget || locked || link || drag.current) return;
          const r=e.currentTarget.getBoundingClientRect();
          if (r.width && r.height) save(movePiece(base,current,(e.clientX-r.left)*width/r.width,(e.clientY-r.top)*height/r.height,width,height),current);
        }}>
        <svg className="fm-plan-drawing" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs><pattern id={grid} width={unit} height={unit} patternUnits="userSpaceOnUse">
            <path d={`M ${unit} 0 H 0 V ${unit}`} vectorEffect="non-scaling-stroke" />
          </pattern></defs>
          <rect width={width} height={height} fill={`url(#${grid})`}/>
          <path className="fm-crosshair" d={`M0 ${selected.y}H${width} M${selected.x} 0V${height}`}
            strokeDasharray="3 4" vectorEffect="non-scaling-stroke"/>
        </svg>
        <span className="fm-floor-width">{format(width)} m</span><span className="fm-floor-height">{format(height)} m</span>
        {entrance(door,fr)}
      </div>
      <span id={marker} className="sr-only">{fr?"Flèches : déplacer. Entrée : sélectionner, puis placer.":"Arrow keys: move. Enter: select, then place."}</span>
      {children}
      <SpatialTray {...{items,pieces,base,members,clashes,current,fr,width,height,actions}}/>
    </div>
  </div>;
}

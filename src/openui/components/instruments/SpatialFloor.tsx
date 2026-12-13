import { useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { movePiece, type Item, type Pieces } from "./spatialModel";
import { measureClearances, snapPieceToGuides, type ClearanceTick, type GuideLine } from "./spatialGuides";
import { SpatialTray } from "./SpatialTray";
import "./spatialGuides.css";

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
type GuideOverlay = { width:number; height:number; guides:GuideLine[]; clearances:ClearanceTick[]; measured:boolean };

const clamp = (n:number, min:number, max:number) => min > max ? (min + max) / 2 : Math.max(min, Math.min(max, n));

function SpatialGuidesSvg({overlay,roomWidth,roomHeight}:{overlay:GuideOverlay; roomWidth:number; roomHeight:number}) {
  const sx = overlay.width / roomWidth, sy = overlay.height / roomHeight;
  return <svg className="fm-guides" data-testid="spatial-guides" viewBox={`0 0 ${overlay.width} ${overlay.height}`} aria-hidden="true">
    {overlay.guides.map((g, i) => g.axis === "x"
      ? <line key={`g-${i}`} className="fm-guide-line" data-kind={g.kind} x1={g.pos * sx} y1={g.from * sy} x2={g.pos * sx} y2={g.to * sy} />
      : <line key={`g-${i}`} className="fm-guide-line" data-kind={g.kind} x1={g.from * sx} y1={g.pos * sy} x2={g.to * sx} y2={g.pos * sy} />)}
    {overlay.clearances.map((t) => {
      const x1 = t.x1 * sx, y1 = t.y1 * sy, x2 = t.x2 * sx, y2 = t.y2 * sy;
      const horiz = t.side === "left" || t.side === "right";
      const pxLen = Math.hypot(x2 - x1, y2 - y1);
      const pillW = Math.max(40, t.label.length * 7.2 + 14), pillH = 20;
      const u = overlay.measured ? 0.5 : (t.side === "left" || t.side === "top" ? 0.35 : 0.65);
      const cx = clamp(x1 + (x2 - x1) * u, pillW / 2 + 4, overlay.width - pillW / 2 - 4);
      const cy = clamp(y1 + (y2 - y1) * u, pillH / 2 + 4, overlay.height - pillH / 2 - 4);
      return <g key={t.side}>
        <line className="fm-guide-clear" x1={x1} y1={y1} x2={x2} y2={y2} />
        <line className="fm-guide-clear" x1={horiz ? x1 : x1 - 3} y1={horiz ? y1 - 3 : y1} x2={horiz ? x1 : x1 + 3} y2={horiz ? y1 + 3 : y1} />
        <line className="fm-guide-clear" x1={horiz ? x2 : x2 - 3} y1={horiz ? y2 - 3 : y2} x2={horiz ? x2 : x2 + 3} y2={horiz ? y2 + 3 : y2} />
        {pxLen >= (overlay.measured ? 26 : 64) && <g className="fm-guide-pill" transform={`translate(${cx}, ${cy})`}>
          <rect x={-pillW / 2} y={-pillH / 2} width={pillW} height={pillH} rx={6} />
          <text textAnchor="middle" dominantBaseline="central">{t.label}</text>
        </g>}
      </g>;
    })}
  </svg>;
}

const arrows:Record<string,[number,number]>={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};

function entrance(door:Props["door"],fr:boolean) {
  const pos=door?.kind.split("-")[1] ?? "";
  const labels:Record<string,string> = fr ? {east:"Est",west:"Ouest",north:"Nord",south:"Sud"} :
    {east:"East",west:"West",north:"North",south:"South"};
  return labels[pos] ? <span className="fm-entry" data-side={pos}>
    {fr?"Entrée · ":"Entry · "}{labels[pos]}</span> : null;
}

function doorGeometry(side: string, width: number, height: number) {
  const span = Math.min(0.95, Math.min(width, height) * 0.24, Math.max(width, height) * 0.2);
  if (span <= 0.05) return null;
  if (side === "south") {
    const x1 = width / 2 - span / 2, x2 = width / 2 + span / 2;
    return { jamb: `M${x1} ${height}H${x2}`, leaf: `M${x1} ${height}V${height - span}`, arc: `M${x1} ${height - span}A${span} ${span} 0 0 1 ${x2} ${height}` };
  }
  if (side === "north") {
    const cx = width * 0.2, x1 = Math.max(0.05, cx - span / 2), x2 = Math.min(width - 0.05, x1 + span);
    const r = x2 - x1;
    return { jamb: `M${x1} 0H${x2}`, leaf: `M${x1} 0V${r}`, arc: `M${x1} ${r}A${r} ${r} 0 0 0 ${x2} 0` };
  }
  if (side === "east") {
    const y1 = height / 2 - span / 2, y2 = height / 2 + span / 2;
    return { jamb: `M${width} ${y1}V${y2}`, leaf: `M${width} ${y1}H${width - span}`, arc: `M${width - span} ${y1}A${span} ${span} 0 0 0 ${width} ${y2}` };
  }
  if (side === "west") {
    const y1 = height / 2 - span / 2, y2 = height / 2 + span / 2;
    return { jamb: `M0 ${y1}V${y2}`, leaf: `M0 ${y1}H${span}`, arc: `M${span} ${y1}A${span} ${span} 0 0 1 0 ${y2}` };
  }
  return null;
}

export function SpatialFloor({width,height,items,current,members,fr,pieces,base,clashes,door,locked,link,select,onPreview,save,children}:Props) {
  const plane=useRef<HTMLDivElement>(null), drag=useRef<Drag|null>(null);
  const skipClick=useRef(false);
  const [guideOverlay,setGuideOverlay]=useState<GuideOverlay|null>(null);
  const marker=useId(), grid=useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const selected=pieces[current]!;
  const step=Math.min(.1,Math.min(width,height)/10);
  const format=(n:number)=>n.toLocaleString(fr?"fr-FR":"en-US",{maximumSignificantDigits:6});
  const span=Math.min(960,590*width/height);
  const unit=Math.max(1,Math.ceil(Math.max(width,height)/20));
  const doorSide=door?.kind.slice(5) ?? "";
  const doorArc=doorSide ? doorGeometry(doorSide, width, height) : null;

  function begin(e:PointerEvent<HTMLButtonElement>, id:string, rack:boolean) {
    if (e.button!==0 || !e.isPrimary || drag.current || locked || link || !plane.current) return;
    skipClick.current=false;
    const rect=plane.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { return; }
    e.currentTarget.focus({preventScroll:true});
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
    setGuideOverlay(null);
    onPreview(undefined);
  }

  function move(e:PointerEvent<HTMLButtonElement>,finish=false) {
    const d=drag.current;
    if (!d || e.pointerId!==d.pointer || e.currentTarget!==d.target) return;
    if (locked || link || !plane.current || !base[d.id]) return stop();
    const dx=e.clientX-d.x, dy=e.clientY-d.y;
    if (!d.moved && Math.abs(dx)+Math.abs(dy)<3) { if (finish) stop(); return; }
    d.moved=true;
    const r=plane.current.getBoundingClientRect();
    if (!r.width || !r.height) return stop();
    const x=(e.clientX-r.left)/r.width, y=(e.clientY-r.top)/r.height;
    if (d.rack) {
      d.target.style.setProperty("--rack-travel","translate3d("+dx+"px,"+dy+"px,0)");
      if (x<0 || x>1 || y<0 || y>1) {
        if (finish) return stop();
        setGuideOverlay(null);
        onPreview(undefined);
        return;
      }
    }
    const rawX=x*width-d.ox, rawY=y*height-d.oy;
    const snapped=snapPieceToGuides(base,d.id,rawX,rawY,width,height,{disabled:e.altKey});
    const next=movePiece(base,d.id,snapped.x,snapped.y,width,height);
    if (finish) { stop(); save(next,d.id); }
    else {
      const mp=next[d.id];
      const hw=(mp?.w ?? 0)/2, hh=(mp?.h ?? 0)/2;
      const guides=snapped.guides.filter(g=>g.axis==="x"
        ? [0,-hw,hw].some(off=>Math.abs((mp?.x ?? snapped.x)+off-g.pos)<=1e-3)
        : [0,-hh,hh].some(off=>Math.abs((mp?.y ?? snapped.y)+off-g.pos)<=1e-3));
      setGuideOverlay({width:r.width,height:r.height,guides,clearances:measureClearances(next,d.id,width,height,fr),
        measured:Boolean(mp && mp.w!==null && mp.h!==null)});
      onPreview({pieces:next,id:d.id});
    }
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
      onLostPointerCapture:e=>move(e,true), onPointerCancel:e=>stop(e.pointerId),
      onBlur:e=>{ if (drag.current?.target===e.currentTarget) stop(); },
      onKeyDown:e=>{
        if (e.key==="Escape" && drag.current) { e.preventDefault(); e.stopPropagation(); stop(); return; }
        if (locked || link || drag.current) return;
        const p=base[id]!;
        if (e.key==="Enter" && !rack) { e.preventDefault(); save(movePiece(base,id,p.x,p.y,width,height),id); return; }
        const delta=arrows[e.key];
        if (!delta) return;
        e.preventDefault(); e.stopPropagation();
        const unitStep=e.shiftKey?step*5:step;
        save(movePiece(base,id,p.x+unitStep*delta[0],p.y+unitStep*delta[1],width,height),id);
      },
    };
  }

  return <div className="fm-floor-mat">
    <div className="fm-floor" data-testid="spatial-floor" style={{"--room-span":"min(100%, "+span+"px)"} as CSSProperties}>
      <div className="fm-stage" style={{aspectRatio:width+"/"+height}}>
        <div className="fm-plane" data-testid="spatial-plane" ref={plane} data-door={doorSide || undefined}
          onClick={e=>{
            if (e.target!==e.currentTarget || locked || link || drag.current) return;
            const r=e.currentTarget.getBoundingClientRect();
            if (r.width && r.height) save(movePiece(base,current,(e.clientX-r.left)*width/r.width,(e.clientY-r.top)*height/r.height,width,height),current);
          }}>
          <svg className="fm-plan-drawing" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <pattern id={`${grid}-sub`} width={unit / 2} height={unit / 2} patternUnits="userSpaceOnUse">
                <path className="fm-grid-sub" d={`M ${unit / 2} 0 H 0 V ${unit / 2}`} vectorEffect="non-scaling-stroke" />
              </pattern>
              <pattern id={grid} width={unit} height={unit} patternUnits="userSpaceOnUse">
                <rect width={unit} height={unit} fill={`url(#${grid}-sub)`} />
                <path className="fm-grid-major" d={`M ${unit} 0 H 0 V ${unit}`} vectorEffect="non-scaling-stroke" />
              </pattern>
            </defs>
            <rect width={width} height={height} fill={`url(#${grid})`}/>
            <path className="fm-crosshair" d={`M0 ${selected.y}H${width} M${selected.x} 0V${height}`}
              strokeDasharray="3 4" vectorEffect="non-scaling-stroke"/>
            {doorArc && <g className="fm-door-group">
              <path className="fm-door-swing" d={doorArc.arc} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
              <path className="fm-door-leaf" d={doorArc.leaf} vectorEffect="non-scaling-stroke" />
              <path className="fm-door-jamb" d={doorArc.jamb} vectorEffect="non-scaling-stroke" />
            </g>}
          </svg>
          {guideOverlay && pieces!==base && <SpatialGuidesSvg overlay={guideOverlay} roomWidth={width} roomHeight={height}/>}
        </div>
        <span className="fm-floor-width">{format(width)} m</span>
        <span className="fm-floor-height">{format(height)} m</span>
        {entrance(door,fr)}
      </div>
      <span id={marker} className="sr-only">{fr?"Flèches : déplacer. Entrée : sélectionner, puis placer.":"Arrow keys: move. Enter: select, then place."}</span>
      {children}
      <SpatialTray {...{items,pieces,base,members,clashes,current,fr,width,height,actions}}/>
    </div>
  </div>;
}

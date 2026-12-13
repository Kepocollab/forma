import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";

export const boundDay = (n:number,max:number) => Math.min(max,Math.max(0,Number.isFinite(n)?n:0));
type Grip = { id:number; x:number; y:number; start:number; max:number; pitch:number; edge:boolean; moved:boolean; host:HTMLDivElement };

export function dragDay(start:number, from:number, to:number, span:number, max:number) {
  return boundDay(start + (from-to)*max/Math.max(1,span),max);
}
export function tapDay(y:number, bottom:number, span:number, max:number) {
  return Math.round(boundDay((bottom-y)*max/Math.max(1,span),max));
}
export function ticksForDays(max:number) {
  const step=[1,2,5,10,15,20,25,50,100].find(n=>max/n<=9) ?? 100;
  const values=[0];
  for(let n=step;n<max-step*.37;n+=step) values.push(n);
  values.push(max);
  return values.map(n=>({ n, major:n===max || n%(step*2)===0 }));
}

export function useDayGrip(value:number,max:number,disabled:boolean,write:(next:number)=>void) {
  const pointer=useRef<Grip|null>(null);
  const [ghost,setGhost]=useState<{ n:number; holding:boolean }>();
  const axis=useRef<HTMLDivElement>(null);
  const plate=useRef<HTMLDivElement>(null);
  const slider=useRef<HTMLInputElement>(null);
  type PlotEvent = PointerEvent<HTMLDivElement>;

  function cancel() {
    const held=pointer.current;
    if (!held) return;
    pointer.current=null;
    setGhost(undefined);
    if (held.host.hasPointerCapture(held.id)) held.host.releasePointerCapture(held.id);
  }
  function hasChanged(grip:Grip) { return disabled || grip.start!==value || grip.max!==max; }
  useLayoutEffect(()=>{
    if (pointer.current && hasChanged(pointer.current)) cancel();
  },[value,max,disabled]);

  function down(e:PlotEvent) {
    if (disabled || !e.isPrimary || e.button!==0 || pointer.current || !axis.current || !plate.current) return;
    const bar=axis.current.getBoundingClientRect(), h=plate.current.getBoundingClientRect();
    if (!bar.height) return;
    const edge=e.clientX>=h.left && e.clientX<=h.right && e.clientY>=h.top && e.clientY<=h.bottom;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { return; }
    e.preventDefault();
    slider.current?.focus({preventScroll:true});
    pointer.current={id:e.pointerId,x:e.clientX,y:e.clientY,start:value,max,pitch:bar.height,edge,moved:false,host:e.currentTarget};
    if (edge) setGhost({n:value,holding:true});
  }
  function movement(e:PlotEvent,held:Grip) {
    if (hasChanged(held)) { cancel(); return undefined; }
    held.moved ||= Math.abs(e.clientY-held.y)>=3 || Math.abs(e.clientX-held.x)>=5;
    if (!held.moved) return held.edge ? held.start : undefined;
    // Render absolute displacement from the grab point, never accumulated deltas.
    return dragDay(held.start,held.y,e.clientY,held.pitch,held.max);
  }
  function move(e:PlotEvent) {
    const held=pointer.current;
    if (!held || held.id!==e.pointerId) return;
    const next=movement(e,held);
    if (next!==undefined) setGhost({n:next,holding:true});
  }
  function release(e:PlotEvent) {
    const held=pointer.current;
    if (!held || held.id!==e.pointerId) return;
    const sample=movement(e,held), rect=axis.current?.getBoundingClientRect();
    if (hasChanged(held)) return cancel();
    cancel();
    if (sample!==undefined) write(Math.round(sample));
    else if (rect && e.clientY>=held.y-3 && e.clientY<=held.y+3)
      write(tapDay(e.clientY,rect.bottom,rect.height,max));
  }
  function discard(e:PlotEvent) { if (e.pointerId===pointer.current?.id) cancel(); }

  return { axis,plate,slider,visual:ghost?.n??value,held:ghost?.holding??false,cancel,
    plotEvents:{onPointerDown:down,onPointerMove:move,onPointerUp:release,onPointerCancel:discard,onLostPointerCapture:release} };
}

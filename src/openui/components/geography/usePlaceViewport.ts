import { useLayoutEffect, useRef, useState } from "react";
import { readTabView, writeTabView } from "@/engine/tabDraft";

export type MapOwner = { space:string; symbol:string };
type Zoom = 1|2|4|8|16;
type Point = { x:number; y:number };
type View = { zoom:Zoom; panXRatio:number; panYRatio:number };
const fit: View = { zoom:1, panXRatio:0, panYRatio:0 };
const fraction = (value:number, size:number) => size > 0 ? Math.max(0,Math.min(1,value/size)) : 0;

/** Keep a viewport, not a location history. No label, geography, file or coordinate
 * enters the same-tab preference. A cancelled drag leaves the saved frame intact. */
export function usePlaceViewport(owner:MapOwner|undefined, size:{width:number;height:number}, request:number, point?:Point) {
  const [frame, setFrame] = useState(() => owner ? readTabView(owner.space,"map-view",owner.symbol) ?? fit : fit);
  // Hydrating the saved selection is not a user request to discard a pan.
  const focus = useRef(request);
  const { width,height }=size;
  const { zoom,panXRatio,panYRatio } = frame;
  const offset = { x:panXRatio*(zoom-1)*width, y:panYRatio*(zoom-1)*height };
  const set = (next:View, save:boolean) => {
    setFrame(next);
    if (owner && save) writeTabView(owner.space,"map-view",owner.symbol,next.zoom===1 ? null : next);
  };
  function pan({x,y}:Point, save=true) {
    set({zoom,panXRatio:fraction(x,width*(zoom-1)),panYRatio:fraction(y,height*(zoom-1))},save);
  }
  function focusOn(next:Zoom) {
    if (next===1) { set(fit,true); return; }
    const x=point?.x ?? width/2, y=point?.y ?? height/2;
    set({
      zoom:next,
      panXRatio:fraction(next*x-width/2,width*(next-1)),
      panYRatio:fraction(next*y-height/2,height*(next-1)),
    },true);
  }
  useLayoutEffect(()=>{
    if (focus.current === request) return;
    focus.current=request;
    if (point && zoom>1) focusOn(zoom);
  });
  return { zoom,offset,pan,fit:()=>focusOn(1),
    closer:()=>focusOn(Math.min(16,zoom*2) as Zoom), farther:()=>focusOn(Math.max(1,zoom/2) as Zoom) };
}

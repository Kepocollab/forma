import { useRef, type PointerEvent } from "react";

/** Rotate in direct proportion to horizontal travel. The browser owns vertical scrolling. */
export function usePaperTurn(identity: string | undefined, back:boolean, change:()=>void) {
  type FlipEvent = PointerEvent<HTMLButtonElement>;
  const turn=useRef<{ id:number; card?:string; width:number; x:number; y:number; started:boolean; startBack:boolean; distance:number } | null>(null);
  const swallowClick=useRef(false);
  function down(e:FlipEvent) {
    if (e.currentTarget.disabled || !e.isPrimary || e.button!==0) return;
    swallowClick.current=false;
    const rect=e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { return; }
    turn.current={id:e.pointerId, card:identity, width:rect.width,x:e.clientX,y:e.clientY,
      started:false,startBack:back,distance:0};
  }
  function move(e:FlipEvent) {
    const hold=turn.current;
    if (!hold || hold.id!==e.pointerId) return;
    const dx=e.clientX-hold.x;
    if (hold.card!==identity || hold.startBack!==back || e.currentTarget.disabled) return end(e,false);
    if (!hold.started) {
      if (Math.abs(dx)<5) return;
      if (Math.abs(dx)<Math.abs(e.clientY-hold.y)) return end(e,false);
      hold.started=true;
      swallowClick.current=true;
      e.currentTarget.setAttribute("data-turning","true");
    }
    const distance=Math.min(1,Math.abs(dx)/Math.min(260,hold.width*.6));
    hold.distance=distance;
    // The front and the reverse use the same axle; releasing near the origin restores it.
    e.currentTarget.style.setProperty("--paper-angle",180*(hold.startBack?1-distance:distance)+"deg");
  }
  function end(e:FlipEvent,commit:boolean) {
    const hold=turn.current;
    if (!hold || hold.id!==e.pointerId) return;
    turn.current=null;
    e.currentTarget.removeAttribute("data-turning");
    e.currentTarget.style.removeProperty("--paper-angle");
    if (hold.started && commit && hold.distance>=.43 && identity===hold.card && back===hold.startBack) change();
  }
  return {
    onPointerDown:down,onPointerMove:move,onPointerUp:(e:FlipEvent)=>end(e,true),
    onLostPointerCapture:(e:FlipEvent)=>end(e,false),onPointerCancel:(e:FlipEvent)=>end(e,false),
    onClick:(e:{detail:number})=>{
      if (!swallowClick.current || !e.detail) change();
      swallowClick.current=false;
    },
  };
}

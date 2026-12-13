import { useLayoutEffect, useRef } from "react";

/**
 * A trace of the prior mark. The actual value and its current geometry never
 * enter this animation: only the short, neutral after-image can fade.
 */
export function useFactTrace<T extends HTMLElement | SVGElement, Value=number>(value:Value, place:(mark:T, previous:Value, current:Value)=>boolean|void) {
  const ref=useRef<T>(null);
  const last=useRef(value);
  useLayoutEffect(()=>{
    const previous=last.current;
    last.current=value;
    const mark=ref.current;
    if (!mark || previous===value || typeof mark.animate!=="function") return;
    const motion=typeof window.matchMedia==="function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    if (motion?.matches) return;
    if (place(mark,previous,value)===false) return;
    const animation=mark.animate([{opacity:.76},{opacity:.63,offset:.27},{opacity:0}],{duration:220,easing:"ease-out"});
    const suppress=(event:MediaQueryListEvent)=>{if(event.matches) animation.cancel();};
    const remove=()=>motion?.removeEventListener?.("change",suppress);
    motion?.addEventListener?.("change",suppress);
    animation.onfinish=remove;
    animation.oncancel=remove;
    return ()=>{animation.cancel();remove();};
  },[value,place]);
  return ref;
}

function positionLinear(mark:HTMLSpanElement,ratio:number) {
  mark.style.left=Math.max(0,Math.min(100,ratio*100))+"%";
}
export function RatioTrace({ratio}:{ratio:number}) {
  const ref=useFactTrace(ratio,positionLinear);
  return <span ref={ref} aria-hidden="true" className="pointer-events-none absolute -inset-y-0.5 w-px -translate-x-1/2 bg-[var(--fg-muted)] opacity-0"/>;
}

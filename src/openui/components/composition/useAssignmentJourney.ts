import { useLayoutEffect, useRef } from "react";

type Focus={ kind:"ticket"; id:string }|{kind:"preview"|"suggest"|"problem"|"heading"};
type Frame={ tickets:Map<string,DOMRect>; focus?:Focus };
const tickets=(node:Element)=>Array.from(node.querySelectorAll<HTMLButtonElement>("button[data-item]"));

/** Move only the actual items whose group changed. A second gesture cancels
 * the first animation, never its effect. No copied DOM or pending timeout. */
export function useAssignmentJourney() {
  const root=useRef<HTMLElement>(null);
  const before=useRef<Frame|undefined>(undefined);
  const flights=useRef<Animation[]>([]);
  function interrupt() {
    for (const flight of flights.current) flight.cancel();
    flights.current=[];
  }
  function stage(focus?:Focus) {
    const node=root.current;
    if (!node) return;
    const points=new Map<string,DOMRect>();
    for (const ticket of tickets(node)) {
      if (ticket.dataset.item) points.set(ticket.dataset.item,ticket.getBoundingClientRect());
    }
    before.current={tickets:points,focus};
    interrupt();
  }
  useLayoutEffect(()=>{
    const snap=before.current, board=root.current;
    before.current=undefined;
    if (!snap || !board) return;
    const rows=tickets(board);
    const focus=snap.focus;
    if (focus) {
      const target=(focus.kind==="ticket" ? rows.find(n=>n.dataset.item===focus.id)
        : board.querySelector<HTMLElement>('[data-assignment-focus="'+focus.kind+'"]'))
        ?? board.querySelector<HTMLElement>("h2");
      if (target) {
        target.focus({preventScroll:true});
        const box=target.getBoundingClientRect();
        if (box.top<60 || box.bottom>window.innerHeight-74) {
          target.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
          return;
        }
      }
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const moves=rows.flatMap(row=>{
      const origin=snap.tickets.get(row.dataset.item??"");
      if (!origin) return [];
      const end=row.getBoundingClientRect();
      const x=origin.left-end.left, y=origin.top-end.top;
      const distance=Math.hypot(x,y);
      return distance<1 || end.bottom<0 || end.top>window.innerHeight ||
        distance>Math.hypot(window.innerWidth,window.innerHeight)*.8 ? [] : [{row,x,y,distance}];
    });
    flights.current=moves.map(({row,x,y,distance})=>row.animate([
      {transform:"translate("+x+"px,"+y+"px)",zIndex:3},
      {transform:"translate("+(x*.52)+"px,"+(y*.52-Math.min(13,distance*.09))+"px)",zIndex:3,offset:.46},
      {transform:"translate(0,0)",zIndex:2},
    ],{duration:Math.round(Math.min(340,200+distance*.42)),easing:"cubic-bezier(.24,.76,.18,1)"}));
  });
  useLayoutEffect(()=>{
    const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
    motion.addEventListener("change",interrupt);
    return ()=>{motion.removeEventListener("change",interrupt);interrupt();};
  },[]);
  return {root,stage,interrupt};
}

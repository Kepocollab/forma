import { useLayoutEffect, useRef } from "react";
import { pinnedInstrument } from "./pinnedInstrument";

const parts = {
  progress: ["[data-progress-origin]", "[data-progress-count]"],
  cards: [".fs-quick-card", ".rd-sheet, .rd-empty"],
  places: [".fs-card-art .geo-thumb", ".geo-viewport"],
  room: [".fs-mini-room", ".fm-floor"],
  placement: [".fs-places-stamp", ".fa-destinations"],
  measure: [".fs-day-plot", ".fm-measure-plot"],
  day: [".fs-day-ruler", ".forma-day"],
  sheet: [".fs-sheet", '[data-testid="forma-data-table"]'],
  preview: [".fs-live-thumb", ".forma-surface"],
  surface: [".fs-card", ".forma-surface"],
  prompt: [".forma-home-bar", ".fs-make"],
} as const;

type Role = keyof typeof parts;
type Scope = ParentNode | undefined | null;
type Origin = { box:DOMRect; time:number; id?:string; home:boolean; kind:Role; pin?:string };
type Anchor = {
  id:string; top:number; offset?:number; kind?:Role; pin?:string; focus?:".fs-quick-card"|".fs-card";
};
const scopeOf = (root:Scope, pin:string | undefined) => pin
  ? Array.from(root?.querySelectorAll<HTMLElement>("[data-pin-id]") ?? [])
    .find(button => button.dataset.pinId === pin)?.closest(".forma-tool-block") ?? root
  : root;
function findPart(scope:Scope,home:boolean,role:Role) {
  if (role==="places") {
    const choice=scope?.querySelector(home ? "[data-place-choice=true]" : ".geo-homonyms:focus");
    if (choice) return choice;
  }
  return scope?.querySelector(parts[role][home ? 0 : 1]);
}
const findRow = (root:Scope,id?:string) => id
  ? Array.from(root?.querySelectorAll<HTMLElement>(".fs-work-item") ?? []).find(row=>row.dataset.opens===id)
  : undefined;

function inSight(rect:DOMRect, view:DOMRect) {
  return rect.width>0 && rect.height>0 && rect.right>view.left && rect.left<view.right &&
    rect.bottom>view.top && rect.top<view.bottom;
}

function origin(root:HTMLElement | null,id:string|undefined,home:boolean,role?:Role,pin?:string):Origin|undefined {
  if (!root) return;
  const scope=home && id ? findRow(root,id) : scopeOf(root,pin);
  if (!scope) return;
  const roles:Role[]=role ? [role] : id ? ["cards","places","room","placement","measure","day","sheet","progress","preview","surface"] : ["prompt"];
  const viewport=root.getBoundingClientRect();
  for (const kind of roles) {
    const box=findPart(scope,home,kind)?.getBoundingClientRect();
    if (box && inSight(box,viewport)) return {id,home,kind,box,pin,time:performance.now()};
  }
}

function clamp(value:number,min:number,max:number) { return Math.min(max,Math.max(min,value)); }
function center(box:DOMRect) { return [box.x+box.width/2,box.y+box.height/2] as const; }

/** Move the live object as one unit. A translated room cannot leave its objects behind. */
function enter(element:Element,from:Origin,viewport:DOMRect):Animation|undefined {
  const to=element.getBoundingClientRect(), start=from.box;
  const heightLimit = from.kind==="preview" ? Infinity : viewport.height*1.9;
  if (!element.animate || !inSight(to,viewport) || to.height>heightLimit) return;
  const [sx,sy]=center(start), [tx,ty]=center(to);
  const dx=sx-tx, dy=sy-ty;
  const size=Math.sqrt((start.width*start.height)/(to.width*to.height));
  if (from.kind==="preview") {
    const rawScale=start.width/Math.max(1,to.width);
    const scale=clamp(rawScale, from.home ? .22 : 1.15, from.home ? .88 : 3.4);
    const x=clamp(dx,-480,480), y=clamp(start.top-to.top,-260,260);
    return element.animate([
      {transformOrigin:"50% 0%",translate:x+"px "+y+"px",scale:String(scale),opacity:.68,borderRadius:from.home ? "16px" : "8px"},
      {transformOrigin:"50% 0%",translate:"0px 0px",scale:"1",opacity:1,borderRadius:"0px"},
    ],{duration:from.home ? 460 : 380,easing:"cubic-bezier(.22,1,.36,1)"});
  }
  if (Math.abs(dx)+Math.abs(dy)<8 && Math.abs(1-size)<.03) return;
  if (from.kind==="prompt") {
    const scale=clamp(size,.35,1.7);
    return element.animate([
      {translate:dx+"px "+dy+"px",scale:String(scale),opacity:.72},
      {translate:"0px 0px",scale:"1",opacity:1},
    ],{duration:345,easing:"cubic-bezier(.22,.72,.16,1)"});
  }
  // Real spatial FLIP morph: element glides cleanly from its Home thumbnail
  // into its open tool slot (and back on return) with silky symmetric easing.
  const scale=clamp(size, from.kind==="surface" ? .92 : .74, from.kind==="surface" ? 1.06 : 1.28);
  const maxX = from.kind==="surface" ? 48 : 148;
  const maxY = from.kind==="surface" ? 42 : 112;
  const x=clamp(dx,-maxX,maxX);
  const y=clamp(dy,-maxY,maxY);
  return element.animate([
    {translate:x+"px "+y+"px",scale:String(scale),opacity:.78},
    {translate:"0px 0px",scale:"1",opacity:1},
  ],{duration:from.home ? 410 : 340,easing:"cubic-bezier(.45,0,.15,1)"});
}

export function useStudioTravel(id:string) {
  const stage = useRef<HTMLDivElement>(null);
  const leaving=useRef<Origin|undefined>(undefined);
  const anchor=useRef<Anchor|undefined>(undefined);
  const departure=useRef<{id:string;keyboard:boolean}|undefined>(undefined);
  function open(target?:string) {
    const root=stage.current;
    const pin=target ? pinnedInstrument(target) : undefined;
    const from=origin(root,target,true,undefined,pin);
    leaving.current=from;
    departure.current=undefined;
    const item=findRow(root,target);
    if (!root || !target || !item) { anchor.current=undefined; return; }
    const focused=document.activeElement;
    const focus=focused && item.contains(focused) && focused.matches(":focus-visible")
      ? focused.matches(".fs-quick-card") ? ".fs-quick-card" : ".fs-card"
      : undefined;
    anchor.current={id:target,top:root.scrollTop,
      offset:item.getBoundingClientRect().top-root.getBoundingClientRect().top,kind:from?.kind,focus,pin};
  }
  function back() {
    if (!id) return;
    departure.current={id,keyboard:Boolean(document.activeElement?.matches(":focus-visible"))};
    const saved=anchor.current?.id===id ? anchor.current : undefined;
    leaving.current=origin(stage.current,id,false,saved?.kind,saved?.pin ?? pinnedInstrument(id));
  }
  useLayoutEffect(()=>{
    const root=stage.current;
    if (!root) return;
    const from=leaving.current;
    const returning=!id;
    const keyReturn=departure.current?.keyboard;
    const saved=returning && anchor.current?.id===departure.current?.id ? anchor.current : undefined;
    const card=returning ? findRow(root,saved?.id ?? from?.id) : undefined;
    leaving.current=undefined;
    departure.current=undefined;
    if (returning) anchor.current=undefined;
    root.scrollTop=saved?.top ?? 0;
    if (saved && card && saved.offset!==undefined) {
      const difference=card.getBoundingClientRect().top-root.getBoundingClientRect().top-saved.offset;
      if (Math.abs(difference)>1) root.scrollTop+=difference;
    }
    if (card && (saved?.focus || keyReturn)) (card.querySelector<HTMLButtonElement>(saved?.focus ?? ".fs-card") ??
      card.querySelector<HTMLButtonElement>(".fs-card"))?.focus({preventScroll:true});
    const media=matchMedia("(prefers-reduced-motion: reduce)");
    if (!from || from.home===returning || (id && from.id && from.id!==id) ||
      media.matches || performance.now()-from.time>550) return;
    const ac=new AbortController();
    let observerFrame=0, resumeFrame=0, held:number|undefined;
    let motion:Animation|undefined, target:Element|undefined;
    function finish() {
      held=undefined;
      cancelAnimationFrame(observerFrame);
      cancelAnimationFrame(resumeFrame);
      motion?.cancel();
      ac.abort();
    }
    function play() {
      if (!from || media.matches) return finish();
      const scope=returning ? card : scopeOf(root,from.pin);
      target=findPart(scope,returning,from.kind) ?? undefined;
      if (target && root) motion=enter(target,from,root.getBoundingClientRect());
      if (!motion) return finish();
      motion.addEventListener("finish",finish,{once:true,signal:ac.signal});
    }
    // After the pin restores its scroll/focus, sample the actual destination.
    observerFrame=requestAnimationFrame(play);
    function navigates(target:EventTarget | null) {
      return target instanceof Element && !!target.closest('.fs-card,[data-testid="home-review-summary"],[data-testid="space-home"]');
    }
    function grab(event:PointerEvent) {
      // If a navigation is reversing this transition, read the pose before cancelling it.
      if (held!==undefined || navigates(event.target)) return;
      if (motion && event.isPrimary && event.button===0 && event.target instanceof Node &&
        target?.contains(event.target) && from?.kind!=="prompt") {
        // Use the pose under the hand until release. Tools keep their own pointer capture.
        held=event.pointerId;
        motion.pause();
      } else finish();
    }
    function release(event:PointerEvent) {
      if (event.pointerId!==held) return;
      cancelAnimationFrame(resumeFrame);
      resumeFrame=requestAnimationFrame(()=> {
        held=undefined;
        if (media.matches) finish(); else motion?.play();
      });
    }
    function interrupt(event:Event) {
      if (event instanceof KeyboardEvent && ['Enter',' '].includes(event.key) && navigates(event.target)) return;
      if (held===undefined) finish();
    }
    const options={capture:true,passive:true,signal:ac.signal};
    root.addEventListener("pointerdown",grab,options);
    window.addEventListener("pointerup",release,options);
    window.addEventListener("pointercancel",release,options);
    window.addEventListener("lostpointercapture",release,options);
    window.addEventListener("keydown",interrupt,options);
    window.addEventListener("wheel",interrupt,options);
    window.addEventListener("blur",finish,options);
    window.addEventListener("resize",finish,options);
    media.addEventListener("change",interrupt,{signal:ac.signal});
    return finish;
  },[id]);
  return {stage,open,back};
}

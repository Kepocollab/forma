import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Minus, Plus, Undo2 } from "lucide-react";
import { dialQuantity, turnQuantity, type DialQuantity } from "./dialQuantity";
import { DialFace } from "./DialFace";
import "@/styles/dial.css";

interface Props {
  fr: boolean;
  phrase: string;
  interrupted?: boolean;
  caret?: number;
  onAdjust: (next:string,from:number) => void;
  onPreview: (next?:string) => void;
}
type Turn = {
  pointer:number; x:number; y:number; centerX:number; centerY:number;
  angle:number|null; sweep:number; ticks:number; moved:boolean; source:DialQuantity|undefined;
};

// A point on the tilted rim should advance the dial by one turn per revolution.
// The middle also works as a straight drag, especially with a small touch target.
function angleAt(x:number,y:number) {
  const a=.594*x+.555*y, b=-.315*x+.90*y;
  return Math.atan2(b,a)*180/Math.PI;
}

export function WorkshopMark({fr,phrase,caret,interrupted,onAdjust,onPreview}:Props) {
  const control=useRef<HTMLButtonElement>(null);
  const hand=useRef<Turn|null>(null);
  const [open,setOpen]=useState(false);
  const [preview,setPreview]=useState<number|null>(null);
  const [undo,setUndo]=useState<{before:string;after:string;from:number}>();
  const [rotation,setRotation]=useState(0);
  const moved=useRef(false);
  const q=interrupted ? undefined : dialQuantity(phrase,caret);
  const same=hand.current?.source?.phrase===q?.phrase && hand.current?.source?.from===q?.from;
  const turns=same ? preview ?? 0 : 0;
  const visible=turns && q ? dialQuantity(turnQuantity(phrase,q,turns),q.from) : q;
  const canUndo=!!undo && undo.after===phrase;

  // A release in another window or after a different field has taken
  // ownership must not commit a ghost adjustment to the next request.
  useLayoutEffect(() => {
    function cancel() {
      const held=hand.current;
      if (!held) return;
      hand.current=null;
      moved.current=true;
      if (control.current?.hasPointerCapture?.(held.pointer)) control.current.releasePointerCapture(held.pointer);
      setPreview(null);
      onPreview();
    }
    function hidden() { if (document.hidden) cancel(); }
    window.addEventListener("blur",cancel);
    document.addEventListener("visibilitychange",hidden);
    return ()=>{
      window.removeEventListener("blur",cancel);
      document.removeEventListener("visibilitychange",hidden);
      cancel();
    };
  },[phrase, q?.from, interrupted, onPreview]);

  function change(ticks:number) {
    if (!q) return;
    const next=turnQuantity(phrase,q,ticks);
    if (next===phrase) return;
    setUndo({ before:phrase,after:next,from:q.from });
    onAdjust(next,q.from);
  }

  function reset() {
    if (!canUndo) return;
    setUndo(undefined);
    onAdjust(undo.before,undo.from);
    control.current?.focus({preventScroll:true});
  }

  function lift(e:PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button!==0 || hand.current) return;
    const box=e.currentTarget.getBoundingClientRect();
    const x=e.clientX, y=e.clientY;
    const centerX=box.left+box.width*.5, centerY=box.top+box.width*.418;
    const angle=Math.hypot(x-centerX,y-centerY)<box.width*.095 ? null : angleAt(x-centerX,y-centerY);
    moved.current=false;
    hand.current={ pointer:e.pointerId,x,y,centerX,centerY,angle,moved:false,sweep:0,ticks:0,source:q };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { hand.current=null; }
  }
  function move(e:PointerEvent<HTMLButtonElement>) {
    const h=hand.current;
    if (!h || h.pointer!==e.pointerId) return;
    const dx=e.clientX-h.x, dy=e.clientY-h.y;
    if (!h.moved && Math.hypot(dx,dy)<4) return;
    h.moved=true;
    moved.current=true;
    if (h.angle===null) h.sweep=(Math.abs(dx)>=Math.abs(dy)?dx:-dy)*.8;
    else {
      const next=angleAt(e.clientX-h.centerX,e.clientY-h.centerY);
      h.sweep+=(next-h.angle+540)%360-180;
      h.angle=next;
    }
    const ticks=Math.round(h.sweep/6);
    if (ticks!==h.ticks) {
      h.ticks=ticks;
      if (q && h.source?.phrase===phrase && h.source.from===q.from) onPreview(turnQuantity(phrase,q,ticks));
      setPreview(ticks);
    }
  }
  function end(e:PointerEvent<HTMLButtonElement>,cancel=false) {
    const h=hand.current;
    if (h?.pointer!==e.pointerId) return;
    hand.current=null;
    setPreview(null); onPreview();
    if (cancel || !h.moved || h.source?.phrase!==q?.phrase || h.source?.from!==q?.from) return;
    if (q) change(h.ticks);
    else setRotation(r=>r+6*h.ticks);
  }
  function keys(e:KeyboardEvent<HTMLButtonElement>) {
    if (e.key==="Escape" && hand.current) {
      hand.current=null; setPreview(null); onPreview(); moved.current=true; e.preventDefault(); return;
    }
    if (!q || hand.current) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==="z" && canUndo) {
      e.preventDefault(); reset(); return;
    }
    const step:Record<string,number>={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1,PageUp:10,PageDown:-10};
    if (step[e.key]) {e.preventDefault();change(step[e.key]!);}
    if (e.key==="Home" || e.key==="End") {
      e.preventDefault(); change(e.key==="Home"?-q.units:q.max-q.units);
    }
  }

  function lean(e:PointerEvent<HTMLDivElement>) {
    if (hand.current || e.pointerType!=="mouse" || phrase || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el=e.currentTarget, box=el.getBoundingClientRect();
    el.style.setProperty("--fk-x", ((e.clientX-box.x)/box.width-.5)*8+"deg");
    el.style.setProperty("--fk-y", ((e.clientY-box.y)/box.height-.5)*-8+"deg");
  }
  const idle=fr ? "Déplier la molette" : "Open the dial";
  const tip=fr ? "Écris un montant ou une durée pour l’ajuster ici." : "Type an amount or a duration to adjust it here.";
  // Cross the zero mark by a single tick, not a full revolution backwards.
  const position=useRef(30);
  const aim=visible ? (visible.units % 60)*6 : 30+rotation+turns*6;
  const motion=aim+360*Math.round((position.current-aim)/360);
  useLayoutEffect(()=>{position.current=motion;},[motion]);
  const rotate={"--mark-spin":motion+"deg","--mark-ink":q?"var(--ink-"+q.ink+")":"transparent"} as CSSProperties;
  return <div className="fk-object" data-active={!!q} data-focus={!!phrase} data-interrupted={!!interrupted} onPointerMove={lean}
    onPointerLeave={e=>{e.currentTarget.style.removeProperty("--fk-x");e.currentTarget.style.removeProperty("--fk-y");}}>
    <button ref={control} type="button" className="fs-workshop-mark" data-testid="workshop-object" style={rotate}
      disabled={interrupted} aria-hidden={interrupted || undefined}
      data-held={preview!==null} data-open={!interrupted&&!q&&open} role={q?"spinbutton":undefined}
      aria-pressed={q?undefined:open} aria-label={q ? fr?"Quantité dans la demande":"Quantity in the prompt" : idle}
      aria-description={q ? fr ? "Tourne ou utilise les flèches. Choisis une autre quantité dans ta phrase pour la régler."
        : "Turn or use the arrows. Select another quantity in your request to adjust it." : undefined}
      aria-valuemin={q?0:undefined} aria-valuemax={q?q.max/q.scale:undefined}
      aria-valuenow={visible?visible.units/visible.scale:undefined} aria-valuetext={visible?.label}
      onPointerDown={lift} onPointerMove={move} onPointerUp={e=>end(e)}
      onPointerCancel={e=>end(e,true)} onLostPointerCapture={e=>end(e,true)} onKeyDown={keys}
      onClick={e=>{
        if (!moved.current || e.detail===0) {
          if (q) change(1); else setOpen(!open);
        }
        moved.current=false;
      }}>
      <DialFace label={visible?.label}/>
    </button>
    <div className="fk-tools">
      {q ? <>
        <button type="button" className="forma-press" data-testid="dial-minus" disabled={q.units===0}
          aria-label={fr?"Diminuer":"Decrease"} onClick={()=>change(-1)}><Minus size={17}/></button>
        <output aria-live="polite">
          <span aria-hidden="true">{fr ? "Tourne pour ajuster" : "Turn to adjust"}</span>
          <span className="sr-only">{visible?.label}</span>
        </output>
        <button type="button" className="forma-press" data-testid="dial-plus" disabled={q.units===q.max}
          aria-label={fr?"Augmenter":"Increase"} onClick={()=>change(1)}><Plus size={17}/></button>
        <button type="button" className="forma-press" data-testid="dial-reset" disabled={!canUndo} onClick={reset}
          aria-label={fr?"Annuler le réglage":"Undo adjustment"}><Undo2 size={17}/></button>
      </> : !interrupted && open ? <span role="status">{tip}</span> : null}
    </div>
  </div>;
}

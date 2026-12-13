import { useSyncExternalStore } from "react";
import { useFactTrace } from "../blocks/useFactTrace";

const oldAngle=(mark:SVGCircleElement,previous:number)=>mark.setAttribute("transform","rotate("+(previous*360)+" 8 8)");

type Language="fr"|"en";
const pageLanguage=():Language=>typeof document!=="undefined" && /^fr(?:-|$)/i.test(document.documentElement.lang)?"fr":"en";
const defaultLanguage=():Language=>"en";
const observers=new Set<()=>void>();
let change:MutationObserver|undefined;
function subscribeLanguage(listener:()=>void) {
  if (typeof MutationObserver==="undefined" || typeof document==="undefined") return ()=>undefined;
  if (!change) {
    change=new MutationObserver(()=>observers.forEach(fn=>fn()));
    change.observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  }
  observers.add(listener);
  return ()=>{
    observers.delete(listener);
    if (!observers.size) { change?.disconnect(); change=undefined; }
  };
}

/** The exact count and end of the ring stay readable through every change. */
export function CompletionCount({ done, total, lang }: { done: number; total: number; lang?:Language }) {
  const documentLang=useSyncExternalStore(subscribeLanguage,pageLanguage,defaultLanguage);
  const fr=(lang??documentLang)==="fr";
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const trace=useFactTrace(ratio,oldAngle);

  return (
    <span
      data-progress-count="" role="status"
      aria-atomic="true"
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]"
    >
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" strokeWidth="2">
        <circle cx="8" cy="8" r="6" stroke="var(--line-strong)" />
        <circle
          cx="8" cy="8" r="6" stroke="currentColor" pathLength={1}
          strokeDasharray="1" strokeDashoffset={1 - ratio} transform="rotate(-90 8 8)"
          className="text-[var(--fg)]" style={{transitionProperty:"none"}}
        />
        <circle ref={trace} cx="8" cy="2" r="1.1" fill="var(--fg-muted)" stroke="none" opacity="0"/>
      </svg>
      <span aria-hidden={fr||undefined}><span className="text-[var(--fg)]">{done}</span> / {total}{!fr?" done":null}</span>
      {fr && <span className="sr-only">{`${done} sur ${total} ${done===1?"terminé":"terminés"}`}</span>}
    </span>
  );
}

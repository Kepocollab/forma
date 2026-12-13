import { useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { STORAGE_KEY } from "@/engine/workspaceStore";
import type { NumberTransfer } from "@/openui/hostContext";
import { FieldContext, FieldOwnerContext } from "./useWritingField";

export function usePrimitiveDraft(id:string|undefined,dirty:boolean) {
  const desk=useContext(FieldContext);
  const owner=useContext(FieldOwnerContext);
  const here=!!id && owner?.id===id && dirty && owner.localEdit;
  useLayoutEffect(()=>here ? desk?.holdNumber(id) : undefined,[desk,here,id]);
  return !!(here && owner.peerChanged);
}

type Props={
  id:string; fr:boolean; label:string; unit?:string; prefix?:string;
  draft:string; source?:NumberTransfer; discard:()=>void;
  note?:{ compare:()=>{incoming:string;mine:string;move?:string;apply:()=>boolean}|undefined; returnToDraft:()=>void };
};

/** Mount once per conflict. Further events may invalidate the chosen field,
 * but can never substitute a newer choice under the pointer. */
export function DraftConflict({id,fr,label,unit,prefix,draft,source,discard,note}:Props) {
  const desk=useContext(FieldContext);
  const title=useId();
  const description=useId();
  const modal=useRef<HTMLDialogElement>(null);
  const testId=note ? "assignment-peer" : "number-peer";
  const check=()=>desk?.isolatedNumber(id) ? (note ? note.compare() : source?.compare?.(draft)) : undefined;
  const [review,setReview]=useState(check);
  const [missed,setMissed]=useState(false);
  const [copied,setCopied]=useState<"ok"|"failed">();
  useLayoutEffect(()=>{
    if (!review) return;
    const changed=(event:StorageEvent)=>{
      if (event.key!==STORAGE_KEY && event.key!==null) return;
      const latest=check();
      if (latest?.incoming===review.incoming && (latest && "move" in latest ? latest.move : null)===("move" in review ? review.move : null)) return;
      setMissed(true);
      setReview(latest);
    };
    window.addEventListener("storage",changed);
    return ()=>window.removeEventListener("storage",changed);
  },[review,source,desk,id,draft,note]);
  useLayoutEffect(()=>{
    const node=modal.current!;
    node.showModal();
    node.querySelector("h2")?.focus({preventScroll:true});
    return ()=>node.close();
  },[]);
  const display=(n:string)=>!n ? (fr?"Champ vide":"Empty field")
    : note ? n : [prefix,n.replace(".",fr?",":"."),unit].filter(Boolean).join(" ");
  const mine=display(note ? draft.trim() : draft);
  return createPortal(<dialog ref={modal} className="fc-change fc-number" data-testid={testId}
    aria-modal="true" aria-labelledby={title} aria-describedby={description}
    onCancel={e=>{e.preventDefault(); if (note) note.returnToDraft(); else discard();}}
    onKeyDown={e=>{if (e.key==="Escape") e.stopPropagation();}}>
    <form onSubmit={event=>{
      event.preventDefault();
      event.stopPropagation();
      if (missed) return;
      if (review && (!desk?.isolatedNumber(id) || !review.apply())) {
        setMissed(true);
        setReview(check());
      }
    }}>
      <h2 tabIndex={-1} id={title}>{label}</h2>
      <div id={description} className="fc-change-body">
        <p>{review ? note
          ? "move" in review && review.move
            ? <>{fr?"Autre onglet : ":"Other tab: "}<bdi>{review.move}</bdi>.<br/>{fr?"Le déplacement sera conservé.":"The move will be kept."}</>
            : fr?"L’autre onglet a modifié la répartition. Quel texte garder ?":"The assignments changed. Which entry should be kept?"
          : fr?"Un autre onglet a modifié cet espace.":"Another tab changed this space."
          : fr?"L’espace a changé. Copie ta saisie avant de quitter.":"The space has changed. Copy your entry before leaving."}</p>
        <dl>
          {review && <div><dt>{fr?"Autre onglet":"Other tab"}</dt><dd dir="auto">{display(String(review.incoming))}</dd></div>}
          <div><dt>{fr?"Ta saisie":"Your entry"}</dt><dd dir="auto">{mine}</dd></div>
        </dl>
        {copied==="failed" && <p role="alert">{fr?"Sélectionne la valeur pour la copier.":"Select the value to copy it."}</p>}
        {review && missed && <p role="alert">{fr?"Rien n’a été remplacé. Vérifie à nouveau.":"Nothing was replaced. Check again."}</p>}
      </div>
      <footer data-choice={!!review}>
        <button type="button" onClick={discard}>{review ? fr?"Prendre l’autre":"Use latest"
          : copied==="ok" ? fr?"Fermer":"Close" : fr?"Abandonner ma saisie":"Discard my entry"}</button>
        {!review && draft && <button type="button" className="fc-number-copy" data-testid={testId+"-copy"} onClick={async()=>{
          try { await navigator.clipboard.writeText(mine); setCopied("ok"); }
          catch { setCopied("failed"); }
        }}>{copied==="ok" ? fr?"Copié":"Copied" : fr?"Copier":"Copy"}</button>}
        {review && (missed ? <button type="button" key="check" onClick={()=>{setReview(check());setMissed(false);}}>
          {fr?"Relire le changement":"Review change"}</button>
          : <button data-testid={testId+"-mine"} type="submit" key="mine">{note && (mine.length>20 || !draft.trim())
            ? fr?"Garder ma saisie":"Keep my entry" : (fr?"Garder ":"Keep ")+mine}</button>)}
      </footer>
    </form>
  </dialog>,document.body);
}

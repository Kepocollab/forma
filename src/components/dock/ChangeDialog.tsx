import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { surfaceHeaderTitle } from "@/hooks/sessionHelpers";
import type { useFormaSession } from "@/hooks/useFormaSession";
import { readableInstruction, type Purpose, type Review } from "@/hooks/sessionChange";
import { destinationLabel, variantDestination } from "@/engine/liveShared";
import "./changeDialog.css";

type Props={ session:ReturnType<typeof useFormaSession>; review:Review; fr:boolean; allowReference:boolean };

/** Never inside the submitting form. A generated button cannot trigger the confirm control. */
export function ChangeDialog({session,review,fr,allowReference}:Props) {
  const {change}=session;
  const dialog=useRef<HTMLDialogElement>(null);
  const heading=useId();
  const effect=useId();
  const [text,setText]=useState(review.text);
  const [purpose,setPurpose]=useState<Purpose>(review.purpose);
  const [missed,setMissed]=useState(false);
  const [checking,setChecking]=useState(false);
  const program=allowReference ? review.program : undefined;
  const words=useMemo(()=>program ? surfaceHeaderTitle(program) : "",[program]);
  const route=variantDestination(review.status);
  const locked=session.currentWorkspace(review.id)?.status==="locked";
  const stale=missed || session.liveStatus!==review.status || session.mode!=="live" || locked || session.isStreaming ||
    session.patchCount!==review.patchCount || session.code!==review.code || !route;
  const reuse=purpose==="edit";
  const available=!(reuse && !program);
  const revised=review.patchCount>0;
  const ready=readableInstruction(text) && !stale && available && !checking;
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  const primary=purpose==="new" ? fr?"Créer à part":"Create separately"
    : purpose==="add" ? fr?"Ajouter ici":"Add here"
    : fr?"Envoyer avec l’outil":"Send with tool";
  return <dialog ref={dialog} aria-modal="true" aria-labelledby={heading} aria-describedby={effect}
    data-testid="remote-consent-modal" className="fc-change" onCancel={e=>{e.preventDefault();change.cancel();}}>
    <form onSubmit={e=>{
      e.preventDefault();
      if (!ready) return;
      setChecking(true);
      void change.accept(text,purpose).then(sent=>{ if (!sent) setMissed(true); },()=>setMissed(true)).finally(()=>setChecking(false));
    }}>
      <h2 id={heading}>{review.fromControl ? fr?"Vérifie la demande":"Review the request"
        : fr?"Dans cet espace":"In this space"}</h2>
      <div className="fc-change-body">
        <textarea readOnly={checking} autoComplete="off" aria-label={fr?"Demande envoyée à l’IA":"Request for AI"} rows={3}
          value={text} onChange={e=>setText(e.target.value)} dir="auto"/>
        {text && !readableInstruction(text) && <p role="alert">{fr?
          "Vérifie les caractères et limite la demande à 4 000 signes.":"Check for invisible characters and use at most 4,000 characters."}</p>}
        {review.purpose!=="new" && <fieldset disabled={checking} className="fc-change-kind">
          <legend className="sr-only">{fr?"Résultat":"Result"}</legend>
          {program && <label><input type="radio" name="kind" checked={reuse} onChange={()=>setPurpose("edit")}/>
            {fr?"Modifier l’outil":"Edit tool"}</label>}
          <label><input type="radio" data-testid="extend-here" name="kind" checked={purpose==="add"} onChange={()=>setPurpose("add")}/>
            {fr?"Ajouter un outil":"Add a tool"}</label>
          {!program && <label><input type="radio" name="kind" checked={purpose==="new"} onChange={()=>setPurpose("new")}/>
            {fr?"Créer à part":"Create separately"}</label>}
        </fieldset>}
        <p id={effect}>{!available ?
          fr?"Je ne peux pas distinguer l’outil de tes données. Choisis où créer un autre outil sans envoyer cet espace."
            :"I can’t separate the tool from your data. Choose where to create another tool without sharing this space."
          : reuse && revised ? fr?"L’IA verra ta demande et la dernière version qu’elle a créée, y compris tes demandes intégrées à l’outil. Pas tes saisies locales, notes ou fichiers."
            :"AI gets this request and the last version it generated, including earlier requests reflected in the tool. No local entries, notes or files."
          : reuse ? fr?"L’IA verra ta demande et l’outil d’origine, qui peut reprendre tes premiers mots et chiffres. Ni tes ajouts, ni tes notes, ni tes fichiers."
            :"AI gets this request and the original tool, which can include words and numbers from your first request. No later entries, notes or files."
          : purpose==="add" ? fr?"Seule ta demande part. Le nouvel outil s’ajoute ici, après les autres."
            :"Only your request is sent. The new tool will follow the existing ones here."
          :fr?"Seule ta demande part. L’espace actuel reste intact.":"Only your request is sent. This space stays as it is."}</p>
        {program && reuse && <div className="fc-change-data">
          {words && <p>{revised ? fr?"Version à modifier : ":"Version to edit: " : fr?"Version d’origine : ":"Original version: "}<bdi>{words}</bdi></p>}
          <details><summary>{fr?"Voir l’envoi exact":"See exact content"}</summary>
            <pre>{program}</pre></details>
        </div>}
        {route && <small>{destinationLabel(route,fr)}</small>}
        {stale && <p role="alert">{fr?"La connexion ou l’espace a changé. Ferme puis rouvre la demande."
          :"The connection or space changed. Close and reopen the request."}</p>}
      </div>
      <footer>
        <button type="button" data-testid="consent-refuse-btn" onClick={change.cancel}>{fr?"Annuler":"Cancel"}</button>
        <button type="submit" data-testid="consent-approve-btn" disabled={!ready}>{primary}</button>
      </footer>
    </form>
  </dialog>;
}

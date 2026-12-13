import { ArrowRight } from "lucide-react";
import { useState } from "react";
import type { FactReview } from "@/context/sources/factReview";
import type { ContextLang } from "@/context/types";
import type { DraftReview } from "@/hooks/workspaceChoices";
import { displayedFactValue } from "./WorkspaceMentionChooser";

/** The left value is the only one staged. A revision is a proposal, never a live alias. */
export function DraftFactList({review, lang}:{review: DraftReview; lang:ContextLang}) {
  const fr=lang==="fr";
  const [applied,setApplied]=useState(()=>new Map<string,FactReview>());
  return <dl className="fc-draft-facts">
    {review.facts.map(item=>{
      const changed=item.state==="changed" && item.after!==undefined;
      const last=applied.get(item.id);
      const undo=item.state==="same" && last?.after===item.before ? last : undefined;
      const value=displayedFactValue(item.label,item.before);
      const current=changed ? displayedFactValue(item.label,item.after!) : "";
      const transition=changed && value!==current;
      return <div key={item.id} data-testid="draft-fact" data-state={item.state} tabIndex={-1}>
        <dt>{item.label}</dt>
        <dd aria-live="polite" aria-atomic="true">
          <div className="fc-draft-measure">
            <div>
              {changed && <small>{fr ? "Brouillon" : "Draft"}</small>}
              {undo && <small>{fr ? "Brouillon mis à jour" : "Draft updated"}</small>}
              <b key={item.before}>{changed && !transition ? item.before : value}</b>
            </div>
            {changed && <>
              <ArrowRight aria-hidden size={17} strokeWidth={1.6} />
              <div><small>{fr ? "Espace" : "Workspace"}</small>
                <b>{transition ? current : item.after}</b></div>
            </>}
          </div>
          {item.state==="unavailable" && <p>{fr ? "Valeur introuvable dans l’espace. La copie reste inchangée."
            : "Value not found in the workspace. Your copy is unchanged."}</p>}
          {(changed || undo) && <button type="button" className={undo ? "fc-btn-secondary forma-press" : "fc-btn-primary forma-press"}
            data-testid={undo ? "undo-current-fact" : "read-current-fact"}
            onClick={()=>{
              review.apply(undo??item,Boolean(undo));
              setApplied(records=>{
                const next=new Map(records);
                if (undo) next.delete(item.id); else next.set(item.id,item);
                return next;
              });
            }}>{undo ? fr ? "Annuler le remplacement" : "Undo replacement"
              : fr ? "Remplacer dans le brouillon" : "Replace in draft"}</button>}
        </dd>
      </div>;
    })}
  </dl>;
}

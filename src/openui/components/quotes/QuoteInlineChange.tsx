import { ArrowRight, FileText, RotateCcw } from "lucide-react";
import { useLayoutEffect, useRef, type MouseEvent } from "react";
import type { ImpactProposal } from "@/context/types";
import type { HostImpactBridge } from "@/openui/hostContext";
import { getImpactCopy } from "@/components/context/contextLabels";
import { quoteChangeNotice, quoteChangeSource } from "./quoteChanges";

let resume: { id:string; status:ImpactProposal["status"]; until:number } | undefined;
const ready = (p:ImpactProposal, status:ImpactProposal["status"], e:MouseEvent<HTMLButtonElement>) => {
  if (e.detail===0 || e.currentTarget.matches(":focus-visible")) resume={id:p.id,status,until:Date.now()+1300};
};

export function QuoteInlineChange({proposal:p,context:ctx,outcome,noWinner}: {
  proposal:ImpactProposal;context:HostImpactBridge;outcome:string;noWinner:boolean;
}) {
  const copy=getImpactCopy(p.lang), fr=p.lang==="fr";
  const head=useRef<HTMLElement>(null);
  const preview=p.status==="preview", applied=p.status==="applied", stale=p.status==="stale";
  const key=p.id;
  useLayoutEffect(()=>{
    if (resume && resume.id===key && resume.status===p.status && resume.until>=Date.now()) {
      resume=undefined;
      head.current?.focus({preventScroll:true});
    }
  },[key,p.status]);
  const verb = fr ? "Mise à jour du devis" : "Quote update";
  const state=preview ? outcome : stale ? copy.statusStale : applied ? copy.statusApplied : quoteChangeNotice(p);
  const proof=preview ? quoteChangeSource(p) : undefined;
  const exact=proof && ctx.provenanceByRef[proof.refId]?.sourceId===p.sourceId ? proof.refId : undefined;
  return <section className="fq-change-inline" data-testid="impact-generic-card" data-kind="quotes" data-status={p.status}
    aria-label={verb}>
    <div className="fq-change-context">
      <div data-testid={!preview&&!applied&&!stale?"impact-message-card":undefined}>
        <strong tabIndex={-1} ref={head} role="status" data-testid="impact-status-label"
          className={preview&&noWinner?"fq-verdict fq-preview-verdict":undefined}>{state}</strong>
      </div>
      {stale && <span data-testid="impact-stale-notice">{fr?"Le comparatif ou sa source a changé.":"The comparison or its source changed."}</span>}
      {p.sourceId && <button type="button" className="fq-change-text forma-press"
        onClick={e=>exact?ctx.inspectProvenance(exact,e.currentTarget):ctx.openSource(p.sourceId,p.excerptId)}
        aria-label={fr?"Voir le passage source":"View source excerpt"}><FileText size={14} aria-hidden/>
        {preview&&p.quoteField ? `${p.quoteField} · source` : fr?"Voir la source":"View source"}</button>}
    </div>
    <div className="fq-change-actions">
      {!applied && <button type="button" className="fq-change-text forma-press" aria-label={p.status==="ready" ?
        fr?"Ignorer le message":"Dismiss message" : undefined} data-testid="impact-revert-btn"
        onClick={e=>{ if (preview || stale) ready(p,"ready",e); ctx.revertImpact(); }}>
        {p.status==="ready" ? fr?"Ignorer":"Dismiss" : copy.backToQuotes}
      </button>}
      {p.status==="ready" && <button type="button" className="fq-change-main forma-press" data-testid="impact-preview-btn"
        onClick={e=>{ready(p,"preview",e);ctx.previewImpact();}}>{copy.seeImpact}<ArrowRight size={14} aria-hidden/></button>}
      {preview && <>
        <details className="fq-change-more">
          <summary data-testid="impact-more-btn">{copy.moreActions}</summary>
          <button type="button" data-testid="impact-plan-b-btn" className="fq-change-text forma-press" onClick={()=>ctx.keepAsPlanB()}>{copy.savePlanB}</button>
        </details>
        <button type="button" className="fq-change-main forma-press" data-testid="impact-apply-btn"
          onClick={e=>{ready(p,"applied",e);ctx.applyImpact();}}>{copy.apply}<ArrowRight size={14} aria-hidden/></button>
      </>}
      {stale && <button type="button" className="fq-change-main forma-press" data-testid="impact-recalculate-btn"
        onClick={()=>ctx.recalculateImpact()}>{copy.recalculate}</button>}
      {applied && ctx.canUndoApplied && <button type="button" className="fq-change-text forma-press" data-testid="impact-undo-btn"
        onClick={e=>{ready(p,"ready",e);ctx.undoAppliedImpact();}}><RotateCcw size={14} aria-hidden/>{copy.undoUpdate}</button>}
    </div>
  </section>;
}

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuotePanel } from "./QuotePanel";
import { makeBook, type QuoteModel } from "@/context/impact/quoteModel";
import type { ParsedQuoteOffer, ParsedQuotesTable } from "@/context/impact/quotesMath";
import type { ImpactProposal } from "@/context/types";
import { FormaHostContext, type HostImpactBridge } from "@/openui/hostContext";

const studio=(n:number,deliveryDays:number|null=7):ParsedQuoteOffer=>({
  id:"studio",name:"Studio",totalCents:n,deliveryDays,rowIndex:0,cells:[],nameAnchor:{kind:"csv",row:0,col:0,header:"Vendor",rawValue:"Studio"},
});
const atelier=(n:number,deliveryDays=4):ParsedQuoteOffer=>({
  ...studio(n,deliveryDays),id:"atelier",name:"Atelier",rowIndex:1,
});
const model=(lang:"fr"|"en",offers:ParsedQuoteOffer[]):QuoteModel=>{
  const table:ParsedQuotesTable={sourceId:"csv",sourceTitle:"Offers",sourceVersion:1,currency:lang==="fr"?"€":"$",
    vendorHeader:"Vendor",costColumns:[{col:1,header:"Total"}],offers};
  return {table,book:makeBook(table,lang,""),limits:{maxDays:0,filterDelay:false,strictDays:false,budgetCents:-1},reply:""};
};
function preview(lang:"fr"|"en",status:ImpactProposal["status"],before:ParsedQuoteOffer[],after:ParsedQuoteOffer[],inline=true) {
  const noop=()=>undefined;
  const proposal:ImpactProposal={id:"synthetic",workspaceId:"local",requestId:"r",sourceId:"s",excerptId:"x",lang,status,
    kind:"quotes",baseRevision:0,sourceVersions:{},sourceFingerprint:"v1",title:"From supplied data",summary:"Updated prices",
    messageText:"not-mounted-raw-fragment",highlightQuote:"not-mounted-raw-fragment",explanation:"Verified",stateChanges:{},addedProvenance:[],
    quoteTargetVendor:"Studio",quoteField:"Livraison",quoteCurrency:lang==="fr"?"€":"$",
    quotesBefore:{offers:before.map(o=>({...o,totalCents:o.totalCents??-1})),maxDays:null,winner:"Studio"},
    quotesAfter:{offers:after.map(o=>({...o,totalCents:o.totalCents??-1})),maxDays:null,winner:"Atelier",gapCents:4500},
  };
  const context:HostImpactBridge={proposal,sourcesCount:1,previewImpact:noop,toggleParallel:noop,applyImpact:noop,revertImpact:noop,
    keepAsPlanB:noop,undoAppliedImpact:noop,recalculateImpact:noop,resolveAmbiguity:noop,canUndoApplied:true,
    lastAppliedProposal:null,openSource:noop,inspectProvenance:noop,provenanceByRef:{},correctQuote:()=>true,onAddUpdate:noop};
  return renderToStaticMarkup(<FormaHostContext.Provider value={{workspaceId:"local",context,inlineQuoteImpact:inline,
    run:null,progress:null,readOnly:status==="preview",stop:noop,regenerate:noop}}>
    <QuotePanel model={model(lang,status==="preview"||status==="applied"?after:before)} winnerName={status==="applied"?"Atelier":"Studio"}
      gap="45" update={noop} saveReply={noop}/>
  </FormaHostContext.Provider>);
}
describe("a quote preview keeps the proof and action beside its offer",()=>{
  const before=[studio(113550),atelier(117050)], after=[studio(121550),atelier(117050)];
  it("renders no second hero, moves actions to Studio’s change and keeps local edits closed",()=>{
    const html=preview("fr","preview",before,after);
    expect(html).toContain('data-testid="impact-quote-winner"');
    expect(html).toContain("Retenue après");
    expect(html).toContain('data-testid="impact-quote-gap"');
    expect(html).toContain("Retenue avant");
    expect(html).toMatch(/Avant : <del>1[^<]+135,50[^<]*<\/del>/);
    expect(html).toContain('aria-label="Voir le passage source"');
    expect(html).toContain('data-testid="impact-plan-b-btn"');
    expect(html).not.toContain('data-testid="quote-add-offer"');
    expect(html).not.toContain('data-testid="quote-draft"');
    expect(html).not.toContain("fq-headline");
    expect(html).not.toContain("not-mounted-raw-fragment");
  });
  it("uses only the original offers before review, then stops showing old values after apply",()=>{
    const ready=preview("en","ready",before,after), applied=preview("en","applied",before,after);
    expect(ready).toContain('data-testid="impact-preview-btn"');
    expect(ready).not.toContain("fq-before");
    expect(ready).not.toContain("Review the update");
    expect(applied).toContain('data-testid="impact-undo-btn"');
    expect(applied).not.toContain("fq-before");
    expect(applied).not.toContain('data-testid="impact-quote-winner"');
  });
  it("does not announce a winner at a tie and leaves legacy action panels outside",()=>{
    const html=preview("en","preview",before,[studio(117050,4),atelier(117050)]);
    expect(html).not.toContain('data-testid="impact-quote-winner"');
    expect(html).toContain("Tied offers");
    expect(preview("en","stale",before,after)).toContain('data-testid="impact-recalculate-btn"');
    expect(preview("en","preview",before,after,false)).not.toContain('data-testid="impact-generic-card"');
  });
});

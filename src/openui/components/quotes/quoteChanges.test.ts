import { describe,expect,it } from "vitest";
import type { ImpactProposal, QuoteImpactOffer } from "@/context/types";
import { observedQuoteNumber,quoteDiff } from "./quoteChanges";

const row=(id:string,name:string,totalCents:number,deliveryDays:number|null):QuoteImpactOffer=>({id,name,totalCents,deliveryDays});
const message=(before:QuoteImpactOffer[],after:QuoteImpactOffer[],quoteCurrency="€"):ImpactProposal=>({
  id:"synthetic",lang:"fr",kind:"quotes",quoteCurrency,status:"preview",workspaceId:"fixture",requestId:"req",
  baseRevision:0,sourceVersions:{},sourceId:"x",sourceFingerprint:"",excerptId:"",title:"",summary:"",
  messageText:"",highlightQuote:"",explanation:"",stateChanges:{},addedProvenance:[],
  quotesBefore:{offers:before,winner:null,maxDays:null},quotesAfter:{offers:after,winner:null,maxDays:null,gapCents:null},
});
describe("quote comparison alongside the affected offer",()=>{
  it("pairs reordered and reassigned IDs only through unambiguous vendor identity",()=>{
    const a=row("a","Orbé",13250,3), b=row("b","Atlas",18000,1);
    const result=quoteDiff(message([a,b],[row("a","Atlas",17000,1),row("b","ORBE",13250,5)]),"€");
    expect(result.byId.get("a")?.old).toBe(b);
    expect(result.byId.get("b")?.old).toBe(a);
    expect(result.removed).toEqual([]);
  });
  it("distinguishes removed, new, unchanged, and unavailable amounts",()=>{
    const result=quoteDiff(message([row("a","A",-1,null),row("c","C",0,0)],
      [row("b","B",-1,0),row("a","A",0,null)]),"€");
    expect(observedQuoteNumber(-1)).toBeNull();
    expect(observedQuoteNumber(0)).toBe(0);
    expect(result.byId.get("a")?.old?.totalCents).toBe(-1);
    expect(result.byId.get("b")?.old).toBeUndefined();
    expect(result.removed.map(x=>x.name)).toEqual(["C"]);
    expect(quoteDiff(message([row("a","A",0,null)],[row("b","A",0,null)]),"€").byId.size).toBe(0);
  });
  it("never attributes a change to one of two indistinguishable names or compares currencies",()=>{
    const p=message([row("a","Même",9,1),row("b","Meme",8,2)],[row("c","Meme",50,3)]);
    const result=quoteDiff(p,"€");
    expect(result.removed).toEqual([]);
    expect(result.byId.get("c")).toMatchObject({ambiguous:true});
    expect(result.byId.get("c")?.old).toBeUndefined();
    expect(quoteDiff(p,"$").valid).toBe(false);
  });
});

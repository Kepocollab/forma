import { formatCentsValue } from "../../contextFunctions";
import type { ImpactProposal, QuoteImpactOffer } from "@/context/types";
import { foldKey } from "@/plan/planTokens";

export type QuoteRowChange = { old?: QuoteImpactOffer; next: QuoteImpactOffer; ambiguous?: true };
export type QuoteDiff = { byId:Map<string,QuoteRowChange>; removed:QuoteImpactOffer[]; ambiguous:boolean; valid:boolean };
const identity=(name:string) => foldKey(name).trim().replace(/\s+/gu," ");
const uniq = (offers:readonly QuoteImpactOffer[]) => {
  const names = new Map<string, QuoteImpactOffer | null>();
  for (const item of offers) {
    const key=identity(item.name);
    if (key) names.set(key,names.has(key)?null:item);
  }
  return names;
};
export const observedQuoteNumber=(v:number|null) => typeof v==="number" && Number.isSafeInteger(v) && v>=0 ? v : null;

/** IDs on refreshed CSV rows can be reassigned. Only pair names that are unique on both sides. */
export function quoteDiff(proposal:ImpactProposal|undefined,currency:string):QuoteDiff {
  const byId=new Map<string,QuoteRowChange>();
  const old=proposal?.quotesBefore?.offers, next=proposal?.quotesAfter?.offers;
  if (!old || !next || !currency || proposal.quoteCurrency!==currency) return {byId,removed:[],ambiguous:false,valid:false};
  const oldNames=uniq(old), newNames=uniq(next);
  let ambiguous=false;
  for (const row of next) {
    const name=identity(row.name), prior=oldNames.get(name);
    if (!name || prior===null || newNames.get(name)===null) {
      ambiguous=true; byId.set(row.id,{next:row,ambiguous:true});
    } else if (!prior || observedQuoteNumber(prior.totalCents)!==observedQuoteNumber(row.totalCents) ||
      observedQuoteNumber(prior.deliveryDays)!==observedQuoteNumber(row.deliveryDays)) {
      byId.set(row.id,{old:prior,next:row});
    }
  }
  const removed=old.filter(row=>{
    const name=identity(row.name);
    if (!name || oldNames.get(name)===null || newNames.get(name)===null) { ambiguous=true;return false; }
    return !newNames.has(name);
  });
  return {byId,removed,ambiguous,valid:true};
}


/** The safe, typed correction is retained even when the pasted passage is forgotten. */
export function quoteChangeSource(proposal:ImpactProposal) {
  const candidates=proposal.addedProvenance.filter(e=>e.origin==="observed" && e.sourceId===proposal.sourceId &&
    e.excerptId===proposal.excerptId && /^quotes:(?:delay|cell):/.test(e.refId) &&
    e.originalValue!==undefined && e.originalValue!==e.valueDisplay);
  return candidates.length===1 ? candidates[0] : undefined;
}

export function quoteChangeNotice(proposal:ImpactProposal) {
  const source=quoteChangeSource(proposal);
  const unavailable=proposal.lang==="fr"?"non renseigné":"not provided";
  if (source) return `${source.label} ${source.originalValue==="—"?unavailable:source.originalValue} → ${source.valueDisplay}`;
  return proposal.summary || (proposal.lang==="fr"?"Nouvelles données reçues":"New data received");
}

type LiveWinner = {name:string;totalCents:number|null};
const snapshotWinner=(snapshot:ImpactProposal["quotesBefore"])=>{
  if (!snapshot?.winner) return undefined;
  const winners=snapshot.offers.filter(o=>identity(o.name)===identity(snapshot.winner!));
  const offer=winners.length===1?winners[0]:undefined;
  return offer && observedQuoteNumber(offer.totalCents)!==null ? offer : undefined;
};

export function quoteDecisionNotice(p:ImpactProposal,currency:string,winner:LiveWinner|null,tied:boolean) {
  const fr=p.lang==="fr";
  const before=snapshotWinner(p.quotesBefore), after=snapshotWinner(p.quotesAfter);
  if (p.quoteCurrency!==currency || !p.quotesBefore || !p.quotesAfter || p.quotesBefore.maxDays!==p.quotesAfter.maxDays)
    return fr?"Choix à vérifier":"Check the outcome";
  if (!winner) {
    const outcome=tied ? fr?"Offres à égalité":"Tied offers" : fr?"Aucune offre retenue":"No offer meets your limits";
    return before && p.quotesAfter.winner===null ? `${before.name} → ${outcome}` : outcome;
  }
  if (!winner || !after || after.name!==winner.name || after.totalCents!==winner.totalCents)
    return fr?"Choix à vérifier":"Check the outcome";
  if (!before) return `${after.name} · ${formatCentsValue(after.totalCents,currency)}`;
  const same=identity(before.name)===identity(after.name), d=after.totalCents-before.totalCents;
  const label=same ? after.name : `${before.name} → ${after.name}`;
  const delta=d===0 ? fr?"coût inchangé":"same cost" : `${d>0?"+":""}${formatCentsValue(d,currency)}`;
  return `${label} · ${delta}`;
}

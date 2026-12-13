import { asksForVerticalDays } from "../engine/verticalIntent";
import { spatialRequest, counts, plain, type Room } from "./spatialIntent";

type Lang = "fr" | "en";
type Issue = { issue:string };
type Milestone = { id:string; label:string; daysBefore:number };
type Timing = { days:number; milestones:Milestone[] };
type Budget = {
  limit:number; currency:string; groups:[string,string];
  entries:{id:string; label:string; amount:number; group:string}[];
};
type Card = { question:string; answer:string };
export type ToolSpec = {
  lang:Lang; title:string; room?:Room; timing?:Timing; budget?:Budget;
  cards?:Card[]; image?:boolean;
};
const capital = (word:string) => word.slice(0,1).toUpperCase()+word.slice(1);
const named = (prompt:string) => /(?:^|[\s:])["“«]\s*([^"”»\n]{2,72})\s*["”»]/.exec(prompt)?.[1]?.trim();
const number = (raw:string) => Number(raw.replace(/[ \u00a0\u202f]/g,"").replace(/,(?=\d{3}(?:\D|$))/g,"").replace(",","."));

function budgetRequest(prompt:string,fr:boolean):Budget | Issue | null {
  const clean=prompt.replace(/[\u00A0\u202F]/g," ").replace(/\b(?:euros?|EUR)\b/gi,"€");
  const amount=/(?:[€$£]\s*)?(?:\d{1,3}(?:[ ,]\d{3})+|\d+)(?:[.,]\d{1,2})?\s*[€$£]?/g;
  const text=plain(clean);
  if (!/\b(?:budget|enveloppes?|envelopes?|plafond|cap)\b/.test(text)) return null;
  const status=/\b(prevu\w*|paye\w*|planned|paid|enveloppes?|envelopes?)\b/.test(text);
  const match=/(?:\bbudget(?:\s+(?:de|of|total|global|disponible|is))?|\b(?:j.ai|plafond|cap))\s*[:=]?\s*([€$£]?\s*\d[\d ,.\u00A0\u202F]*[€$£]?)/iu.exec(clean);
  if (!status && (!match || (clean.match(/[€$£]/g)?.length??0)<3)) return null;
  if (!match && !/\b(?:planned|paid|prevu|paye)\b/.test(text)) return null;
  const issue={issue:fr?"Précise le budget puis chaque prix, dans une seule devise : « Budget 100 € : Bois 40 €, Colle 6 € ».":
    "Give the limit and each price in one currency, for example “Budget $100: Wood $40, Glue $6”."};
  const currencies=new Set(clean.match(/[€$£]/g)??[]);
  if (!match?.[1] || currencies.size!==1) return issue;
  const limit=number(match[1].replace(/[€$£]/g,"").trim().replace(/[,.]$/,""));
  if (!Number.isFinite(limit)||limit<=0||limit>1e9) return issue;
  const currency=[...currencies][0]!;
  const groups:[string,string]=fr?["Prévu","Payé"]:["Planned","Paid"];
  const entries:Budget["entries"]=[];
  const raw=clean.slice(match.index+match[0].length).trim().replace(/^\s*[:;,.\-–—]\s*/,"");
  const parts=raw.split(/[,;•\n](?!\d)|\.(?!\d)|\s+(?:et|and)\s+/i);
  for (const [i,part] of parts.entries()) {
    if (!part.trim()) continue;
    const found=Array.from(part.matchAll(amount));
    const hasMoney=/[€$£]/.test(part);
    if (!found.length || found.length>1 || /[\d.]\s*(?:jours?|days?|m|cm|heures?|weeks?)\b/i.test(part)) {
      if (hasMoney || parts.slice(i+1).some(p=>/[€$£]/.test(p)) ||
          /\b(?:a confirmer|inconnu\w*|tbd|unknown|pending)\b/.test(plain(part))) return issue;
      if (entries.length) break;
      continue;
    }
    const token=found[0]!;
    if (/[−-]\s*[€$£]?\s*\d/.test(part)) return issue;
    const prefix=part.slice(0,token.index).trim().replace(/^[-•*]\s*/,"").replace(/\s*[:=]\s*$/,"");
    const suffix=part.slice(token.index+token[0].length).trim().replace(/^[.:=]\s*/,"");
    const state=/(?:\bpaid\b|\bpay[ée]e?s?(?!\p{L}))/iu;
    const paid=state.test(part);
    const name=capital((prefix||suffix).replace(/\(?\b(?:planned|paid|pr[ée]vu|pay[ée])e?s?\)?$/iu,"").trim());
    if (!name || name.length>56 || !/^[\p{L}][\p{L}\d '\u2019&-]*$/u.test(name)) return issue;
    if (prefix&&suffix&&!/^\(?(?:planned|paid|pr[ée]vu|pay[ée])e?s?\)?$/iu.test(suffix)) return issue;
    const price=number(token[0].replace(/[€$£]/g,""));
    if (!Number.isFinite(price)||price<0||price>1e9 || entries.length>=24) return issue;
    entries.push({id:"line-"+(entries.length+1),label:name,amount:price,group:groups[paid?1:0]});
  }
  if (!entries.length) return issue;
  return {limit,currency,groups,entries};
}

function timingRequest(prompt:string,fr:boolean,linked:boolean): Timing | Issue | null {
  const raw=prompt.replace(/[−–—‑]/g,"-");
  const marker=/\b[JD]\s*(?:-\s*(\d{1,3})|(0))\b/i;
  const hasMarkers=marker.test(raw);
  if (!asksForVerticalDays(raw) && !(hasMarkers && (linked || /\b(?:jalons?|milestones?|days?|jours?)\b/i.test(raw)))) return null;
  const daysText=plain(raw);
  const quantity=/\b(\d+|[a-z]+)\s*(?:jours?|days?)\b/g;
  const explicit=/\b(?:il reste|reste encore|restent|depart|commenc\w*|partir de|start(?:ing)?(?: at| with)?|begin(?: with)?|initial(?:ly)?)\s*(?:[:=]|a)?\s*(\d+|[a-z]+)\s*(?:jours?|days?)\b/;
  const candidates=[explicit.exec(daysText)?.[1],...Array.from(daysText.matchAll(quantity),m=>m[1])];
  const stated=candidates.map(value=>value && /^\d+$/.test(value)?Number(value):value && Object.hasOwn(counts,value)?counts[value]:undefined).find(n=>n!==undefined);
  if ((stated===undefined&&hasMarkers) || Number(stated)>365 || /(?:-\s*|\d[.,])\d+\s*(?:jours?|days?)\b/.test(daysText))
    return {issue:fr?"Combien de jours reste-t-il ? Indique une valeur entre 0 et 365.":"How many days remain? Enter a number between 0 and 365."};
  const days=Number(stated??0);
  const milestones:Milestone[]=[];
  for(const clause of raw.split(/[.;,\n:•]/)) {
    const m=marker.exec(clause);
    if (!m) continue;
    const left=clause.slice(0,m.index).replace(/\s+(?:à|au|at|on|by)\s*$/i,"").replace(/^\s*(?:et |and |[-*]\s*)/i,"").trim();
    const label=capital(left || clause.slice(m.index+m[0].length).replace(/^\s*[-:]\s*/,"").trim());
    const daysBefore=Number(m[1]??m[2]);
    if (label.length>60 || !label || milestones.length>=12 || daysBefore>365)
      return {issue:fr?"Indique un jalon par ligne, par exemple « Livraison à J−2 ».":"Give one milestone per line, e.g. “Delivery D-2”."};
    milestones.push({id:"step-"+(milestones.length+1),label,daysBefore});
  }
  return { days,milestones };
}

function cardsFrom(prompt:string,fr:boolean): Card[] | Issue | null {
  if (!/\b(?:flash\s*cards?|cartes? de (?:revision|memoire)|fiches? de revision)\b/.test(plain(prompt))) return null;
  const issue={issue:fr?"Ajoute les paires à réviser, par exemple « Matin = morning ; Soir = evening ».":
    "Add your front and back pairs, for example “Matin = morning; Soir = evening”."};
  const cards:Card[]=[];
  const separator=prompt.search(/[:\n]/);
  if(separator<0) return issue;
  const list=prompt.substring(separator+1).trim();
  for(const row of list.split(/[;\n•]/).filter(s=>s.trim())) {
    const pair=row.replace(/\.\s*$/,"").split(/\s*(?:=>|→|=|:)\s*/);
    const question=pair[0]?.trim(), answer=pair[1]?.trim();
    if (pair.length!==2 || !question || !answer || question.length>150 || answer.length>280 || cards.length>=40) return issue;
    cards.push({question,answer});
  }
  return cards.length?cards:issue;
}

/** Pure extraction, shared by local generation and acceptance of streamed controls.
 * A local limitation is not a reason to block a more capable model. */
export function readToolSpec(prompt:string):ToolSpec | Issue | null {
  const text=plain(prompt);
  const fr=/\b(?:salle|atelier|budget de|deplacer|gliss\w+|jours?|etat|pre[vw]u|paye|cartes?|espace|annoter|repere\w*|boites?|etagere|oeuvres?|placer|plan de)\b/.test(text) || /[àâçèéêùœ]/i.test(prompt);
  const lang=fr?"fr":"en";
  const room=spatialRequest(prompt,fr);
  if (room && "issue" in room) return room;
  const budget=budgetRequest(prompt,fr);
  if (budget && "issue" in budget) return budget;
  const timing=timingRequest(prompt,fr,!!(room||budget));
  if (timing && "issue" in timing) return timing;
  const cards=cardsFrom(prompt,fr);
  if (cards && "issue" in cards) return cards;
  const image=!room && /\b(?:photo|image|picture)s?\b/.test(text) && /\b(?:annot\w*|pins?|reperes?|markers?)\b/.test(text);
  if (!room&&!budget&&!timing&&!cards&&!image) return null;
  const title=room?named(prompt)??room.title:budget?"Budget":cards?(fr?"Révision":"Review"):image?(fr?"Annotations":"Image notes"):fr?"Durée":"Duration";
  return {lang,title,...(room&&{room}),...(timing&&{timing}),...(budget&&{budget}),...(cards&&{cards}),...(image&&{image})};
}

function literal(value:unknown):string {
  // OpenUI record keys are identifiers, never user-provided strings.
  if(Array.isArray(value)) return "["+value.map(literal).join(", ")+"]";
  if(value!==null && typeof value==="object")
    return "{"+Object.entries(value).map(([field,v])=>field+": "+literal(v)).join(", ")+"}";
  return JSON.stringify(value);
}

export function instrumentRequest(prompt:string) {
  const spec=readToolSpec(prompt);
  if (!spec || "issue" in spec) return spec;
  const {room,budget,timing,cards,image,lang,title}=spec;
  const lines:string[]=[], ids:string[]=[];
  const fr=lang==="fr";
  if (room) {
    ids.push("spatial");
    lines.push('$layout = "{}"', "spatial = SpatialBoard("+[literal(room.title),room.width,room.height,literal(room.items),"$layout",literal(lang)].join(", ")+")");
  }
  if (budget) {
    ids.push("budget");
    lines.push('$envelopeMoves = "{}"', "budget = EnvelopeBoard("+['"Budget"',literal(budget.entries),literal(budget.groups),literal(budget.currency),"$envelopeMoves",literal(lang),budget.limit].join(", ")+")");
  }
  if (timing) {
    ids.push("measure"); lines.push("$days = "+timing.days);
    const args=[literal(fr?"Durée":"Duration"),"$days",Math.max(30,timing.days,...timing.milestones.map(m=>m.daysBefore)),literal(lang)];
    if(timing.milestones.length) {
      lines.push('$milestones = "{}"');
      args.push(literal(timing.milestones),"$milestones");
    }
    lines.push("measure = DayMeasure("+args.join(", ")+")");
  }
  if (cards) {
    ids.push("review");
    lines.push('$deckState = "{}"',"review = ReviewDeck("+[literal(fr?"Révision":"Review"),literal(cards),"$deckState",literal(lang)].join(", ")+")");
  }
  if (image) {
    ids.push("markup");
    lines.push('$marks = "{}"',"markup = MarkupBoard("+[literal(fr?"Annotations":"Image notes"),"$marks",literal(lang)].join(", ")+")");
  }
  return {id:"instruments",title,code:["root = Surface(["+ids.join(", ")+"])",...lines].join("\n")};
}

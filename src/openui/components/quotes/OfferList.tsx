import { ArrowDown, ArrowUp, ArrowUpRight, Check, MailQuestion, Pencil } from "lucide-react";
import { Fragment, useId, useState, type CSSProperties, type ReactNode } from "react";
import { formatCentsValue } from "../../contextFunctions";
import { useFormaHost } from "../../hostContext";
import type { ParsedQuoteOffer } from "@/context/impact/quotesMath";
import { effectiveDays } from "@/context/impact/quoteLimits";
import { quoteStatus, type QuoteModel } from "@/context/impact/quoteModel";
import { decideQuote } from "@/context/impact/quoteReply";
import type { ImpactProposal } from "@/context/types";
import { observedQuoteNumber, type QuoteDiff } from "./quoteChanges";

type InlineImpact = {proposal:ImpactProposal;diff:QuoteDiff;controls:ReactNode};
function Former({value,fr,id}:{value:string;fr:boolean;id:string}) {
  return <span id={id} className="fq-before">{fr?"Avant : ":"Before: "}<del>{value}</del></span>;
}

type SortKey = "name" | "arrival" | "total";
export function OfferList({ model, decide, disabled, edit, ask, setDays, impact }: {
  model: QuoteModel; decide: ReturnType<typeof decideQuote>; disabled: boolean; impact?: InlineImpact;
  setDays: (days: number) => void;
  edit: (offer: ParsedQuoteOffer) => void; ask: (vendor: string) => void;
}) {
  const host = useFormaHost();
  const uid = useId();
  const context = host?.context;
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "total", dir: 1 });
  const [query, setQuery] = useState("");
  const { table, book, limits } = model;
  const fr = book.lang === "fr";
  const comparingOffers = table.offers.length > 1;
  const label = { name: fr ? "Offre" : "Offer", arrival: fr ? "Réception" : "Arrival", total: "Total" };
  const preview=impact?.proposal.status==="preview" ? impact : undefined;
  const oldDays = Array.from(preview?.diff.byId.values() ?? [], d=>observedQuoteNumber(d.old?.deliveryDays??null)??0);
  const last = Math.max(0, ...oldDays, ...table.offers.map((o) => o.deliveryDays ?? 0));
  const end = Math.max(last, limits.filterDelay ? limits.maxDays : 0, 1);
  const position = (n: number) => (`${100 * n / end}%`);
  const unit = fr ? "j" : "d";
  const display = (n: number) => formatCentsValue(n, book.currency);
  const numberOf = (o: ParsedQuoteOffer) => sort.key === "arrival" ? o.deliveryDays : o.totalCents;
  const offers = table.offers.filter((o) => o.name.toLowerCase().includes(query.toLowerCase().trim())).sort((a, b) => {
    if (sort.key === "name") return sort.dir * a.name.localeCompare(b.name);
    const x = numberOf(a), y = numberOf(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return sort.dir * (x - y) || a.name.localeCompare(b.name);
  });
  const inspect = (ref: string, element: HTMLElement) => context?.inspectProvenance(ref, element);
  const has = (ref: string) => Boolean(context?.provenanceByRef[ref]);
  const touched=impact?.proposal.quoteTargetVendor;
  const targeted=touched ? offers.filter(o=>o.name===touched) : [];
  const at=targeted.length===1 ? targeted[0]?.id : offers.find(o=>impact?.diff.byId.has(o.id))?.id ?? null;
  const gap=preview?.diff.valid && decide.gapCents===preview.proposal.quotesAfter?.gapCents ? observedQuoteNumber(decide.gapCents) : null;
  const notGiven = fr ? "non renseigné" : "not provided";
  const dayText = (n:number|null)=> n===null ? notGiven : `${n} ${unit}`;
  const costText = (n:number|null)=> n===null ? notGiven : display(n);
  return <section className="fq-table" data-testid="forma-data-table" aria-label={fr ? "Détail des offres" : "Offer breakdown"}>
    {table.offers.length >= 5 && <input className="fq-search" type="search" aria-label={fr ? "Filtrer" : "Filter"} placeholder={fr ? "Rechercher une offre" : "Search offers"}
      value={query} onChange={(e) => setQuery(e.target.value)} />}
    <div className="fq-matrix" data-scaled={last > 0}>
      {last > 0 && limits.filterDelay && <div className="fq-scale" style={{ "--until": position(limits.maxDays) } as CSSProperties}>
        <input type="range" min={0} max={end} step={1} value={limits.maxDays}
          aria-label={fr ? "Déplacer la limite de réception" : "Move arrival deadline"} data-testid="quote-scale"
          aria-valuetext={`${limits.strictDays ? "<" : "≤"} ${limits.maxDays} ${unit}`}
          onChange={(e) => setDays(Math.max(Number(limits.strictDays), e.currentTarget.valueAsNumber))}
          disabled={disabled} />
      </div>}
    <div className="fq-grid fq-cols">
      {(["name", "arrival", "total"] as const).map((key) => <button key={key} type="button" onClick={() => setSort({ key, dir: sort.key === key && sort.dir === 1 ? -1 : 1 })}>
        {key === "arrival" ? <><span>{label[key]}</span><span className="fq-short">{fr ? "Délai" : "Days"}</span></> : label[key]} {sort.key === key && (sort.dir === 1 ? <ArrowUp size={11}/> : <ArrowDown size={11}/>)}
      </button>)}
      {last > 0 && <div aria-hidden className="fq-axis"><span>0</span><span>{end} {unit}</span></div>}
    </div>
    {offers.map((offer) => {
      const row = `quotes:row:${offer.id}`, lead = `quotes:delay:${offer.id}`;
      const isBest = comparingOffers && offer === decide.winner;
      const pending = decide.missing.includes(offer);
      const late = limits.filterDelay && offer.deliveryDays !== null && offer.deliveryDays > effectiveDays(limits);
      const blocked = !decide.eligible.includes(offer);
      const status = quoteStatus(offer, limits, fr);
      const delta = decide.winner?.totalCents != null && offer.totalCents != null ? offer.totalCents - decide.winner.totalCents : null;
      const hint = blocked ? status : isBest ? fr ? "Retenue" : "Best fit" : decide.tied.includes(offer) ? fr ? "À égalité" : "Tied" : "";
      const raw=preview?.diff.byId.get(offer.id);
      const change=raw?.next.name===offer.name ? raw : undefined;
      const old=change?.old;
      const oldPrice=observedQuoteNumber(old?.totalCents??null), oldArrival=observedQuoteNumber(old?.deliveryDays??null);
      const newPrice=observedQuoteNumber(change?.next.totalCents??null), newArrival=observedQuoteNumber(change?.next.deliveryDays??null);
      const movedPrice=!!old && oldPrice!==newPrice && newPrice===offer.totalCents;
      const movedArrival=!!old && oldArrival!==newArrival && newArrival===offer.deliveryDays;
      const nameChanged=comparingOffers && preview && !isBest && !change?.ambiguous && preview.proposal.quotesBefore?.winner===offer.name &&
        preview.proposal.quotesBefore.offers.filter(o=>o.name===offer.name).length===1;
      const verdict=Boolean(preview && isBest);
      const noteId=(which:string)=>`${uid}-${which}-${offer.id}`;
      return <Fragment key={offer.id}><div className={verdict?"fq-grid fq-row fq-verdict fq-preview-verdict":"fq-grid fq-row"}
        data-testid={verdict?"impact-quote-winner":undefined} data-change={change ? change.ambiguous ? "unpaired" : old ? "modified" : "added" : undefined}
        data-selected={isBest} data-excluded={blocked} data-late={late}>
        <button type="button" className="fq-name" data-row-id={offer.id} data-source-ref={row}
          disabled={!has(row)} aria-label={offer.name} onClick={(e) => inspect(row, e.currentTarget)}>
          <span>{offer.name}{isBest ? <Check size={14} /> : has(row) && <ArrowUpRight size={12}/>}</span>
          {verdict ? <small>{fr?"Retenue après":"Best fit after"}</small> : hint && <small>{hint}</small>}
          {nameChanged && <small className="fq-hint-before">{fr?"Retenue avant":"Best fit before"}</small>}
          {change && !old && <small>{change.ambiguous ? fr?"Nom à distinguer":"Name needs clarification" : fr?"Nouvelle offre":"New offer"}</small>}
        </button>
        {last > 0 && <div aria-hidden className="fq-track">
          {movedArrival && oldArrival!==null && <span className="fq-former-mark" style={{left:position(oldArrival)}}/>}
          {offer.deliveryDays !== null && <span style={{ left: position(offer.deliveryDays) }} />}
        </div>}
        <button type="button" className="fq-amount" data-source-ref={lead} disabled={!has(lead)}
          onClick={(e) => inspect(lead, e.currentTarget)} aria-label={`${offer.name} · ${label.arrival}`}
          aria-describedby={[movedArrival&&noteId("arrival"),noteId("now-arrival")].filter(Boolean).join(" ")}>
          {movedArrival && <Former id={noteId("arrival")} fr={fr} value={dayText(oldArrival)}/>}
          <span id={noteId("now-arrival")} className={movedArrival?"fq-value-changed":undefined}>
            {movedArrival && <span className="sr-only">{fr?"Après : ":"After: "}</span>}{offer.deliveryDays===null?<><span aria-hidden>—</span><span className="sr-only">{notGiven}</span></>:dayText(offer.deliveryDays)}</span>
        </button>
        <button type="button" className="fq-amount" disabled={!has(row)}
          onClick={(e) => inspect(row, e.currentTarget)} aria-label={`${offer.name} · Total`}
          aria-describedby={[movedPrice&&noteId("total"),noteId("now-total"),verdict&&gap!==null&&noteId("gap")].filter(Boolean).join(" ")}>
          {movedPrice && <Former id={noteId("total")} fr={fr} value={costText(oldPrice)}/>}
          <span id={noteId("now-total")} className={movedPrice?"fq-value-changed":undefined}>
            {movedPrice && <span className="sr-only">{fr?"Après : ":"After: "}</span>}{offer.totalCents===null?<><span aria-hidden>—</span><span className="sr-only">{notGiven}</span></>:display(offer.totalCents)}</span>
          {verdict && gap!==null && <small id={noteId("gap")} data-testid="impact-quote-gap">{fr?"Écart au 2e":"Gap to 2nd"} · {display(gap)}</small>}
          {!preview && delta != null && delta !== 0 && <small>{delta > 0 ? "+" : ""}{display(delta)}</small>}
        </button>
        <div className="fq-tools">
          {pending && !disabled && !book.mixed && <button className="fq-icon" type="button" aria-label={fr ? `Demander à ${offer.name}` : `Ask ${offer.name}`}
            onClick={() => ask(offer.id)}><MailQuestion size={15}/></button>}
          {!disabled && context?.correctQuote && !book.mixed && <button className="fq-icon" type="button" aria-label={fr ? `Corriger ${offer.name}` : `Edit ${offer.name}`}
            onClick={() => edit(offer)}><Pencil size={13}/></button>}
        </div>
      </div>{at===offer.id && impact?.controls}</Fragment>;
    })}
    {preview && preview.diff.removed.length>0 && <div className="fq-changes-removed">
      <strong>{fr?"Offres retirées":"Removed offers"}</strong>
      {preview.diff.removed.map(o=><span key={o.id}>{o.name} · <del>{costText(observedQuoteNumber(o.totalCents))}</del></span>)}
    </div>}
    {preview?.diff.ambiguous && <p className="fq-change-caution">{fr?
      "Certaines offres de même nom ne peuvent pas être comparées avec certitude.":
      "Some offers share a name and can’t be matched reliably."}</p>}
    {at===null && impact?.controls}
    </div>
    {offers.length === 0 && <p className="fq-empty">{fr ? "Aucune offre correspondante" : "No matching offer"}</p>}
  </section>;
}

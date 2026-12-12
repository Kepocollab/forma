import { ArrowDown, ArrowUp, ArrowUpRight, Check, MailQuestion, Pencil } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { formatCentsValue } from "../../contextFunctions";
import { useFormaHost } from "../../hostContext";
import type { ParsedQuoteOffer } from "@/context/impact/quotesMath";
import { effectiveDays } from "@/context/impact/quoteLimits";
import { quoteStatus, type QuoteModel } from "@/context/impact/quoteModel";
import { decideQuote } from "@/context/impact/quoteReply";

type SortKey = "name" | "arrival" | "total";
export function OfferList({ model, decide, disabled, edit, ask, setDays }: {
  model: QuoteModel; decide: ReturnType<typeof decideQuote>; disabled: boolean;
  setDays: (days: number) => void;
  edit: (offer: ParsedQuoteOffer) => void; ask: (vendor: string) => void;
}) {
  const host = useFormaHost();
  const context = host?.context;
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "total", dir: 1 });
  const [query, setQuery] = useState("");
  const { table, book, limits } = model;
  const fr = book.lang === "fr";
  const label = { name: fr ? "Offre" : "Offer", arrival: fr ? "Réception" : "Arrival", total: "Total" };
  const last = Math.max(0, ...table.offers.map((o) => o.deliveryDays ?? 0));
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
      const isBest = offer === decide.winner;
      const pending = decide.missing.includes(offer);
      const late = limits.filterDelay && offer.deliveryDays !== null && offer.deliveryDays > effectiveDays(limits);
      const blocked = !decide.eligible.includes(offer);
      const status = quoteStatus(offer, limits, fr);
      const delta = decide.winner?.totalCents != null && offer.totalCents != null ? offer.totalCents - decide.winner.totalCents : null;
      const hint = blocked ? status : isBest ? fr ? "Retenue" : "Best fit" : decide.tied.includes(offer) ? fr ? "À égalité" : "Tied" : "";
      return <div key={offer.id} className="fq-grid fq-row" data-selected={isBest} data-excluded={blocked} data-late={late}>
        <button type="button" className="fq-name" data-row-id={offer.id} data-source-ref={row}
          disabled={!has(row)} aria-label={offer.name} onClick={(e) => inspect(row, e.currentTarget)}>
          <span>{offer.name}{isBest ? <Check size={14} /> : has(row) && <ArrowUpRight size={12}/>}</span>
          {hint && <small>{hint}</small>}
        </button>
        {last > 0 && <div aria-hidden className="fq-track">
          {offer.deliveryDays !== null && <span style={{ left: position(offer.deliveryDays) }} />}
        </div>}
        <button type="button" className="fq-amount" data-source-ref={lead} disabled={!has(lead)}
          onClick={(e) => inspect(lead, e.currentTarget)} aria-label={`${offer.name} · ${label.arrival}`}>
          {offer.deliveryDays === null ? "—" : `${offer.deliveryDays} ${fr ? "j" : "d"}`}
        </button>
        <button type="button" className="fq-amount" disabled={!has(row)}
          onClick={(e) => inspect(row, e.currentTarget)} aria-label={`${offer.name} · Total`}>
          <span>{offer.totalCents === null ? "—" : display(offer.totalCents)}</span>
          {delta != null && delta !== 0 && <small>{delta > 0 ? "+" : ""}{display(delta)}</small>}
        </button>
        <div className="fq-tools">
          {pending && !disabled && !book.mixed && <button className="fq-icon" type="button" aria-label={fr ? `Demander à ${offer.name}` : `Ask ${offer.name}`}
            onClick={() => ask(offer.id)}><MailQuestion size={15}/></button>}
          {!disabled && context?.correctQuote && !book.mixed && <button className="fq-icon" type="button" aria-label={fr ? `Corriger ${offer.name}` : `Edit ${offer.name}`}
            onClick={() => edit(offer)}><Pencil size={13}/></button>}
        </div>
      </div>;
    })}
    </div>
    {offers.length === 0 && <p className="fq-empty">{fr ? "Aucune offre correspondante" : "No matching offer"}</p>}
  </section>;
}

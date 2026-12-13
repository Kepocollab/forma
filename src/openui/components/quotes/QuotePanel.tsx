import { ArrowUpRight, Clock3, MessageSquarePlus, PenLine, Plus, Undo2 } from "lucide-react";
import { useState } from "react";
import { QuoteInlineChange } from "./QuoteInlineChange";
import { quoteDecisionNotice, quoteDiff } from "./quoteChanges";
import type { QuoteLimits } from "@/context/impact/quoteLimits";
import { formatCentsValue } from "../../contextFunctions";
import { useFormaHost } from "../../hostContext";
import { quoteSummary, type QuoteModel } from "@/context/impact/quoteModel";
import { decideQuote, quoteDraft, quoteTradeoff, readDraft } from "@/context/impact/quoteReply";
import type { ParsedQuoteOffer } from "@/context/impact/quotesMath";
import { OfferList } from "./OfferList";
import { QuoteControls } from "./QuoteControls";
import { CopyText, OfferEditDialog, QuoteDraftDialog } from "./QuoteDialog";

export function QuotePanel({ model, update, saveReply, winnerName, gap }: {
  model: QuoteModel; update: (limits: Partial<QuoteLimits>) => void; saveReply: (reply: string) => void;
  winnerName: string; gap: string;
}) {
  const host = useFormaHost();
  const ctx = host?.context;
  const { book, limits } = model;
  const fr = book.lang === "fr";
  const proposal = host?.inlineQuoteImpact && ctx?.proposal?.kind==="quotes" ? ctx.proposal : undefined;
  const comparing = proposal?.status==="preview";
  const [trial, setTrial] = useState<QuoteLimits | null>(null);
  const [edit, setEdit] = useState<ParsedQuoteOffer | "new" | null>(null);
  const [draftFor, setDraftFor] = useState<string | null>(null);
  const disabled = Boolean(host?.readOnly || ctx?.proposal?.status === "preview");
  const testing = !disabled && trial !== null;
  const current = testing ? { ...model, limits: trial } : model;
  const decision = decideQuote(current);
  const { winner, tied, faster, earlierDays } = decision;
  const impact = proposal && ctx ? {proposal,diff:quoteDiff(proposal,book.currency),
    controls:<QuoteInlineChange proposal={proposal} context={ctx} noWinner={!winner}
      outcome={comparing?quoteDecisionNotice(proposal,book.currency,winner,tied.length>0):""}/>}:undefined;
  const single = current.table.offers.length === 1 ? current.table.offers[0] : undefined;
  const offer = single ?? winner ?? tied[0];
  const baseline = testing ? decideQuote(model).winner : null;
  const money = (n: number) => formatCentsValue(n, book.currency);
  const delta = baseline?.totalCents != null && winner?.totalCents != null ? winner.totalCents - baseline.totalCents : null;
  const nextDraft = quoteDraft(model);
  const draft = readDraft(model.reply, nextDraft);
  const label = single ? fr ? "Une seule offre" : "Only one offer"
    : testing ? fr ? "Simulation" : "Preview"
    : tied.length ? fr ? "Prix et délai identiques" : "Same price and delivery"
    : !winner ? fr ? "Offres retenues" : "Eligible offers"
    : decision.missing.length ? fr ? "Prix confirmé le plus bas" : "Lowest confirmed price"
    : fr ? "Prix le plus bas selon tes critères" : "Lowest price within your limits";
  const result = testing ? winner?.name ?? (tied.length ? fr ? "À égalité" : "Tied" : undefined) : winnerName;
  const title = single?.name ?? result ?? (fr ? "Aucune" : "None");
  const ask = (id = "") => setDraftFor(id);
  const trade = single && winner ? fr ? "Ajoute une autre offre pour comparer." : "Add a second offer to compare." : quoteTradeoff(current);
  const received = single ? [
    single.name, single.totalCents !== null && money(single.totalCents),
    single.deliveryDays !== null && `${single.deliveryDays} ${fr ? "j" : "d"}`,
  ].filter(Boolean).join(" · ") : quoteSummary(current);
  const summary = [received, trade].join("\n");
  const more = fr ? "Gagner un jour" : "One day sooner";
  const draftLabel = draft.stale ? fr ? "Revoir le brouillon" : "Review draft" : draft.edited ? fr ? "Reprendre ma réponse" : "Continue draft"
    : !winner ? fr ? "Demander une précision" : "Ask for details" : fr ? "Préparer ma réponse" : "Draft a reply";
  return <section className="fq" data-testid="quote-decision">
    <div className="fq-top">
      <div className="fq-summary">
        {comparing ? book.subject && <span className="fq-eyebrow">{book.subject}</span> : <>
        <span className="fq-eyebrow">{[book.subject, label].filter(Boolean).join(" · ")}</span>
        <div aria-live="polite" aria-atomic="true" className="fq-verdict" key={title}>
          <button type="button" disabled={testing || !ctx?.provenanceByRef["quotes:winner"]} data-source-ref="quotes:winner"
            data-testid="provenance-trigger-quotes:winner" className="fq-headline" onClick={(e) => ctx?.inspectProvenance("quotes:winner", e.currentTarget)}>
            {title} {!testing && ctx?.provenanceByRef["quotes:winner"] && <ArrowUpRight size={14} />}
          </button>
          {offer?.totalCents != null && <span className="fq-price">{money(offer.totalCents)}</span>}
          {offer?.deliveryDays != null && <span className="fq-days">{offer.deliveryDays} {fr ? "j" : "d"}</span>}
        </div>
        <p data-testid="quote-tradeoff">{testing && delta != null
          ? fr ? `${delta > 0 ? "+" : ""}${money(delta)} par rapport à ${baseline?.name}.` : `${delta > 0 ? "+" : ""}${money(delta)} compared with ${baseline?.name}.` : trade}</p>
        </>}
      </div>
      <QuoteControls currency={book.currency} limits={current.limits} fr={fr} disabled={disabled || testing} update={update} />
    </div>
    <div className="fq-actions">
      {testing ? <>
        <button type="button" data-testid="quote-trial-cancel" className="fq-btn forma-press" onClick={() => setTrial(null)}><Undo2 size={14}/>{fr ? "Annuler" : "Cancel"}</button>
        <button type="button" data-testid="quote-trial-apply" className="fq-btn fq-main forma-press" onClick={() => { update(trial); setTrial(null); }}>
          {fr ? "Garder ce délai" : "Keep deadline"}
        </button>
      </> : <>
        {faster && !disabled && <button type="button" data-testid="quote-faster" className="fq-btn forma-press" onClick={() =>
          setTrial({ ...limits, strictDays: false, filterDelay: true, maxDays: faster.deliveryDays! })}>
          <Clock3 size={14}/>{earlierDays === 1 ? more : fr ? `Gagner ${earlierDays} jours` : `${earlierDays} days sooner`}
        </button>}
        {(nextDraft || draft.edited) && !disabled && <button type="button" className="fq-btn fq-main forma-press" data-testid="quote-draft" onClick={() => ask()}>
          <PenLine size={14} />{draftLabel}
        </button>}
      </>}
    </div>
    <OfferList model={current} decide={decision} disabled={disabled || testing} impact={impact}
      edit={setEdit} ask={ask} setDays={(maxDays) => update({ maxDays })} />
    <div className="fq-footer">
      {ctx?.correctQuote && !book.mixed && !disabled && !testing && book.offers.length < 100 &&
        <button type="button" className="fq-btn" data-testid="quote-add-offer" onClick={() => setEdit("new")}>
          <Plus size={14}/>{fr ? "Ajouter une offre" : "Add offer"}
        </button>}
      {ctx?.onAddUpdate && !disabled && !testing && <button type="button" data-testid="quote-add-update" className="fq-btn" onClick={ctx.onAddUpdate}>
        <MessageSquarePlus size={14}/>{fr ? "Ajouter un message" : "Add a message"}
      </button>}
      {!comparing && !single && !testing && gap !== "—" && !faster && <span>{fr ? "Écart au 2e" : "Gap to 2nd"} · {gap}</span>}
      {!comparing && <CopyText label={single ? fr ? "Copier l’offre" : "Copy offer" : fr ? "Copier le comparatif" : "Copy comparison"} text={summary} fr={fr} />}
    </div>
    {!disabled && draftFor !== null && <QuoteDraftDialog model={model} vendor={draftFor || undefined} close={() => setDraftFor(null)} save={saveReply} />}
    {!disabled && edit && ctx?.correctQuote && <OfferEditDialog model={model} offer={edit === "new" ? undefined : edit} close={() => setEdit(null)} save={ctx.correctQuote}/>}
  </section>;
}

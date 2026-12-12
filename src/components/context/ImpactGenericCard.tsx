import { RotateCcw, X } from "lucide-react";
import { formatCentsValue } from "@/openui/contextFunctions";
import type { AmbiguityChoice, ImpactProposal } from "@/context/types";
import { getImpactCopy } from "./contextLabels";
import { ImpactMessageCard } from "./ImpactMessageCard";
import { ImpactResolutionCard } from "./ImpactResolutionCard";

export interface ImpactGenericCardProps {
  proposal: ImpactProposal;
  applying?: boolean;
  onPreview: () => void;
  onApply: () => Promise<void> | void;
  onRevert: () => void;
  onUndo: () => void;
  onSavePlanB?: () => void;
  onRecalculate?: () => void;
  onResolveChoice?: (choice: AmbiguityChoice) => void;
  onInspectProvenance?: (refId: string, anchorEl: HTMLElement) => void;
}

export function ImpactGenericCard({
  proposal,
  applying = false,
  onPreview,
  onApply,
  onRevert,
  onUndo,
  onSavePlanB,
  onRecalculate,
  onResolveChoice,
}: ImpactGenericCardProps) {
  if (proposal.kind === "ambiguous" || proposal.kind === "contradiction") {
    return (
      <ImpactResolutionCard
        proposal={proposal}
        onResolveChoice={onResolveChoice}
        onRevert={onRevert}
      />
    );
  }

  const copy = getImpactCopy(proposal.lang);
  const before = proposal.quotesBefore?.offers.find((o) => o.name === proposal.quotesBefore?.winner);
  const after = proposal.quotesAfter?.offers.find((o) => o.name === proposal.quotesAfter?.winner);
  const gap = proposal.quotesAfter?.gapCents;
  const fr = proposal.lang === "fr";
  const delta = before && after ? after.totalCents - before.totalCents : null;
  const money = (n: number) => formatCentsValue(n, proposal.quoteCurrency ?? (fr ? "€" : "$"));
  if (proposal.kind === "ledger" || proposal.kind === "utility" || proposal.status === "applied" && (proposal.kind === "quotes" || proposal.kind === "plan")) {
    const applied = proposal.status === "applied";
    return <section data-testid="impact-generic-card" data-kind={proposal.kind} data-status={proposal.status}
      className="flex flex-wrap items-center justify-between gap-3 text-[13px]" role="status">
      <div className="min-w-0 flex-1 basis-[175px]">
        <p className="text-[12px] text-[var(--fg-muted)]">{applied ? copy.statusApplied : proposal.status === "stale" ? copy.statusStale : copy.statusPreview}</p>
        <p className="mt-1 font-medium">{applied ? proposal.title : proposal.summary}</p>
        {!applied && proposal.title !== proposal.summary && <p className="text-[12px] text-[var(--fg-muted)]">{proposal.title}</p>}
      </div>
      {applied ? (
        <button type="button" className="fc-btn-secondary forma-press" data-testid="impact-undo-btn" onClick={onUndo}>
          <RotateCcw size={14}/>{copy.undoUpdate}
        </button>
      ) : <div className="ms-auto flex items-center gap-2">
        <button type="button" className="fc-btn-revert forma-press" data-testid="impact-revert-btn" onClick={onRevert}>{fr ? "Annuler" : "Cancel"}</button>
        {proposal.status === "stale" ?
          <button type="button" className="fc-btn-primary forma-press" data-testid="impact-recalculate-btn" onClick={onRecalculate}>{copy.recalculate}</button> :
          <button type="button" className="fc-btn-primary forma-press" data-testid="impact-apply-btn" onClick={onApply} disabled={applying}>{copy.apply}</button>}
      </div>}
    </section>;
  }
  return (
    <section
      data-testid="impact-generic-card"
      data-kind={proposal.kind}
      data-status={proposal.status}
      aria-label={proposal.title}
      className="fc-impact-shell"
    >
      {proposal.kind === "quotes" && proposal.status === "ready" && (
        <button type="button" onClick={onRevert} aria-label={fr ? "Ignorer le message" : "Dismiss message"}
          className="forma-press ml-auto flex h-7 w-7 items-center justify-center rounded-full text-[var(--fg-muted)] hover:bg-[var(--surface-alt)]"><X size={14}/></button>
      )}
      {proposal.kind === "quotes" && proposal.status === "preview" && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1 text-[13px] tabular-nums">
          <span className="font-semibold" data-testid="impact-quote-winner">
            {before ? `${before.name} → ` : ""}{after ? `${after.name} · ${money(after.totalCents)}` : proposal.summary}
          </span>
          {delta != null && delta !== 0 && <span>{delta > 0 ? "+" : ""}{money(delta)}</span>}
          {gap != null && <span className="text-[var(--fg-muted)]" data-testid="impact-quote-gap">{copy.gapLabel} · {money(gap)}</span>}
        </div>
      )}
      {proposal.kind !== "quotes" && <div className="fc-quotes-head">
        <p className="text-[13px] font-medium">{proposal.title}</p>
      </div>}
      <ImpactMessageCard
        proposal={proposal}
        revertLabel={proposal.kind === "quotes" ? copy.backToQuotes : copy.backToPlan}
        applying={applying}
        onPreview={onPreview}
        onApply={onApply}
        onRevert={onRevert}
        onUndo={onUndo}
        onSavePlanB={onSavePlanB}
        onRecalculate={onRecalculate}
      />
    </section>
  );
}

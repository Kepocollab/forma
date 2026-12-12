import { ArrowRight } from "lucide-react";
import type { AmbiguityChoice, ImpactProposal } from "@/context/types";
import { formatCents, formatSignedCents, getImpactCopy } from "./contextLabels";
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
  onInspectProvenance,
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
  const beforeWinner =
    proposal.quotesBefore?.offers.find((o) => o.name === proposal.quotesBefore?.winner) ??
    proposal.quotesBefore?.offers[0];
  const afterWinner =
    proposal.quotesAfter?.offers.find((o) => o.name === proposal.quotesAfter?.winner) ??
    proposal.quotesAfter?.offers[0];
  const gapCents = proposal.quotesAfter?.gapCents ?? null;

  return (
    <section
      data-testid="impact-generic-card"
      data-kind={proposal.kind}
      data-status={proposal.status}
      aria-label={proposal.title}
      className="fc-impact-shell"
    >
      {proposal.kind === "quotes" && beforeWinner && afterWinner ? (
        <div className="fc-quotes-head">
          <span className="block text-[12.5px] font-medium text-[var(--fg-muted)]">
            {proposal.status === "preview" ? copy.eyebrowPreview : copy.winnerLabel}
          </span>
          <div className="mt-1 flex flex-wrap items-baseline gap-2 tabular-nums">
            <span className="text-[16px] font-medium text-[var(--fg-muted)] line-through decoration-[var(--line-strong)]">
              {beforeWinner.name} {formatCents(beforeWinner.totalCents, proposal.lang)}
            </span>
            <ArrowRight size={15} strokeWidth={2} className="shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
            {onInspectProvenance ? (
              <button
                type="button"
                data-testid="impact-quote-winner"
                onClick={(e) => onInspectProvenance("quotes.winner", e.currentTarget)}
                className="fc-quote-winner-btn tabular-nums"
              >
                {afterWinner.name} {formatCents(afterWinner.totalCents, proposal.lang)}
              </button>
            ) : (
              <strong data-testid="impact-quote-winner" className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--fg)]">
                {afterWinner.name} {formatCents(afterWinner.totalCents, proposal.lang)}
              </strong>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[12.5px] tabular-nums text-[var(--fg-muted)]">
            {proposal.quoteTargetVendor && proposal.quoteDeltaCents !== undefined ? (
              <span>
                {proposal.quoteTargetVendor} {formatSignedCents(proposal.quoteDeltaCents, proposal.lang)}
              </span>
            ) : null}
            {gapCents !== null ? (
              <span data-testid="impact-quote-gap">
                {copy.gapLabel} : {formatCents(gapCents, proposal.lang)}
              </span>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="fc-quotes-head">
          <span className="block text-[12.5px] font-medium text-[var(--fg-muted)]">{proposal.title}</span>
          <p className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-[var(--fg)]">{proposal.summary}</p>
        </div>
      )}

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

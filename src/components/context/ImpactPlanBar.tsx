import { Check, ChevronDown, ChevronUp, FileText } from "lucide-react";
import { useState } from "react";
import { addDays, dayDiff, formatDelta } from "@/plan/planDates";
import type { ImpactProposal } from "@/context/types";
import { formatShortDate, getImpactCopy } from "./contextLabels";
import { ImpactMessageCard } from "./ImpactMessageCard";
import { ImpactPlanTimeline } from "./ImpactPlanTimeline";

export interface ImpactPlanBarProps {
  proposal: ImpactProposal;
  briefQuote?: string;
  targetDate?: string;
  applying?: boolean;
  onPreview: () => void;
  onApply: () => Promise<void> | void;
  onRevert: () => void;
  onUndo: () => void;
  onSavePlanB?: () => void;
  onRecalculate?: () => void;
  onToggleParallel?: (enabled: boolean) => void;
  onInspectProvenance?: (refId: string, anchorEl: HTMLElement) => void;
  onInspectBrief?: (triggerEl?: HTMLElement | null) => void;
}

export function ImpactPlanBar({
  proposal,
  briefQuote,
  targetDate,
  applying = false,
  onPreview,
  onApply,
  onRevert,
  onUndo,
  onSavePlanB,
  onRecalculate,
  onToggleParallel,
  onInspectProvenance,
  onInspectBrief,
}: ImpactPlanBarProps) {
  const copy = getImpactCopy(proposal.lang);
  const [briefOpen, setBriefOpen] = useState(false);

  const activePlan =
    proposal.status === "ready"
      ? (proposal.planBefore ?? proposal.planAfter)
      : (proposal.planAfter ?? proposal.planBefore);

  const referenceRelease =
    targetDate ??
    proposal.planBefore?.targetDate ??
    proposal.planBefore?.release ??
    activePlan?.release ??
    "";

  const activeRelease = activePlan?.release ?? referenceRelease;
  const stationaryMaxIso =
    proposal.planBefore?.release && (proposal.addedDays ?? 0) > 0
      ? addDays(proposal.planBefore.release, proposal.addedDays ?? 0)
      : undefined;
  const deltaDays = activeRelease && referenceRelease ? dayDiff(referenceRelease, activeRelease) : 0;
  const deltaText =
    deltaDays !== 0
      ? formatDelta(deltaDays, proposal.lang)
      : proposal.status === "preview" || proposal.status === "applied"
        ? copy.onTime
        : "";

  const eyebrow =
    proposal.status === "ready"
      ? copy.eyebrowReady
      : proposal.status === "preview"
        ? copy.eyebrowPreview
        : proposal.status === "applied"
          ? copy.eyebrowApplied
          : copy.eyebrowStale;

  const parallel = proposal.parallelOption;
  const showParallel = Boolean(parallel);
  const parallelLocked = proposal.status === "applied" || proposal.status === "ready";

  return (
    <section
      data-testid="impact-plan-bar"
      data-status={proposal.status}
      aria-label={proposal.title}
      className="fc-impact-shell"
    >
      <div className="fc-impact-hero">
        <div className="min-w-0">
          <span className="block text-[12.5px] font-medium text-[var(--fg-muted)]">{eyebrow}</span>
          <div className="mt-1 flex flex-nowrap items-baseline gap-2.5 whitespace-nowrap">
            {onInspectProvenance ? (
              <button
                type="button"
                data-testid="impact-hero-date"
                onClick={(e) => onInspectProvenance("plan.release", e.currentTarget)}
                className="fc-hero-date-btn tabular-nums"
              >
                {formatShortDate(activeRelease, proposal.lang)}
              </button>
            ) : (
              <strong data-testid="impact-hero-date" className="fc-hero-date tabular-nums">
                {formatShortDate(activeRelease, proposal.lang)}
              </strong>
            )}
            {deltaText ? (
              <span data-testid="impact-hero-delta" className="text-[13px] font-medium tabular-nums text-[var(--fg-muted)]">
                {deltaText}
              </span>
            ) : null}
          </div>
        </div>

        {briefQuote ? (
          <button
            type="button"
            data-testid="impact-brief-toggle"
            aria-expanded={briefOpen}
            onClick={() => setBriefOpen((prev) => !prev)}
            className="fc-brief-btn forma-press"
          >
            <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
            <span>{copy.briefInitial}</span>
            {briefOpen ? (
              <ChevronUp size={13} strokeWidth={2} aria-hidden="true" />
            ) : (
              <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>

      {briefQuote && briefOpen ? (
        <blockquote
          data-testid="impact-brief-quote"
          onClick={(e) => onInspectBrief?.(e.currentTarget)}
          className="fc-brief-quote"
        >
          « {briefQuote} »
        </blockquote>
      ) : null}

      {activePlan ? (
        <ImpactPlanTimeline
          activePlan={activePlan}
          referencePlan={proposal.planBefore}
          previewPlan={proposal.planAfter}
          stationaryMaxIso={stationaryMaxIso}
          referenceRelease={referenceRelease}
          highlightTaskId={proposal.targetTaskId}
          lang={proposal.lang}
        />
      ) : null}

      {showParallel && parallel ? (
        <div className="fc-overlap-row">
          <label className="fc-overlap-label" data-locked={parallelLocked}>
            <input
              type="checkbox"
              data-testid="impact-overlap-checkbox"
              checked={parallel.enabled}
              disabled={parallelLocked || !onToggleParallel}
              onChange={(e) => onToggleParallel?.(e.target.checked)}
              className="fc-checkbox-input"
            />
            <span
              className="fc-checkbox-box"
              data-checked={parallel.enabled}
              data-locked={proposal.status === "applied"}
              aria-hidden="true"
            >
              {parallel.enabled ? <Check size={11} strokeWidth={2.5} /> : null}
            </span>
            <span className="text-[13px] text-[var(--fg)]">{parallel.label}</span>
          </label>
        </div>
      ) : null}

      <ImpactMessageCard
        proposal={proposal}
        revertLabel={copy.backToPlan}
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

import { useId, useMemo, useState } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import "./matrixExplainer.css";
import { useWeightedMatrix, weightedScore } from "./weightedContext";
import { WhyLeader } from "./WhyLeader";
import { whyBreakdown } from "./matrixTipping";
import { isNearDuplicate, matrixLabels } from "./matrixLabels";
import { MatrixPresets } from "./MatrixPresets";

/**
 * Secondary explanation column: the quiet leader note stays scannable, while
 * the full "why #1 leads" ledger and the weight presets sit behind one calm
 * disclosure so the first glance stays a decision, not a dashboard.
 */
export function WeightedSpotlight() {
  const ctx = useWeightedMatrix();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsExpanded = usePanelPresence(detailsOpen, 280);
  const panelId = useId();

  const lang = ctx?.lang ?? "en", labels = matrixLabels[lang];
  const criteria = ctx?.criteria ?? [];
  const activeWeights = ctx?.previewWeights ?? ctx?.normalizedWeights ?? [];
  const leader = ctx?.ranked[0] ?? null;
  const runnerUp = ctx?.ranked[1] ?? null;
  const reasons = useMemo(
    () => whyBreakdown(leader, runnerUp, criteria, activeWeights),
    [leader, runnerUp, criteria, activeWeights],
  );

  if (!ctx || !leader || ctx.criterionCount <= 1 || criteria.length <= 1) return null;

  const leaderScore = weightedScore(leader.scores, activeWeights);
  const runnerUpScore = runnerUp ? weightedScore(runnerUp.scores, activeWeights) : null;
  const tieText = runnerUp && runnerUpScore === leaderScore
    ? labels.tiedBetween(leader.name, runnerUp.name, leaderScore)
    : null;

  const highlightText = leader.highlight.trim();
  const tradeoffText = leader.tradeoff.trim();
  const duplicateProse = highlightText.length > 0 && tradeoffText.length > 0 && isNearDuplicate(highlightText, tradeoffText);
  const showHighlight = highlightText.length > 0 && !duplicateProse;
  const showTradeoff = tradeoffText.length > 0;
  const detailsLabel = lang === "fr" ? "Détail du score & préréglages" : "Score breakdown & presets";

  return (
    <aside
      className="matrix-explainer"
      data-open={detailsOpen ? "true" : "false"}
      data-expanded={detailsExpanded ? "true" : "false"}
    >
      <button
        type="button"
        className="matrix-details-toggle forma-press forma-focus-glow"
        data-testid="matrix-details-toggle"
        aria-expanded={detailsOpen}
        aria-controls={panelId}
        onClick={() => setDetailsOpen((open) => !open)}
      >
        <span>{detailsLabel}</span>
        <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" className="matrix-details-chevron">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {showHighlight || showTradeoff ? (
        <div className="matrix-note">
          {showHighlight ? (
            <span className="matrix-note-line" title={highlightText}>{highlightText}</span>
          ) : null}
          {showTradeoff ? (
            <span className="matrix-note-line" data-tone="muted" title={tradeoffText}>{tradeoffText}</span>
          ) : null}
        </div>
      ) : null}
      <div id={panelId} className="matrix-details-body" data-open={detailsOpen ? "true" : "false"} aria-hidden={!detailsOpen} inert={!detailsOpen}>
        <div className="matrix-details-inner">
          <div className="matrix-details-content">
            {reasons ? (
              <WhyLeader
                breakdown={reasons}
                leaderName={leader.name}
                runnerUpName={runnerUp?.name ?? ""}
                tieText={tieText}
                open
                onToggle={() => undefined}
                lang={lang}
              />
            ) : null}
            <MatrixPresets />
          </div>
        </div>
      </div>
    </aside>
  );
}

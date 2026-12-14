import { useMemo, useState } from "react";
import "./matrixExplainer.css";
import { useWeightedMatrix, weightedScore } from "./weightedContext";
import { defaultWhyOpen, WhyLeader } from "./WhyLeader";
import { whyBreakdown } from "./matrixTipping";
import { isNearDuplicate, matrixLabels } from "./matrixLabels";
import { MatrixPresets } from "./MatrixPresets";

/**
 * The explanation column: why #1 leads (#1 vs #2, net), the leader's own
 * pros/cons, then the weight presets. The ranking list lives in the other
 * column, so nothing here repeats it.
 */
export function WeightedSpotlight() {
  const ctx = useWeightedMatrix();
  const [whyOpen, setWhyOpen] = useState(() =>
    defaultWhyOpen(typeof window === "undefined" ? null : window.innerHeight));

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

  return (
    <aside className="matrix-explainer">
      {reasons ? (
        <WhyLeader
          breakdown={reasons}
          leaderName={leader.name}
          runnerUpName={runnerUp?.name ?? ""}
          tieText={tieText}
          open={whyOpen}
          onToggle={() => setWhyOpen((open) => !open)}
          lang={lang}
        />
      ) : null}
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
      <MatrixPresets />
    </aside>
  );
}

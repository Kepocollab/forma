import { useCallback, useEffect, useRef, useState } from "react";
import { hasScores, useWeightedMatrix, weightedScore } from "./weightedContext";
import { solveWinningWeights } from "./weightedSensitivity";
import { matrixLabels } from "./matrixLabels";

/**
 * Compact weight presets: one 32px segmented control that scrolls horizontally
 * under a soft right-edge fade instead of wrapping into an orphan row, then the
 * single weight action that is actually available ("Make X #1" or "Restore").
 */
export function MatrixPresets() {
  const ctx = useWeightedMatrix();
  const [restoreWeights, setRestoreWeights] = useState<number[] | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const criteria = ctx?.criteria ?? [];
  // Re-measure when the chip copy changes, not only when the stage resizes.
  const criteriaSignature = criteria.map((criterion) => criterion.label).join("|");
  useEffect(() => {
    const node = scrollerRef.current;
    if (!node) return;
    const measure = () => setOverflowing(node.scrollWidth - node.clientWidth > 2);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [criteriaSignature]);

  const clearPreviewRef = useRef(ctx?.setPreviewRawWeights);
  clearPreviewRef.current = ctx?.setPreviewRawWeights;
  useEffect(() => () => { clearPreviewRef.current?.(null); }, []);

  const applyAndClear = useCallback((weights: number[], keepRestore = false) => {
    if (!ctx) return;
    ctx.setPreviewRawWeights(null);
    if (!keepRestore) setRestoreWeights(null);
    ctx.applyPreset(weights);
  }, [ctx]);

  if (!ctx) return null;
  const lang = ctx.lang, labels = matrixLabels[lang];
  const canWeigh = ctx.criterionCount > 1 && criteria.length > 1;
  if (!canWeigh) return null;

  const rawWeights = criteria.map((criterion) => (Number.isFinite(criterion.weight) ? criterion.weight : 0));
  const firstWeight = rawWeights[0] ?? 0;
  const balancedActive = rawWeights.length > 0 && rawWeights.every((weight) => Math.abs(weight - firstWeight) < 0.01);
  const topIndex = rawWeights.indexOf(Math.max(...rawWeights));
  const restWeights = rawWeights.filter((_, index) => index !== topIndex);
  const criterionActiveIndex =
    rawWeights.length > 1 && topIndex >= 0 && (rawWeights[topIndex] ?? 0) > (restWeights[0] ?? 0) &&
    restWeights.every((weight) => Math.abs(weight - (restWeights[0] ?? 0)) < 0.01)
      ? topIndex
      : -1;

  const leader = ctx.ranked[0] ?? null;
  const current = ctx.candidates.find((candidate) => candidate.id === ctx.selected) ?? leader;
  const isLeader = Boolean(current && leader && current.id === leader.id);
  const complete = Boolean(current && hasScores(current.scores, criteria.length));
  const winAnalysis = current && complete ? solveWinningWeights(current.id, criteria, ctx.candidates) : null;
  const canMakeWinner = !isLeader && winAnalysis?.status === "reachable";
  const dominated = !isLeader && winAnalysis?.status === "dominated";
  const leaderScore = leader ? weightedScore(leader.scores, ctx.normalizedWeights) : null;
  const currentScore = current ? weightedScore(current.scores, ctx.normalizedWeights) : null;
  const gapTitle = !isLeader && leader && currentScore !== null && leaderScore !== null
    ? labels.against(currentScore - leaderScore, leader.name)
    : null;

  const focusCriterion = (index: number) => {
    const next = criteria.map((_, other) => (other === index ? 100 : 20));
    if (next.some((value, i) => value !== rawWeights[i])) setRestoreWeights(rawWeights);
    applyAndClear(next, true);
  };
  const handleMakeWinner = () => {
    if (!winAnalysis || winAnalysis.status !== "reachable") return;
    setRestoreWeights(rawWeights);
    applyAndClear(winAnalysis.rawWeights, true);
  };
  const handleRestore = () => {
    if (!restoreWeights) return;
    const previous = restoreWeights;
    setRestoreWeights(null);
    applyAndClear(previous, false);
  };

  const buttonClass = "matrix-preset forma-press forma-focus-glow";

  return (
    <div className="matrix-presets-block" onPointerLeave={() => ctx.setPreviewRawWeights(null)}>
      <span className="matrix-presets-label">{labels.weights}</span>
      <div className="matrix-presets-wrap" data-fade={overflowing ? "true" : "false"}>
        <div ref={scrollerRef} className="matrix-presets" role="group" aria-label={labels.weights}>
          <button
            type="button"
            aria-pressed={balancedActive}
            data-active={balancedActive ? "true" : "false"}
            onPointerEnter={() => ctx.setPreviewRawWeights(criteria.map(() => 50))}
            onFocus={() => ctx.setPreviewRawWeights(criteria.map(() => 50))}
            onBlur={() => ctx.setPreviewRawWeights(null)}
            onClick={() => applyAndClear(criteria.map(() => 100))}
            className={buttonClass}
          >
            {labels.balance}
          </button>
          {criteria.map((criterion, index) => {
            const active = criterionActiveIndex === index;
            return (
              <button
                key={criterion.id}
                type="button"
                aria-pressed={active}
                data-active={active ? "true" : "false"}
                onPointerEnter={() => {
                  ctx.setHoveredCriterionIndex(index);
                  ctx.setPreviewRawWeights(criteria.map((_, other) => (other === index ? 100 : 20)));
                }}
                onPointerLeave={() => ctx.setHoveredCriterionIndex(null)}
                onFocus={() => {
                  ctx.setHoveredCriterionIndex(index);
                  ctx.setPreviewRawWeights(criteria.map((_, other) => (other === index ? 100 : 20)));
                }}
                onBlur={() => {
                  ctx.setHoveredCriterionIndex(null);
                  ctx.setPreviewRawWeights(null);
                }}
                onClick={() => focusCriterion(index)}
                className={buttonClass}
              >
                {criterion.label}
              </button>
            );
          })}
        </div>
      </div>
      {canMakeWinner ? (
        <div className="matrix-preset-actions">
          <button
            type="button"
            data-testid="forma-make-winner"
            title={[gapTitle, labels.minimumShift(winAnalysis.keyCriterionLabel)].filter(Boolean).join(" — ")}
            onPointerEnter={() => ctx.setPreviewRawWeights(winAnalysis.rawWeights)}
            onFocus={() => ctx.setPreviewRawWeights(winAnalysis.rawWeights)}
            onBlur={() => ctx.setPreviewRawWeights(null)}
            onClick={handleMakeWinner}
            className="matrix-preset-action forma-press forma-focus-glow"
          >
            {labels.makeWinnerFor(current?.name ?? "")}
          </button>
        </div>
      ) : restoreWeights ? (
        <div className="matrix-preset-actions">
          <button
            type="button"
            data-testid="forma-restore-weights"
            onPointerEnter={() => ctx.setPreviewRawWeights(restoreWeights)}
            onFocus={() => ctx.setPreviewRawWeights(restoreWeights)}
            onBlur={() => ctx.setPreviewRawWeights(null)}
            onClick={handleRestore}
            className="matrix-preset-action forma-press forma-focus-glow"
          >
            {labels.restore}
          </button>
        </div>
      ) : dominated ? (
        <p className="matrix-preset-note">{labels.dominated}</p>
      ) : null}
    </div>
  );
}

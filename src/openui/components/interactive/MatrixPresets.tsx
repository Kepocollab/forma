import { useCallback, useEffect, useRef, useState } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useTravelLens } from "@/hooks/useTravelLens";
import { hasScores, useWeightedMatrix, weightedScore } from "./weightedContext";
import { solveWinningWeights } from "./weightedSensitivity";
import { matrixLabels } from "./matrixLabels";

type ContextualAction =
  | { kind: "makeWinner"; label: string; title: string; weights: number[] }
  | { kind: "restore"; label: string; weights: number[] }
  | { kind: "dominated"; label: string };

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
  const activePresetKey = balancedActive
    ? "__balance__"
    : criterionActiveIndex >= 0
      ? (criteria[criterionActiveIndex]?.id ?? "")
      : "";
  // Re-measure when the chip copy changes, not only when the stage resizes.
  const criteriaSignature = criteria.map((criterion) => criterion.label).join("|");
  const lens = useTravelLens(activePresetKey, criteriaSignature);
  const roving = useRovingHighlight(".matrix-preset");
  const setPresetsRef = useCallback((el: HTMLDivElement | null) => {
    scrollerRef.current = el;
    lens.containerRef.current = el;
    roving.containerRef.current = el;
  }, [lens.containerRef, roving.containerRef]);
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

  const lang = ctx?.lang ?? "en", labels = matrixLabels[lang];
  const canWeigh = Boolean(ctx && ctx.criterionCount > 1 && criteria.length > 1);
  const leader = ctx?.ranked[0] ?? null;
  const current = ctx?.candidates.find((candidate) => candidate.id === ctx.selected) ?? leader;
  const isLeader = Boolean(current && leader && current.id === leader.id);
  const complete = Boolean(current && hasScores(current.scores, criteria.length));
  const winAnalysis = ctx && canWeigh && current && complete ? solveWinningWeights(current.id, criteria, ctx.candidates) : null;
  const canMakeWinner = !isLeader && winAnalysis?.status === "reachable";
  const dominated = !isLeader && winAnalysis?.status === "dominated";
  const leaderScore = ctx && leader ? weightedScore(leader.scores, ctx.normalizedWeights) : null;
  const currentScore = ctx && current ? weightedScore(current.scores, ctx.normalizedWeights) : null;
  const gapTitle = !isLeader && leader && currentScore !== null && leaderScore !== null
    ? labels.against(currentScore - leaderScore, leader.name)
    : null;
  const liveAction: ContextualAction | null = canMakeWinner && winAnalysis
    ? {
        kind: "makeWinner",
        label: labels.makeWinnerFor(current?.name ?? ""),
        title: [gapTitle, labels.minimumShift(winAnalysis.keyCriterionLabel)].filter(Boolean).join(" — "),
        weights: winAnalysis.rawWeights,
      }
    : restoreWeights
      ? { kind: "restore", label: labels.restore, weights: restoreWeights }
      : dominated
        ? { kind: "dominated", label: labels.dominated }
        : null;
  const actionOpen = Boolean(liveAction);
  const actionPresent = usePanelPresence(actionOpen, 280);
  const lastActionRef = useRef<ContextualAction | null>(null);
  if (liveAction) lastActionRef.current = liveAction;
  const shownAction = liveAction ?? lastActionRef.current;

  if (!ctx || !canWeigh) return null;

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
  const hasLens = Boolean(activePresetKey && lens.lensStyle);

  return (
    <div className="matrix-presets-block" onPointerLeave={() => ctx.setPreviewRawWeights(null)}>
      <span className="matrix-presets-label">{labels.weights}</span>
      <div className="matrix-presets-wrap" data-fade={overflowing ? "true" : "false"}>
        <div
          ref={setPresetsRef}
          className="matrix-presets forma-lens-group forma-roving-host"
          data-has-lens={hasLens ? "true" : "false"}
          role="group"
          aria-label={labels.weights}
          onPointerMove={roving.onPointerMove}
          onPointerLeave={roving.onPointerLeave}
          onFocusCapture={roving.onFocusCapture}
          onBlurCapture={roving.onBlurCapture}
        >
          <RovingPill style={roving.pillStyle} className="matrix-preset-roving" />
          {lens.lensStyle ? (
            <span
              aria-hidden="true"
              data-testid="forma-travel-lens"
              className="forma-travel-lens matrix-preset-lens"
              style={activePresetKey ? lens.lensStyle : { ...lens.lensStyle, opacity: 0 }}
            />
          ) : null}
          <button
            ref={lens.setItemRef("__balance__")}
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
                ref={lens.setItemRef(criterion.id)}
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
      <div
        className="forma-liquid-expand"
        data-open={actionOpen ? "true" : "false"}
        aria-hidden={!actionOpen || undefined}
        inert={!actionOpen || undefined}
      >
        <div className="forma-liquid-inner">
          {actionPresent && shownAction ? (
            shownAction.kind === "makeWinner" ? (
              <div className="matrix-preset-actions">
                <button
                  type="button"
                  data-testid="forma-make-winner"
                  title={shownAction.title}
                  onPointerEnter={() => ctx.setPreviewRawWeights(shownAction.weights)}
                  onFocus={() => ctx.setPreviewRawWeights(shownAction.weights)}
                  onBlur={() => ctx.setPreviewRawWeights(null)}
                  onClick={handleMakeWinner}
                  className="matrix-preset-action forma-press forma-focus-glow"
                >
                  {shownAction.label}
                </button>
              </div>
            ) : shownAction.kind === "restore" ? (
              <div className="matrix-preset-actions">
                <button
                  type="button"
                  data-testid="forma-restore-weights"
                  onPointerEnter={() => ctx.setPreviewRawWeights(shownAction.weights)}
                  onFocus={() => ctx.setPreviewRawWeights(shownAction.weights)}
                  onBlur={() => ctx.setPreviewRawWeights(null)}
                  onClick={handleRestore}
                  className="matrix-preset-action forma-press forma-focus-glow"
                >
                  {shownAction.label}
                </button>
              </div>
            ) : (
              <p className="matrix-preset-note">{shownAction.label}</p>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}

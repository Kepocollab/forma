import { useEffect, useMemo, useRef, useState } from "react";
import { hasScores, useWeightedMatrix, weightedScore } from "./weightedContext";
import { solveWinningWeights } from "./weightedSensitivity";
import { radarReady, SpotlightRadar } from "./SpotlightRadar";
import { AnimatedValue } from "../blocks/AnimatedValue";
import { matrixLabels } from "./matrixLabels";

const isGenericMeta = (m: string): boolean => /^option\s+\d+$/i.test(m.trim());

function normalizeSentence(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim();
}

function sentenceTokens(value: string): Set<string> {
  return new Set(normalizeSentence(value).split(/[^a-z0-9%]+/).filter((token) => token.length > 2));
}

function isNearDuplicate(a: string, b: string): boolean {
  const left = normalizeSentence(a);
  const right = normalizeSentence(b);
  if (!left || !right) return false;
  if (left === right || left.includes(right) || right.includes(left)) return true;
  const leftTokens = sentenceTokens(a);
  const rightTokens = sentenceTokens(b);
  if (leftTokens.size === 0 || rightTokens.size === 0) return false;
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  if (shared === 0) return false;
  const overlap = shared / Math.min(leftTokens.size, rightTokens.size);
  return shared / (leftTokens.size + rightTokens.size - shared) >= 0.6 || overlap >= 0.85;
}

/**
 * Right-hand finalist scorecard: live score, linked interactive radar, inverse
 * goal-seeking ("Make #1" via Dykstra minimum-perturbation projection), and
 * speculative hover preview on weight presets.
 */
export function WeightedSpotlight() {
  const ctx = useWeightedMatrix();
  const [restoreWeights, setRestoreWeights] = useState<number[] | null>(null);
  const criteriaKey = ctx?.criteria.map((c) => `${c.id}:${c.weight}`).join("|") ?? "";
  const clearPreviewRef = useRef(ctx?.setPreviewRawWeights);
  clearPreviewRef.current = ctx?.setPreviewRawWeights;

  useEffect(() => () => { clearPreviewRef.current?.(null); }, []);

  const lang = ctx?.lang ?? "en", labels = matrixLabels[lang];
  const criteria = ctx?.criteria ?? [];
  const canWeigh = (ctx?.criterionCount ?? 0) > 1 && criteria.length > 1;
  const candidates = ctx?.candidates ?? [];
  const normalizedWeights = ctx?.normalizedWeights ?? [];
  const leader = ctx?.ranked[0] ?? null;
  const current = candidates.find((candidate) => candidate.id === ctx?.selected) ?? leader ?? candidates[0];
  const isLeader = leader?.id === current?.id;
  const rival = isLeader
    ? (ctx?.ranked.find((candidate) => candidate.id !== current?.id) ?? null)
    : leader;

  const complete = Boolean(current && hasScores(current.scores, criteria.length));
  const winAnalysis = useMemo(
    () => (canWeigh && current && complete ? solveWinningWeights(current.id, criteria, candidates) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canWeigh, current?.id, complete, criteriaKey, candidates],
  );

  if (!ctx) return null;
  // The add action is already beside the empty list; a second empty panel adds nothing.
  if (!current) return null;

  if (!complete) return <aside className="min-w-0 border-t border-[var(--control-edge)] py-4">
    <h4 className="font-semibold">{current.name}</h4>
    <p>{labels.unscored}</p>
  </aside>;

  const activeWeights = ctx.previewWeights ?? normalizedWeights;
  const score = weightedScore(current.scores, activeWeights);
  const rivalScore = rival ? weightedScore(rival.scores, activeWeights) : null;
  const delta = rivalScore === null ? null : score - rivalScore;
  const metaText = isGenericMeta(current.meta) ? "" : current.meta.trim();
  const highlightText = current.highlight.trim();
  const tradeoffText = current.tradeoff.trim();
  const duplicateProse = highlightText.length > 0 && tradeoffText.length > 0 && isNearDuplicate(highlightText, tradeoffText);
  const showHighlight = highlightText.length > 0 && !duplicateProse;
  const showTradeoff = tradeoffText.length > 0;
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
  const pillClass = (active: boolean): string =>
    `forma-press forma-focus-glow min-h-11 min-w-11 max-w-full cursor-pointer rounded-lg border px-3 py-2 [overflow-wrap:anywhere] text-sm font-medium leading-snug tabular-nums transition-colors duration-[160ms] ${active ? "border-[color:color-mix(in_srgb,var(--signal)_45%,transparent)] bg-[var(--signal-soft)] text-[var(--signal-ink)]" : "border-transparent bg-[var(--surface-alt)] text-[var(--fg-muted)] hover:text-[var(--fg)]"}`;

  const applyAndClear = (weights: number[], keepRestore = false) => {
    ctx.setPreviewRawWeights(null);
    if (!keepRestore) setRestoreWeights(null);
    ctx.applyPreset(weights);
  };
  const handleMakeWinner = () => {
    if (!winAnalysis || winAnalysis.status !== "reachable") return;
    setRestoreWeights(rawWeights);
    applyAndClear(winAnalysis.rawWeights, true);
  };
  const handleRestore = () => {
    if (!restoreWeights) return;
    const prev = restoreWeights;
    setRestoreWeights(null);
    applyAndClear(prev, false);
  };
  const hasRadar = canWeigh && radarReady(criteria.length, current.scores);
  const focusCriterion = (index: number) => {
    const next = criteria.map((_, other) => (other === index ? 100 : 20));
    if (next.some((value, i) => value !== rawWeights[i])) setRestoreWeights(rawWeights);
    applyAndClear(next, true);
  };

  const canMakeWinner = !isLeader && winAnalysis?.status === "reachable";
  const isDominated = !isLeader && winAnalysis?.status === "dominated";

  return (
    <aside className={`flex min-w-0 flex-col gap-2.5 ${canWeigh
      ? "h-full rounded-xl border border-[color:var(--line)] bg-[var(--surface)] px-3.5 py-3.5 shadow-[var(--shadow-card)]"
      : "border-t border-[color:var(--line)] px-0.5 py-3"}`}>
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h4 key={current.id} className="forma-blur-swap min-w-0 [overflow-wrap:anywhere] font-[family-name:var(--font-display)] text-base font-semibold leading-snug tracking-[-0.01em] text-[var(--fg)]">
              {current.name}
            </h4>
            {canWeigh && !isLeader ? (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
                {labels.selected}
              </span>
            ) : null}
          </div>
          {metaText ? (
            <span className="min-w-0 [overflow-wrap:anywhere] text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{metaText}</span>
          ) : null}
        </div>
        {canWeigh && (!isLeader || ctx.previewWeights) ? (
          <div className="shrink-0 whitespace-nowrap text-right">
            <div className="flex items-baseline justify-end gap-0.5">
              <span className={`min-w-[2.4ch] text-right text-2xl font-semibold leading-tight tracking-[-0.025em] tabular-nums ${ctx.previewWeights ? "text-[var(--signal-ink)]" : "text-[var(--fg)]"}`}>
                <AnimatedValue text={String(score)} />
              </span>
              <span className="text-sm leading-snug tabular-nums text-[var(--fg-muted)]">/100</span>
            </div>
          </div>
        ) : null}
      </div>

      {hasRadar && <SpotlightRadar
        lang={lang}
        labels={criteria.map((criterion) => criterion.label)}
        currentScores={current.scores}
        runnerUpScores={rival ? rival.scores : null}
        primaryLabel={current.name}
        secondaryLabel={rival?.name}
        prioritizedAxis={criterionActiveIndex}
        highlightedAxis={ctx.hoveredCriterionIndex}
        onHoverAxis={index => {
          ctx.setHoveredCriterionIndex(index);
          ctx.setPreviewRawWeights(index === null ? null : criteria.map((_, other) => other === index ? 100 : 20));
        }}
        onClickAxis={focusCriterion}
      />}

      {(delta !== null && rival || canWeigh) && (
        <p className="text-sm leading-snug tabular-nums text-[var(--fg-muted)]">
          {delta !== null && rival ? (
            <span className={delta > 0 ? "text-[var(--positive)]" : delta < 0 ? "text-[var(--warning)]" : undefined}>
              {labels.against(delta, rival.name)}{isDominated ? " · " + labels.dominated : null}
            </span>
          ) : labels.noOptions}
        </p>
      )}

      {showHighlight || showTradeoff ? (
        <div key={current.id} className="forma-blur-swap flex flex-col gap-1.5 rounded-[12px] bg-[var(--surface-alt)] px-3.5 py-2.5">
          {showHighlight ? (
            <span title={highlightText} className="line-clamp-2 text-[12px] leading-4 text-[var(--fg)]">{highlightText}</span>
          ) : null}
          {showTradeoff ? (
            <span title={tradeoffText} className="line-clamp-1 text-[12px] leading-4 text-[var(--fg-muted)]">{tradeoffText}</span>
          ) : null}
        </div>
      ) : null}

      {canWeigh && <div className="mt-auto flex min-w-0 flex-wrap items-center gap-2 pt-1" onPointerLeave={() => ctx.setPreviewRawWeights(null)}>
        <span className="mr-0.5 text-sm leading-snug text-[var(--fg-muted)]">{labels.weights}</span>
        <button
          type="button"
          aria-pressed={balancedActive}
          onPointerEnter={() => ctx.setPreviewRawWeights(criteria.map(() => 50))}
          onFocus={() => ctx.setPreviewRawWeights(criteria.map(() => 50))}
          onBlur={() => ctx.setPreviewRawWeights(null)}
          onClick={() => applyAndClear(criteria.map(() => 100))}
          className={pillClass(balancedActive)}
        >
          {labels.balance}
        </button>
        {!hasRadar && criteria.map((criterion, index) => (
          <button
            key={criterion.id}
            type="button"
            aria-pressed={criterionActiveIndex === index}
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
            className={pillClass(criterionActiveIndex === index)}
          >
            {criterion.label}
          </button>
        ))}
        {!restoreWeights && canMakeWinner && winAnalysis.status === "reachable" ? (
          <span className="inline-flex items-center sm:ml-auto">
            <button
              type="button"
              data-testid="forma-make-winner"
              title={labels.minimumShift(winAnalysis.keyCriterionLabel)}
              onPointerEnter={() => ctx.setPreviewRawWeights(winAnalysis.rawWeights)}
              onFocus={() => ctx.setPreviewRawWeights(winAnalysis.rawWeights)}
              onBlur={() => ctx.setPreviewRawWeights(null)}
              onClick={handleMakeWinner}
              className="forma-press forma-focus-glow min-h-11 min-w-11 max-w-full cursor-pointer rounded-lg border border-[color:var(--line)] bg-[var(--surface-alt)] px-3 py-2 [overflow-wrap:anywhere] text-sm font-medium leading-snug text-[var(--fg)] transition-colors duration-[160ms] hover:bg-[var(--surface-hover)]"
            >
              {labels.makeWinner}
            </button>
          </span>
        ) : restoreWeights ? (
          <span className="inline-flex items-center sm:ml-auto">
            <button
              type="button"
              data-testid="forma-restore-weights"
              onPointerEnter={() => ctx.setPreviewRawWeights(restoreWeights)}
              onFocus={() => ctx.setPreviewRawWeights(restoreWeights)}
              onBlur={() => ctx.setPreviewRawWeights(null)}
              onClick={handleRestore}
              className="forma-press forma-focus-glow min-h-11 min-w-11 max-w-full cursor-pointer rounded-lg border border-[color:var(--line)] bg-[var(--surface-alt)] px-3 py-2 [overflow-wrap:anywhere] text-sm font-medium leading-snug text-[var(--fg)] transition-colors duration-[160ms] hover:bg-[var(--surface-hover)]"
            >
              {labels.restore}
            </button>
          </span>
        ) : null}
      </div>}
    </aside>
  );
}

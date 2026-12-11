import { useWeightedMatrix, weightedScore } from "./weightedContext";
import { SpotlightRadar } from "./SpotlightRadar";
import { AnimatedValue } from "../blocks/AnimatedValue";

const isGenericMeta = (m: string): boolean => /^option\s+\d+$/i.test(m.trim());

function shortLabel(label: string): string {
  const first = label.trim().split(/\s+/)[0] ?? label;
  return first.length > 12 ? `${first.slice(0, 11)}…` : first;
}

function normalizeSentence(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim();
}

function sentenceTokens(value: string): Set<string> {
  return new Set(normalizeSentence(value).split(/[^a-z0-9%]+/).filter((token) => token.length > 2));
}

/** True when two sentences say essentially the same thing (exact, contained, or high token overlap). */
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
 * Right-hand finalist scorecard: the selected candidate (or the live leader)
 * with per-criterion comparative bars against the runner-up. Bars and delta
 * recompute on every weight-slider frame, so the decision is felt, not read.
 */
export function WeightedSpotlight() {
  const ctx = useWeightedMatrix();
  if (!ctx) return null;

  const { criteria, candidates, normalizedWeights } = ctx;
  const leader = ctx.ranked[0] ?? null;
  const current = candidates.find((candidate) => candidate.id === ctx.selected) ?? leader;
  const isLeader = leader?.id === current?.id;
  // Viewing #1 compares against the runner-up; viewing anyone else compares
  // against the true #1 (leader), never an arbitrary next-ranked row.
  const rival = isLeader
    ? (ctx.ranked.find((candidate) => candidate.id !== current?.id) ?? null)
    : leader;

  if (!current) {
    return (
      <aside className="flex min-h-[180px] flex-col justify-center gap-1.5 rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)] px-5 py-4">
        <span className="text-[13px] font-medium leading-5 text-[var(--fg)]">No options yet</span>
        <span className="text-[12px] leading-4 text-[var(--fg-muted)]">
          Add an option or stream a MatrixCandidate to start the scorecard.
        </span>
      </aside>
    );
  }

  const score = weightedScore(current.scores, normalizedWeights);
  const rivalScore = rival ? weightedScore(rival.scores, normalizedWeights) : null;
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
    `forma-press cursor-pointer rounded-full px-2.5 py-1 text-[12px] font-medium leading-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] ${active ? "bg-[var(--accent)] text-[var(--accent-fg)]" : "bg-[var(--surface-alt)] text-[var(--fg-muted)] hover:text-[var(--fg)]"}`;

  return (
    <aside className="flex min-w-0 flex-col gap-3 rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)] px-4 py-3.5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h4 key={current.id} className="forma-blur-swap min-w-0 truncate text-[14px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
              {current.name}
            </h4>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-medium leading-4 ${
                isLeader
                  ? "bg-[var(--signal-soft)] text-[var(--signal-ink)]"
                  : "bg-[var(--surface-hover)] text-[var(--fg-muted)]"
              }`}
            >
              {isLeader ? "Leader" : "Selected"}
            </span>
          </div>
          {metaText ? (
            <span className="truncate text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{metaText}</span>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <div className="flex items-baseline justify-end gap-0.5">
            <span className="text-[26px] font-semibold leading-7 tracking-[-0.025em] tabular-nums text-[var(--fg)]">
              <AnimatedValue text={String(score)} />
            </span>
            <span className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">/100</span>
          </div>
          <span className="text-[12px] leading-4 text-[var(--fg-muted)]">weighted</span>
        </div>
      </div>

      <SpotlightRadar
        labels={criteria.map((criterion) => criterion.label)}
        currentScores={current.scores}
        runnerUpScores={rival ? rival.scores : null}
        primaryLabel={isLeader ? "Leader" : "Selected"}
        secondaryLabel={isLeader ? "Runner-up" : "Leader"}
      />

      <div className="flex flex-col gap-2">
        {criteria.map((criterion, index) => {
          const value = Math.round(Math.min(100, Math.max(0, current.scores[index] ?? 0)));
          const rivalValue = rival ? Math.round(Math.min(100, Math.max(0, rival.scores[index] ?? 0))) : null;
          const share = Math.round((normalizedWeights[index] ?? 0) * 100);
          return (
            <div key={criterion.id} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2 text-[12px] leading-4">
                <span className="min-w-0 truncate text-[var(--fg-muted)]">{criterion.label}</span>
                <span className="shrink-0 tabular-nums text-[var(--fg)]">
                  {value}
                  <span className="text-[var(--fg-muted)]">{` · ${share}% wt`}</span>
                </span>
              </div>
              <div
                role="presentation"
                className="relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-hover)]"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 rounded-full bg-[var(--signal)] transition-transform duration-[220ms] ease-[cubic-bezier(0.45,0,0.15,1)] motion-reduce:transition-none"
                  style={{ width: "100%", transform: `scaleX(${value / 100})`, transformOrigin: "left" }}
                />
                {rivalValue !== null ? (
                  <span aria-hidden="true" title={`${rival?.name ?? "Rival"}: ${rivalValue}`} className="pointer-events-none absolute inset-0 transition-transform duration-[220ms] ease-[cubic-bezier(0.45,0,0.15,1)] motion-reduce:transition-none" style={{ transform: `translate3d(${rivalValue}%, 0, 0)` }}>
                    <span className="block h-full w-px bg-[var(--fg-muted)] opacity-70" />
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
        {delta === null || !rival ? (
          "Add another option to compare live."
        ) : delta > 0 ? (
          <span className="text-[var(--positive)]">
            {`+${delta} pts ahead of ${rival.name}`}
          </span>
        ) : delta < 0 ? (
          <span className="text-[var(--warning)]">
            {`${Math.abs(delta)} pts behind ${rival.name}`}
          </span>
        ) : (
          `Level with ${rival.name}`
        )}
      </p>

      {showHighlight || showTradeoff ? (
        <div key={current.id} className="forma-blur-swap flex flex-col gap-1.5 rounded-[12px] bg-[var(--surface-alt)] px-3.5 py-3">
          {showHighlight ? (
            <span title={highlightText} className="line-clamp-2 text-[12px] leading-4 text-[var(--fg)]">{highlightText}</span>
          ) : null}
          {showTradeoff ? (
            <span title={tradeoffText} className="line-clamp-1 text-[12px] leading-4 text-[var(--fg-muted)]"><span aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--warning)] align-middle" />{tradeoffText}</span>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-0.5 text-[12px] leading-4 text-[var(--fg-muted)]">Weigh</span>
        <button
          type="button"
          aria-pressed={balancedActive}
          onClick={() => ctx.applyPreset(criteria.map(() => 100))}
          className={pillClass(balancedActive)}
        >
          Balanced
        </button>
        {criteria.map((criterion, index) => (
          <button
            key={criterion.id}
            type="button"
            aria-pressed={criterionActiveIndex === index}
            onClick={() =>
              ctx.applyPreset(criteria.map((_, other) => (other === index ? 100 : 20)))
            }
            className={pillClass(criterionActiveIndex === index)}
          >
            {shortLabel(criterion.label)}
          </button>
        ))}
      </div>
    </aside>
  );
}

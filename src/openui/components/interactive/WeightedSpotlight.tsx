import { rankCandidates, useWeightedMatrix, weightedScore } from "./weightedContext";
import { SpotlightRadar } from "./SpotlightRadar";

function shortLabel(label: string): string {
  const first = label.trim().split(/\s+/)[0] ?? label;
  return first.length > 12 ? `${first.slice(0, 11)}…` : first;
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
  const ranked = rankCandidates(candidates, normalizedWeights);
  const leader = ranked[0] ?? null;
  const current = candidates.find((candidate) => candidate.id === ctx.selected) ?? leader;
  const runnerUp = ranked.find((candidate) => candidate.id !== current?.id) ?? null;

  if (!current) {
    return (
      <aside className="flex min-h-[180px] flex-col justify-center gap-1.5 rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)] p-4">
        <span className="text-[13px] font-medium leading-5 text-[var(--fg)]">No options yet</span>
        <span className="text-[12px] leading-4 text-[var(--fg-muted)]">
          Add an option or stream a MatrixCandidate to start the scorecard.
        </span>
      </aside>
    );
  }

  const score = weightedScore(current.scores, normalizedWeights);
  const runnerScore = runnerUp ? weightedScore(runnerUp.scores, normalizedWeights) : null;
  const delta = runnerScore === null ? null : score - runnerScore;
  const isLeader = leader?.id === current.id;

  return (
    <aside className="flex min-w-0 flex-col gap-3 rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)] p-3.5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h4 className="min-w-0 text-[14px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
              <span className="forma-mask-clip max-w-full">
                <span key={current.id} className="forma-mask-roll truncate">
                  {current.name}
                </span>
              </span>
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
          <span className="truncate text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
            {current.meta}
          </span>
        </div>
        <div className="shrink-0 text-right">
          <div className="flex items-baseline justify-end gap-0.5">
            <span className="text-[26px] font-semibold leading-7 tracking-[-0.025em] tabular-nums text-[var(--fg)]">
              {score}
            </span>
            <span className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">/100</span>
          </div>
          <span className="text-[12px] leading-4 text-[var(--fg-muted)]">weighted</span>
        </div>
      </div>

      <SpotlightRadar
        labels={criteria.map((criterion) => criterion.label)}
        currentScores={current.scores}
        runnerUpScores={runnerUp ? runnerUp.scores : null}
        primaryLabel={isLeader ? "Leader" : "Selected"}
      />

      <div className="flex flex-col gap-2">
        {criteria.map((criterion, index) => {
          const value = Math.round(Math.min(100, Math.max(0, current.scores[index] ?? 0)));
          const rival = runnerUp ? Math.round(Math.min(100, Math.max(0, runnerUp.scores[index] ?? 0))) : null;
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
                {rival !== null ? (
                  <span
                    aria-hidden="true"
                    title={`${runnerUp?.name ?? "Runner-up"}: ${rival}`}
                    className="absolute inset-y-0 w-px bg-[var(--fg-muted)] opacity-70 transition-[left] duration-[220ms] ease-[cubic-bezier(0.45,0,0.15,1)] motion-reduce:transition-none"
                    style={{ left: `${rival}%` }}
                  />
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
        {delta === null || !runnerUp ? (
          "Add another option to compare live."
        ) : delta > 0 ? (
          <span className="text-[var(--positive)]">
            {`+${delta} pts ahead of ${runnerUp.name}`}
          </span>
        ) : delta < 0 ? (
          <span className="text-[var(--warning)]">
            {`${Math.abs(delta)} pts behind ${runnerUp.name}`}
          </span>
        ) : (
          `Level with ${runnerUp.name}`
        )}
      </p>

      <div className="flex flex-col gap-1 rounded-[12px] bg-[var(--surface-alt)] p-3">
        <span className="text-[12px] leading-4 text-[var(--fg)]">{current.highlight}</span>
        <span className="text-[12px] leading-4 text-[var(--warning)]">{current.tradeoff}</span>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-0.5 text-[12px] leading-4 text-[var(--fg-muted)]">Weigh</span>
        <button
          type="button"
          onClick={() => ctx.applyPreset(criteria.map(() => 100))}
          className="forma-press cursor-pointer rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-[12px] font-medium leading-4 text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
        >
          Balanced
        </button>
        {criteria.map((criterion, index) => (
          <button
            key={criterion.id}
            type="button"
            onClick={() =>
              ctx.applyPreset(criteria.map((_, other) => (other === index ? 100 : 20)))
            }
            className="forma-press cursor-pointer rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-[12px] font-medium leading-4 text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
          >
            {shortLabel(criterion.label)}
          </button>
        ))}
      </div>
    </aside>
  );
}

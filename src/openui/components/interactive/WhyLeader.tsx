import { useRef } from "react";
import { signedText, matrixLabels, type MatrixLanguage } from "./matrixLabels";
import { useDampedValues } from "./ContributionBars";
import { LiquidValue } from "./interactiveMotion";
import type { WhyBreakdown } from "./matrixTipping";

/** Open by default from 800px tall (MacBook 14"); shorter windows keep the ranking above the fold. */
export function defaultWhyOpen(innerHeight: number | null | undefined): boolean {
  return typeof innerHeight === "number" && Number.isFinite(innerHeight) ? innerHeight >= 800 : true;
}

export interface WhyLeaderProps {
  breakdown: WhyBreakdown;
  leaderName: string;
  runnerUpName: string;
  /** "Valencia and Porto are tied at 79" — printed above the ledger, null when #1 leads. */
  tieText?: string | null;
  open: boolean;
  onToggle: () => void;
  lang: MatrixLanguage;
}

/** Diverging per-criterion bars: what #1 wins and loses against #2, plus the net lead. */
export function WhyLeader({
  breakdown, leaderName, runnerUpName, tieText = null, open, onToggle, lang,
}: WhyLeaderProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labels = matrixLabels[lang];
  const values = [...breakdown.rows.map((row) => row.value / breakdown.maxAbs), breakdown.net / breakdown.maxAbs];
  const stateKey = values.map((value) => value.toFixed(3)).join(",");

  const paint = (damped: readonly number[]) => {
    const host = hostRef.current;
    if (!host) return;
    host.querySelectorAll<HTMLElement>("[data-why-row]").forEach((node, index) => {
      const value = damped[index] ?? 0;
      const magnitude = Math.min(1, Math.abs(value));
      // The left lane sits under the leader's name: a positive lead grows there.
      const left = node.querySelector<HTMLElement>('[data-why-bar="left"]');
      const right = node.querySelector<HTMLElement>('[data-why-bar="right"]');
      if (left) left.style.transform = `scaleX(${value > 0 ? magnitude : 0})`;
      if (right) right.style.transform = `scaleX(${value < 0 ? magnitude : 0})`;
    });
  };
  useDampedValues(stateKey, values, paint, 0.002);

  const ratioOf = (value: number): number => Math.min(1, Math.abs(value) / breakdown.maxAbs);
  const barValues = [...breakdown.rows.map((row) => row.value), breakdown.net];
  const barLabels = [...breakdown.rows.map((row) => row.label), labels.net];

  return (
    <section data-testid="matrix-why" className="matrix-why" data-open={open ? "true" : "false"}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="matrix-why-toggle forma-press forma-focus-glow">
        <span>{labels.why}</span>
        <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" className="matrix-why-chevron">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="matrix-why-body" data-open={open ? "true" : "false"} aria-hidden={!open} inert={!open}>
        <div className="matrix-why-body-inner">
          <div className="matrix-why-content">
            {tieText ? <p className="matrix-why-tie">{tieText}</p> : null}
            <div className="matrix-why-head">
              <span />
              <span className="matrix-why-head-cell" data-side="left" title={leaderName}>
                {labels.whyAhead(leaderName)}
              </span>
              <span className="matrix-why-head-cell" data-side="right" title={runnerUpName}>
                {labels.whyAhead(runnerUpName)}
              </span>
              <span className="matrix-why-units">{labels.units}</span>
            </div>
            <div ref={hostRef}>
              {barValues.map((value, index) => {
                const net = index === barValues.length - 1;
                const ratio = ratioOf(value);
                return (
                  <div
                    key={`${index}-${barLabels[index] ?? ""}`}
                    data-why-row={index}
                    data-net={net ? "true" : "false"}
                    className="matrix-why-row"
                  >
                    <span className="matrix-why-label" title={barLabels[index] ?? ""}>
                      {barLabels[index] ?? ""}
                    </span>
                    <span className="matrix-why-lane" data-side="left">
                      <span data-why-bar="left" style={{ transform: `scaleX(${value > 0 ? ratio : 0})` }} />
                    </span>
                    <span className="matrix-why-lane" data-side="right">
                      <span data-why-bar="right" style={{ transform: `scaleX(${value < 0 ? ratio : 0})` }} />
                    </span>
                    <span className="matrix-why-value"><LiquidValue text={signedText(value, lang)} /></span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

import { useRef, useState } from "react";
import { currencySymbol, money, monthLabel } from "./format";
import type { LedgerView } from "./model";
import { budgetInput } from "./budget";

interface OverviewProps {
  view: LedgerView;
  readOnly: boolean;
  setBudget: (cents: number) => void;
  /** The safe-to-spend screen keeps the net figure and the inline budget, not the old curve. */
  compact?: boolean;
}

function Budget({ view, setBudget, readOnly, compact }: OverviewProps) {
  const fr = view.lang === "fr";
  const label = fr ? "Budget mensuel" : "Monthly budget";
  const [draft, setDraft] = useState<string | null>(null);
  const original = useRef(view.budget);
  const invalid = draft !== null && budgetInput(draft, view) === null;
  const display = view.budget < 0 ? "" : (view.budget / 100).toLocaleString(fr ? "fr-FR" : "en-US", { useGrouping: false });
  if (readOnly && view.budget < 0) return null;
  return (
    <div className="fl-budget">
      <label>
        {label}
        {readOnly ? <strong>{money(view.budget, view)}</strong> : (
          <span>
            <input data-testid="ledger-budget" aria-label={label} aria-invalid={invalid} inputMode="decimal" maxLength={20}
              placeholder={fr ? "Définir" : "Set"} value={draft ?? display}
              onFocus={e => { original.current = view.budget; e.target.select(); }}
              onChange={e => {
                const text = e.target.value;
                setDraft(text);
                const cents = budgetInput(text, view);
                if (cents !== null) setBudget(cents);
              }}
              onBlur={() => { if (invalid) setBudget(original.current); setDraft(null); }}
              onKeyDown={e => {
                if (e.key === "Escape") { e.preventDefault(); setBudget(original.current); e.currentTarget.blur(); }
                if (e.key === "Enter" && !invalid) e.currentTarget.blur();
              }}
            />
            {currencySymbol(view)}
          </span>
        )}
      </label>
      {invalid ? <p role="alert">{fr ? "Montant à vérifier" : "Check the amount"}</p> : !compact && view.left !== null && (
        <p data-over={view.left < 0} aria-live="polite">
          {money(Math.abs(view.left), view)}{" "}
          {view.left < 0 ? fr ? "de dépassement" : "over budget" : fr ? "disponibles" : "left"}
        </p>
      )}
    </div>
  );
}

function SpendingCurve({ view }: { view: LedgerView }) {
  const [day, setDay] = useState<number | null>(null);
  const fr = view.lang === "fr";
  const now = view.daily;
  const previous = view.previousDaily ?? [];
  const span = Math.max(1, now.length - 1, previous.length - 1);
  const low = Math.min(0, ...now, ...previous);
  const high = Math.max(0, ...now, ...previous);
  const x = (d: number) => d / span * 380;
  const y = (v: number) => 104 - (v - low) / (high - low || 1) * 96;
  const path = (points: number[]) => points.map((amount, d) => d === 0 ? `M0 ${y(0)}` : `H${x(d)}V${y(amount)}`).join(" ");
  const amount = (point: number | undefined) => point === undefined ? "—" : money(point, view);
  const readout = (d: number) => `${d} · ${amount(now[d])}${previous.length ? ` vs ${amount(previous[d])}` : ""}`;
  const current = Math.min(day ?? now.length - 1, span);
  if (now.length < 2 && previous.length < 2) return null;

  return (
    <div className="fl-curve">
      <svg viewBox="0 0 380 112" preserveAspectRatio="none" aria-hidden>
        <path className="fl-base" d={`M0 ${y(0)}H380`} />
        {previous.length > 1 && <path className="fl-prior" d={path(previous)} />}
        {now.length > 1 && <path className="fl-current" d={path(now)} />}
        {day !== null && <path className="fl-scrub" d={`M${x(current)} 0V112`} />}
      </svg>
      {now[current] !== undefined && now.length > 1 && (
        <i aria-hidden className="fl-marker" style={{ left: `${x(current) / 3.8}%`, top: `${y(now[current]!) / 1.12}%` }} />
      )}
      <input type="range" min={1} max={span} value={Math.max(1, current)}
        aria-label={fr ? "Cumul par jour" : "Daily cumulative spending"} aria-valuetext={readout(current)}
        onFocus={() => setDay(Math.max(1, current))}
        onChange={e => setDay(Number(e.target.value))}
        onPointerMove={e => {
          if (e.pointerType === "touch") return;
          const box = e.currentTarget.getBoundingClientRect();
          setDay(Math.max(1, Math.min(span, Math.round((e.clientX - box.left) / box.width * span))));
        }}
        onPointerLeave={() => setDay(null)} onBlur={() => setDay(null)}
      />
      <div className="fl-legend">
        {day === null ? <>
          <span>{fr ? "Jour 1" : "Day 1"}</span>
          {previous.length > 1 && view.previousMonth && (
            <span className="fl-prior-key">{monthLabel(view.previousMonth, view.lang, true)}</span>
          )}
          <span>{span}</span>
        </> : <span>{fr ? "Jour" : "Day"} {readout(current)}</span>}
      </div>
    </div>
  );
}

export function LedgerOverview(props: OverviewProps) {
  const { view, compact } = props;
  const fr = view.lang === "fr";
  if (view.net === null) return null;
  return (
    <div className={compact ? "fl-overview fl-account-strip" : "fl-overview"}>
      <div className="fl-lead">
        <p>{view.personal ? fr ? "Dépenses saisies" : "Spending recorded" : fr ? "Dépenses nettes" : "Net spending"}</p>
        <strong key={view.net} data-testid="ledger-net">{money(view.net, view)}</strong>
        {!compact && view.delta !== null && view.previousMonth && (
          <p>{money(view.delta, view, true)} vs {monthLabel(view.previousMonth, view.lang, true)}</p>
        )}
      </div>
      {view.personal && <Budget {...props} />}
      {!compact && (!view.personal || view.daily.filter((value, i) => i && value !== view.daily[i - 1]).length > 1) &&
        <SpendingCurve view={view} key={view.month} />}
      {view.refunds > 0 && (
        <p className="fl-refunds">
          {money(view.gross, view)} {fr ? "débités" : "spent"} · {money(view.refunds, view)} {fr ? "remboursés" : "refunded"}
        </p>
      )}
      {!view.personal && <Budget {...props} />}
    </div>
  );
}

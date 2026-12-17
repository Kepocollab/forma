import { Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import { AtelierSelect } from "@/components/studio/AtelierSelect";
import type { QuoteLimits } from "@/context/impact/quoteLimits";
import { parseCentsStrict } from "@/context/impact/quotesMath";

interface Props {
  fr: boolean; limits: QuoteLimits; disabled: boolean; currency: string;
  update: (next: Partial<QuoteLimits>) => void;
}

export function QuoteControls({ fr, limits, currency, disabled, update }: Props) {
  const { maxDays, filterDelay, strictDays, budgetCents } = limits;
  const filterId = useId();
  const [budgetText, setBudgetText] = useState<string | null>(null);
  const ceiling = budgetCents < 0 ? "" : (budgetCents / 100).toString().replace(".", fr ? "," : ".");
  const dayLabel = fr ? "Délai de réception" : "Time to arrival";
  const setDays = (n: number) => update({ maxDays: Math.min(9999, Math.max(strictDays ? 1 : 0, n)) });
  return (
    <fieldset className="fq-controls" disabled={disabled}>
      <div className="fq-rule">
        <label htmlFor={filterId}>{fr ? "Réception" : "Arrival"}</label>
        <div className="fq-bound">
          <AtelierSelect id={filterId} testId="quote-rule" ariaLabel={fr ? "Réception" : "Arrival"} align="end" disabled={disabled}
            value={!filterDelay ? "off" : strictDays ? "strict" : "inclusive"}
            options={[
              { value: "off", label: fr ? "Sans limite" : "Any time" },
              { value: "inclusive", label: fr ? "Sous" : "Within" },
              { value: "strict", label: fr ? "Moins de" : "Under" },
            ]}
            onChange={(next) => {
              const strict = next === "strict";
              update({ filterDelay: next !== "off", strictDays: strict, maxDays: strict ? Math.max(maxDays, 1) : maxDays });
            }} />
          {filterDelay && <div className="fq-step">
            <button type="button" aria-label={fr ? "Un jour de moins" : "One day less"} onClick={() => setDays(maxDays - 1)} disabled={maxDays <= Number(strictDays)}><Minus size={13} /></button>
            <label>
              <input key={maxDays} aria-label={dayLabel} data-testid="quote-days" inputMode="numeric"
                defaultValue={maxDays} maxLength={4} size={Math.max(1, String(maxDays).length)}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setDays(maxDays + (e.key === "ArrowUp" ? 1 : -1)); }
                }}
                onBlur={(e) => {
                  const input = e.currentTarget;
                  if (/^\d+$/.test(input.value)) setDays(Number(input.value));
                  else input.value = String(maxDays);
                }} />
              <span>{fr ? "j" : "d"}</span>
            </label>
            <button type="button" aria-label={fr ? "Un jour de plus" : "One day more"} onClick={() => setDays(maxDays + 1)} disabled={maxDays === 9999}><Plus size={13} /></button>
          </div>}
        </div>
      </div>
      <label className="fq-rule">
        <span>Budget</span>
        <span className="fq-budget">
          <input type="text" inputMode="decimal" aria-label={fr ? "Budget maximum" : "Maximum budget"} data-testid="quote-budget"
            placeholder={fr ? "Sans limite" : "No limit"} maxLength={14} value={budgetText ?? ceiling}
            onChange={(e) => {
              const value = e.target.value;
              setBudgetText(value);
              const cents = parseCentsStrict(value);
              if (!value.trim()) update({ budgetCents: -1 });
              else if (cents !== null && cents >= 0) update({ budgetCents: cents });
            }}
            onFocus={(e) => e.currentTarget.select()} onBlur={() => setBudgetText(null)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          {(budgetText ?? ceiling) && currency}
        </span>
      </label>
    </fieldset>
  );
}

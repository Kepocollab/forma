import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { z } from "zod";
import { AtelierSelect } from "@/components/studio/AtelierSelect";
import { useLocalDate } from "@/day/useLocalDate";
import { useFormaHost } from "@/openui/hostContext";
import { decodeLedger } from "./batches";
import { monthLabel } from "./format";
import { LedgerGroups } from "./LedgerGroups";
import { LedgerOverview } from "./LedgerOverview";
import { ledgerView } from "./model";
import { changeMonth } from "./manual";
import { PersonalLedger } from "./PersonalLedger";
import { buildEmptyLedger } from "./program";

export const MonthlyLedger = defineComponent({
  name: "MonthlyLedger",
  description: "Local-only statement imported by Forma. Never generate from a prompt or fabricate transactions.",
  props: z.object({
    lang: z.enum(["fr", "en"]),
    batches: reactive(z.array(z.string())),
    month: reactive(z.string()),
    budget: reactive(z.number()),
    rules: reactive(z.array(z.string())),
    direction: reactive(z.string()),
    currency: reactive(z.string()),
    plans: reactive(z.array(z.string()).optional()),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const readOnly = !!host?.readOnly;
    const batches = useStateField("batches", props.batches);
    const month = useStateField("month", props.month);
    const budget = useStateField("budget", props.budget);
    const rules = useStateField("rules", props.rules);
    const direction = useStateField("direction", props.direction);
    const currency = useStateField("currency", props.currency);
    const plans = useStateField("plans", props.plans);
    const today = useLocalDate();
    const [review, setReview] = useState("");
    const data = useMemo(() => decodeLedger(batches.value), [batches.value]);
    const view = useMemo(() => ledgerView({
      $ledgerMonth: readOnly && review || month.value, $ledgerBudget: budget.value, $ledgerRules: rules.value,
      $ledgerDirection: direction.value, $ledgerCurrency: currency.value,
    }, data), [data, readOnly, review, month.value, budget.value, rules.value, direction.value, currency.value]);
    const fr = (view?.lang ?? props.lang) === "fr";
    if (!view) return batches.value === undefined ? null : (
      <p className="text-sm text-[var(--fg-muted)]">{fr ? "Ajoute ton relevé CSV." : "Attach your CSV statement in Forma."}</p>
    );
    const periods = view.months;
    const add = host?.context?.onAddLedger;
    return (
      <section {...bindSource?.()} className="forma-ledger" data-testid="forma-ledger">
        <header className="fl-head">
          <h2>{fr ? view.personal ? "Mes comptes du mois" : "Dépenses mensuelles" : "Monthly spending"}</h2>
          <div className="fl-period">
          {view.personal && !readOnly && <button className="forma-press forma-focus-glow" type="button" aria-label={fr ? "Mois précédent" : "Previous month"}
            onClick={() => month.setValue(changeMonth(view.month, -1))}><ChevronLeft size={16} aria-hidden /></button>}
          {periods.length > 1 ? (
            <AtelierSelect ariaLabel={fr ? "Mois" : "Month"} align="start" value={view.month}
              className="h-auto! w-auto! min-w-[7.5rem] max-w-full justify-between! rounded-full!"
              options={periods.map(date => ({ value: date, label: monthLabel(date, view.lang) }))}
              onChange={next => readOnly ? setReview(next) : month.setValue(next)} />
          ) : <span>{monthLabel(view.month, view.lang)}</span>}
          {view.personal && !readOnly && <button className="forma-press forma-focus-glow" type="button" aria-label={fr ? "Mois suivant" : "Next month"}
            onClick={() => month.setValue(changeMonth(view.month, 1))}><ChevronRight size={16} aria-hidden /></button>}
          </div>
          {!view.personal && !readOnly && view.net !== null && (
            <button type="button" className="fl-action forma-press forma-focus-glow" data-testid="ledger-start-manual"
              onClick={() => batches.setValue([...buildEmptyLedger(view.lang).initialState.$ledger, ...batches.value])}>
              <Plus size={15} aria-hidden />{fr ? "Saisir une dépense" : "Enter an expense"}
            </button>
          )}
          {add && !readOnly && (
            <button type="button" className="fl-action forma-press forma-focus-glow" onClick={add}>
              <Plus size={15} aria-hidden />{fr ? "Ajouter un relevé" : "Add statement"}
            </button>
          )}
        </header>
        {(view.hasUnknown || (!data?.currency && !view.personal)) && (
          <div className="fl-choices">
            {view.hasUnknown && (
              <label className="fl-choice">
                {fr ? "Les montants positifs non identifiés sont des" : "Unlabelled positive amounts are"}
                <AtelierSelect disabled={readOnly} value={String(direction.value ?? "")}
                  ariaLabel={fr ? "Type des montants positifs" : "Positive amount type"} className="rounded-full!"
                  options={[
                    { value: "", label: fr ? "À préciser" : "Choose", disabled: true },
                    { value: "out", label: fr ? "Dépenses" : "Expenses" },
                    { value: "in", label: fr ? "Entrées" : "Deposits" },
                  ]}
                  onChange={next => direction.setValue(next)} />
              </label>
            )}
            {!data?.currency && !view.personal && (
              <label className="fl-choice">
                {fr ? "Devise du relevé" : "Statement currency"}
                <AtelierSelect disabled={readOnly} value={view.currency}
                  ariaLabel={fr ? "Devise du relevé" : "Statement currency"} className="rounded-full!"
                  options={[
                    { value: "", label: fr ? "Non précisée" : "Unspecified" },
                    ...["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN"].map(code => ({ value: code, label: code })),
                  ]}
                  onChange={next => currency.setValue(next)} />
              </label>
            )}
          </div>
        )}
        {view.personal ? (
          <PersonalLedger key={view.month} view={view} readOnly={readOnly} batches={batches.value}
            rules={rules.value ?? []} plans={plans.value ?? []} today={today}
            setMonth={month.setValue} setBudget={budget.setValue}
            setBatches={batches.setValue} setRules={rules.setValue} setPlans={plans.setValue}
            setCurrency={currency.setValue} canChooseCurrency={!data?.currency} />
        ) : view.net !== null && (
          <div className="fl-body" data-sparse={view.groups.length + view.excludedGroups.length <= 1 ? "true" : undefined}>
            <LedgerOverview view={view} readOnly={readOnly} setBudget={budget.setValue} />
            <LedgerGroups key={view.month} view={view} readOnly={readOnly} rules={rules.value ?? []} setRules={rules.setValue} />
          </div>
        )}
      </section>
    );
  },
});

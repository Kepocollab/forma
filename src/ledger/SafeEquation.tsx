import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { AnimatedValue } from "@/openui/components/blocks/AnimatedValue";
import { money } from "./format";
import type { LedgerView } from "./model";
import type { ExpectedBill, SafeLine, SafeToSpend } from "./safeTypes";

interface Props {
  view: LedgerView;
  safe: SafeToSpend;
  rules: string[];
  readOnly: boolean;
  setRules: (values: string[]) => void;
  /** Standalone disclosure state, kept for embedders and the safe-screen tests. */
  initialOpen?: boolean;
  /** Controlled by the ledger's single details disclosure so one toggle opens math and scenarios. */
  open?: boolean;
  onToggle?: () => void;
  /** Id of the sibling panel — the planned purchases — the same toggle reveals. */
  extraControls?: string;
  /** Short collapsed summary, e.g. "2 factures · 1 achat prévu". */
  hint?: string;
}

const RULE = "ignore-bill:";

/** Persist `ignore-bill:<key>` once; malformed duplicates are collapsed. */
export function ignoreBillRule(rules: readonly string[], key: string): string[] {
  if (!key) return [...rules];
  return [...rules.filter((rule) => rule !== `${RULE}${key}`), `${RULE}${key}`];
}

/** Remove the ignore rule for one merchant, keeping every other rule untouched. */
export function restoreBillRule(rules: readonly string[], key: string): string[] {
  return key ? rules.filter((rule) => rule !== `${RULE}${key}`) : [...rules];
}

function line(safe: SafeToSpend, kind: SafeLine["kind"]) {
  return safe.lines.find((item) => item.kind === kind);
}

function billDay(day: number, view: LedgerView) {
  const month = view.month;
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, day));
  return Number.isNaN(date.getTime()) ? String(day) : new Intl.DateTimeFormat(
    view.lang === "fr" ? "fr-FR" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" },
  ).format(date);
}

function Row({ op, label, value, testId, cents, final }: {
  op: string; label: string; value: string; testId: string; cents: number; final?: boolean;
}) {
  return (
    <div className="fl-eq-row" data-testid={testId} data-cents={cents} data-final={final ? "true" : undefined}>
      <span className="op" aria-hidden>{op}</span>
      <span className="k">{label}</span>
      <AnimatedValue text={value} className="v" />
    </div>
  );
}

function BillRow({ bill, view, readOnly, rules, setRules }: {
  bill: ExpectedBill; view: LedgerView; readOnly: boolean; rules: string[]; setRules: (values: string[]) => void;
}) {
  const fr = view.lang === "fr";
  return (
    <div className="fl-eq-bill" data-ignored={bill.ignored ? "true" : undefined} data-testid="safe-bill">
      <span className="fl-eq-bill-name">{bill.label}<span className="fl-eq-bill-day"> · {billDay(bill.day, view)}</span></span>
      <AnimatedValue text={money(bill.cents, view)} className="fl-eq-bill-value" />
      {!readOnly && (
        <button type="button" className="fl-eq-ignore forma-press forma-focus-glow"
          aria-pressed={bill.ignored}
          aria-label={bill.ignored
            ? `${fr ? "Rétablir" : "Restore"} ${bill.label}`
            : `${fr ? "Ignorer" : "Ignore"} ${bill.label}`}
          onClick={() => setRules(bill.ignored ? restoreBillRule(rules, bill.key) : ignoreBillRule(rules, bill.key))}>
          {bill.ignored ? fr ? "Rétablir" : "Restore" : fr ? "Ignorer" : "Ignore"}
        </button>
      )}
    </div>
  );
}

export function SafeEquation({ view, safe, rules, readOnly, setRules, initialOpen = false, open: controlled, onToggle, extraControls, hint }: Props) {
  const fr = view.lang === "fr";
  const [standalone, setStandalone] = useState(initialOpen);
  const open = controlled ?? standalone;
  const toggle = () => { if (onToggle) onToggle(); else setStandalone(!standalone); };
  const panelId = useId();
  const budget = line(safe, "budget")?.cents ?? 0;
  const spent = line(safe, "spent");
  const bills = line(safe, "bills");
  const planned = line(safe, "planned");
  const days = line(safe, "days")?.cents ?? 0;
  const remaining = budget - (spent?.cents ?? 0) - (bills?.cents ?? 0) - (planned?.cents ?? 0);
  const closed = safe.state === "pastMonth";

  return (
    <section className="fl-safe-eq" data-testid="safe-equation">
      <button type="button" className="fl-eq-toggle forma-focus-glow" data-testid="ledger-details-toggle"
        aria-expanded={open} aria-controls={extraControls ? `${panelId} ${extraControls}` : panelId}
        onClick={toggle}>
        <span className="fl-eq-toggle-label">{fr ? "Détails du calcul & simulations" : "Breakdown & scenarios"}</span>
        {!open && hint ? <span className="fl-eq-hint">{hint}</span> : null}
        <ChevronDown size={15} aria-hidden />
      </button>
      <div className="fl-eq-collapse" data-open={open ? "true" : "false"} id={panelId} inert={!open}>
        <div>
          <div className="fl-eq">
            <Row op="" label={fr ? "Budget" : "Budget"} value={money(budget, view)} testId="eq-budget" cents={budget} />
            <Row op="−" label={fr ? "Dépensé à ce jour" : "Spent so far"} value={money(spent?.cents ?? 0, view)}
              testId="eq-spent" cents={spent?.cents ?? 0} />
            <Row op="−" label={fr
              ? `${bills?.count ?? 0} ${(bills?.count ?? 0) === 1 ? "facture à venir" : "factures à venir"}`
              : `${bills?.count ?? 0} ${(bills?.count ?? 0) === 1 ? "bill to come" : "bills to come"}`}
              value={money(bills?.cents ?? 0, view)} testId="eq-bills" cents={bills?.cents ?? 0} />
            <Row op="−" label={fr ? "Achats prévus" : "Planned purchases"} value={money(planned?.cents ?? 0, view)}
              testId="eq-planned" cents={planned?.cents ?? 0} />
            <span className="fl-eq-divider" aria-hidden />
            <Row op="="
              label={remaining < 0 ? fr ? "Manque ce mois-ci" : "Short this month" : fr ? "Reste du mois" : "Left for the month"}
              value={money(remaining, view)} testId="eq-remaining" cents={remaining} />
            {!closed && (
              <Row op="÷" label={fr ? "Jours restants, aujourd’hui inclus" : "Days left, today included"}
                value={String(days)} testId="eq-days" cents={days} />
            )}
            <Row op="="
              label={safe.state === "over" ? fr ? "Dépassement" : "Over budget"
                : closed ? remaining < 0 ? fr ? "Dépassement" : "Over budget" : fr ? "Reste du budget" : "Left of budget"
                : fr ? "Chaque jour" : "Each day"}
              value={money(safe.state === "over" || closed ? Math.abs(remaining) : safe.allowanceCents, view)}
              testId="eq-result"
              cents={safe.state === "over" || closed ? Math.abs(remaining) : safe.allowanceCents} final />
            {safe.bills.map((bill) => (
              <BillRow key={bill.key} bill={bill} view={view} readOnly={readOnly} rules={rules} setRules={setRules} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

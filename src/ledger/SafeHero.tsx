import { AnimatedValue } from "@/openui/components/blocks/AnimatedValue";
import { money, monthLabel } from "./format";
import type { LedgerView } from "./model";
import type { SafeLine, SafeToSpend } from "./safeTypes";

interface Props {
  view: LedgerView;
  safe: SafeToSpend;
  readOnly: boolean;
  onUseBudget: (cents: number) => void;
}

type Unit = Pick<LedgerView, "lang" | "currency">;
const heroFormats = new Map<string, Intl.NumberFormat>();

/** money() drops trailing zero cents; the hero keeps them, with the same locale and currency. */
function heroFormat(view: Unit) {
  const locale = view.lang === "fr" ? "fr-FR" : "en-US";
  const key = `${locale}:${view.currency}`;
  let format = heroFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      ...(view.currency ? { style: "currency", currency: view.currency } : {}),
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    if (heroFormats.size >= 24) heroFormats.clear();
    heroFormats.set(key, format);
  }
  return format;
}

/** Split a two-decimal amount so the cents can sit smaller beside the figure. */
export function heroParts(cents: number, view: Unit) {
  const parts = heroFormat(view).formatToParts(cents / 100);
  const decimal = parts.findIndex((part) => part.type === "decimal");
  const cut = decimal < 0 ? parts.length : decimal;
  return {
    main: parts.slice(0, cut).map((part) => part.value).join(""),
    rest: parts.slice(cut).map((part) => part.value).join(""),
  };
}

function line(safe: SafeToSpend, kind: SafeLine["kind"]) {
  return safe.lines.find((item) => item.kind === kind)?.cents ?? 0;
}

function Figure({ cents, view, label }: { cents: number; view: LedgerView; label: string }) {
  const parts = heroParts(cents, view);
  return (
    <>
      <p className="fl-safe-figure" data-long={parts.main.length > 8 ? "true" : undefined}>
        <AnimatedValue text={parts.main} className="fl-safe-big" />
        <AnimatedValue text={parts.rest} className="fl-safe-cents" />
      </p>
      <p className="fl-safe-label">{label}</p>
    </>
  );
}

export function SafeHero({ view, safe, readOnly, onUseBudget }: Props) {
  const fr = view.lang === "fr";

  if (safe.state === "empty") {
    return (
      <section className="fl-safe-hero" data-testid="safe-hero">
        <p className="fl-local fl-safe-empty">
          {fr ? "Tes opérations restent sur cet appareil." : "Your entries stay on this device."}
        </p>
      </section>
    );
  }

  if (safe.state === "noBudget") {
    const suggested = safe.suggestedBudgetCents;
    return (
      <section className="fl-safe-hero fl-safe-prompt" data-testid="safe-hero">
        {suggested === null ? (
          <p className="fl-safe-ask">
            {fr ? "Définis un budget mensuel pour voir ce que tu peux dépenser."
              : "Set a monthly budget to see what is safe to spend."}
          </p>
        ) : (
          <>
            <p className="fl-safe-ask">
              {fr ? "D’après le mois dernier :" : "Based on last month:"} <strong>{money(suggested, view)}</strong>
            </p>
            {!readOnly && (
              <button type="button" className="fl-use-budget forma-press forma-focus-glow"
                onClick={() => onUseBudget(suggested)}>
                {fr ? `Utiliser ${money(suggested, view)}` : `Use ${money(suggested, view)}`}
              </button>
            )}
          </>
        )}
      </section>
    );
  }

  if (safe.state === "over") {
    return (
      <section className="fl-safe-hero" data-testid="safe-hero">
        <p className="fl-safe-over">
          <strong>{money(safe.overCents, view)}</strong>{" "}
          <span>{fr ? "de dépassement ce mois-ci" : "over this month"}</span>
        </p>
        <p className="fl-safe-sub">
          {fr ? "Aucune marge quotidienne avant le prochain budget." : "No daily allowance until the next budget."}
        </p>
      </section>
    );
  }

  if (safe.state === "pastMonth") {
    const budget = line(safe, "budget");
    const spent = line(safe, "spent");
    const left = budget - spent;
    return (
      <section className="fl-safe-hero" data-testid="safe-hero">
        <Figure cents={spent} view={view} label={fr ? "dépensé ce mois-ci" : "spent this month"} />
        <p className="fl-safe-sub" data-over={left < 0}>
          {left < 0
            ? fr ? `${money(-left, view)} au-dessus du budget` : `${money(-left, view)} over budget`
            : fr ? `${money(left, view)} sous le budget` : `${money(left, view)} under budget`}
        </p>
      </section>
    );
  }

  if (safe.state === "futureMonth") {
    return (
      <section className="fl-safe-hero" data-testid="safe-hero">
        <Figure cents={safe.allowanceCents} view={view}
          label={fr ? `par jour en ${monthLabel(view.month, view.lang, true)}`
            : `per day in ${monthLabel(view.month, view.lang, true)}`} />
        <p className="fl-safe-sub">
          {fr ? `${safe.daysLeft} jours dans le mois` : `${safe.daysLeft} days in the month`}
        </p>
      </section>
    );
  }

  const over = safe.leftTodayCents < 0;
  const spentToday = safe.leftTodayCents < safe.allowanceCents;
  return (
    <section className="fl-safe-hero" data-testid="safe-hero">
      <Figure cents={safe.allowanceCents} view={view} label={fr ? "à dépenser aujourd’hui" : "safe to spend today"} />
      {(over || spentToday) && (
        <p className="fl-safe-sub" data-over={over}>
          {over
            ? fr ? `${money(-safe.leftTodayCents, view)} de trop aujourd’hui` : `${money(-safe.leftTodayCents, view)} over today`
            : fr ? `${money(safe.leftTodayCents, view)} restants aujourd’hui après dépenses du jour` : `${money(safe.leftTodayCents, view)} left after today’s spending`}
        </p>
      )}
    </section>
  );
}

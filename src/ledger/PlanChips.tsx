import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatedValue } from "@/openui/components/blocks/AnimatedValue";
import { budgetInput } from "./budget";
import { money } from "./format";
import { changeMonth } from "./manual";
import type { LedgerView } from "./model";
import { addPlan, movePlan, removePlan } from "./plans";
import type { LedgerPlan, SafeToSpend } from "./safeTypes";

interface Props {
  view: LedgerView;
  safe: SafeToSpend;
  plans: string[];
  readOnly: boolean;
  setPlans: (values: string[]) => void;
  zoneRef?: RefObject<SVGRectElement | null>;
}

interface DragState { id: string; label: string; cents: number; x: number; y: number; over: boolean }
type Start = { id: string; label: string; cents: number; x: number; y: number };

function markZone(zone: RefObject<SVGRectElement | null> | undefined, hot: boolean) {
  const target = zone?.current;
  if (!target) return;
  if (hot) target.dataset.hot = "true";
  else delete target.dataset.hot;
}

function overZone(zone: RefObject<SVGRectElement | null> | undefined, x: number, y: number) {
  const box = zone?.current?.getBoundingClientRect();
  return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

export function PlanChips({ view, safe, plans, readOnly, setPlans, zoneRef }: Props) {
  const fr = view.lang === "fr";
  const nextMonth = changeMonth(view.month, 1);
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [notice, setNotice] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const start = useRef<Start | null>(null);
  const live = useRef<DragState | null>(null);
  const labelInput = useRef<HTMLInputElement>(null);

  function stop() {
    start.current = null;
    live.current = null;
    setDrag(null);
    markZone(zoneRef, false);
  }

  useEffect(() => {
    if (!drag) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drag, zoneRef]);

  useEffect(() => () => markZone(zoneRef, false), [zoneRef]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const cents = budgetInput(amount, view);
    const name = label.replace(/\s+/g, " ").trim();
    if (!name || name.length > 60 || cents === null || cents <= 0) {
      setNotice(true);
      labelInput.current?.focus();
      return;
    }
    setPlans(addPlan(plans, name, cents, view.month));
    setLabel("");
    setAmount("");
    setNotice(false);
    labelInput.current?.focus();
  }

  function down(event: ReactPointerEvent<HTMLSpanElement>, plan: LedgerPlan) {
    if (readOnly || (event.pointerType === "mouse" && event.button !== 0)) return;
    start.current = { id: plan.id, label: plan.label, cents: plan.cents, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: ReactPointerEvent<HTMLSpanElement>) {
    const from = start.current;
    if (!from) return;
    const active = live.current !== null;
    if (!active && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 5) return;
    const next: DragState = {
      id: from.id, label: from.label, cents: from.cents,
      x: event.clientX, y: event.clientY, over: overZone(zoneRef, event.clientX, event.clientY),
    };
    live.current = next;
    setDrag(next);
    markZone(zoneRef, next.over);
  }

  function up() {
    const current = live.current;
    if (current?.over) setPlans(movePlan(plans, current.id, nextMonth));
    stop();
  }

  const chips = [...safe.plans, ...safe.nextMonthPlans];
  if (readOnly && chips.length === 0) return null;
  return (
    <section className="fl-safe-plans" data-testid="plan-chips">
      <div className="fl-plan-head">
        <h3 className="fl-plan-title">{fr ? "Achats envisagés" : "Considering"}</h3>
        {chips.length > 0 && (
          <span className="fl-plan-hint">
            {fr ? "Glisse sur le mois prochain pour reporter" : "Drag onto next month to defer"}
          </span>
        )}
      </div>
      {!readOnly && (
        <form className="fl-plan-add" onSubmit={submit} noValidate>
          <input ref={labelInput} className="fl-plan-name" value={label} maxLength={60}
            placeholder={fr ? "Achat" : "Purchase"} aria-label={fr ? "Achat prévu" : "Planned purchase"}
            aria-invalid={notice} onChange={(event) => { setLabel(event.target.value); setNotice(false); }} />
          <input className="fl-plan-amount" value={amount} inputMode="decimal" maxLength={20}
            placeholder={fr ? "0,00" : "0.00"} aria-label={fr ? "Montant prévu" : "Planned amount"}
            aria-invalid={notice} onChange={(event) => { setAmount(event.target.value); setNotice(false); }} />
          <button type="submit" className="fl-action forma-press forma-focus-glow">
            <Plus size={14} aria-hidden />{fr ? "Prévoir" : "Add plan"}
          </button>
        </form>
      )}
      {notice && <p className="fl-plan-notice" role="alert">
        {fr ? "Vérifie l’achat et le montant." : "Check the purchase and the amount."}
      </p>}
      {chips.length > 0 && (
        <div className="fl-plan-list">
          {chips.map((plan) => {
            const isNext = plan.month !== view.month;
            const lifted = drag?.id === plan.id;
            return (
              <div className="fl-plan-chip" key={plan.id} data-testid="plan-chip"
                data-month={isNext ? "next" : "this"} data-lifted={lifted ? "true" : undefined}>
                <span className="fl-plan-grab" onPointerDown={(event) => down(event, plan)}
                  onPointerMove={move} onPointerUp={up} onPointerCancel={stop}>
                  <span className="fl-plan-label">{plan.label}</span>{" "}
                  <AnimatedValue text={money(plan.cents, view)} className="fl-plan-value" />
                </span>
                {readOnly ? (
                  <span className="fl-plan-when" data-static>
                    {isNext ? fr ? "Mois prochain" : "Next month" : fr ? "Ce mois-ci" : "This month"}
                  </span>
                ) : (
                  <>
                    <button type="button" role="switch" aria-checked={isNext} className="fl-plan-when forma-press forma-focus-glow"
                      aria-label={isNext
                        ? `${fr ? "Ramener ce mois-ci" : "Move back to this month"} · ${plan.label}`
                        : `${fr ? "Reporter au mois prochain" : "Move to next month"} · ${plan.label}`}
                      onClick={() => setPlans(movePlan(plans, plan.id, isNext ? view.month : nextMonth))}>
                      {isNext ? fr ? "Mois prochain" : "Next month" : fr ? "Ce mois-ci" : "This month"}
                    </button>
                    <button type="button" className="fl-plan-x forma-press forma-focus-glow"
                      aria-label={`${fr ? "Retirer" : "Remove"} · ${plan.label}`}
                      onClick={() => setPlans(removePlan(plans, plan.id))}>
                      <X size={14} aria-hidden />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      {drag && typeof document !== "undefined" && createPortal(
        <span className="fl-plan-ghost" style={{ transform: `translate3d(${drag.x + 12}px, ${drag.y - 20}px, 0)` }}>
          {drag.label}{" "}<b>{money(drag.cents, view)}</b>
        </span>, document.body)}
    </section>
  );
}

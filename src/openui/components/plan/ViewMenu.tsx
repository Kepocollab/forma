import { useId, useRef, useState } from "react";
import { Popup } from "@/components/studio/Popup";
import { ChevronDown } from "lucide-react";
import { PLAN_VIEWS, type PlanView } from "@/plan/planTypes";
import { VIEW_ICONS } from "./planIcons";
import type { PlanLabels } from "./planLabels";

/** Custom optical-glass « View » selector across all 6 project perspectives, keyboard accessible. */
export function ViewMenu({ view, setView, labels, currentLabel = true }: {
  view: PlanView; setView: (view: PlanView) => void; labels: PlanLabels; currentLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const Current = VIEW_ICONS[view];

  const choose = (next: PlanView) => {
    setOpen(false);
    if (next !== view) setView(next);
    trigger.current?.focus({ preventScroll: true });
  };

  return (
    <div className="fp-view">
      <button
        type="button"
        ref={trigger}
        className="fp-view-trigger forma-press"
        aria-label={currentLabel ? `${labels.view} · ${labels.views[view]}` : labels.view}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <Current aria-hidden="true" width={16} height={16} strokeWidth={1.75} />
        <span>{currentLabel ? labels.views[view] : labels.view}</span>
        <ChevronDown aria-hidden="true" width={14} height={14} strokeWidth={1.75} className="fp-view-chevron" />
      </button>
      <Popup anchor={trigger} close={() => setOpen(false)} open={open} id={menuId} label={labels.view} kind="menu" variant="plan">
        {PLAN_VIEWS.map((choice) => {
          const Icon = VIEW_ICONS[choice];
          return (
            <button
              className="fs-item forma-press"
              key={choice}
              type="button"
              role="menuitemradio"
              aria-label={labels.views[choice]}
              aria-description={labels.purposes[choice]}
              aria-checked={choice === view}
              onClick={() => choose(choice)}
            >
              <Icon aria-hidden="true" width={16} height={16} strokeWidth={1.75} />
              <span>{labels.views[choice]}</span>
              <small aria-hidden="true">{labels.purposes[choice]}</small>
            </button>
          );
        })}
      </Popup>
    </div>
  );
}

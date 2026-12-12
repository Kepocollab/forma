import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PLAN_VIEWS, type PlanView } from "@/plan/planTypes";
import { VIEW_ICONS } from "./planIcons";
import type { PlanLabels } from "./planLabels";

/** Compact « Vue » selector: every render of the same project in two gestures, keyboard included. */
export function ViewMenu({ view, setView, labels, currentLabel }: {
  view: PlanView; setView: (view: PlanView) => void; labels: PlanLabels; currentLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const Current = VIEW_ICONS[view];

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    listRef.current?.querySelector<HTMLButtonElement>("[aria-checked=true]")?.focus();
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const choose = (next: PlanView) => {
    setOpen(false);
    if (next !== view) setView(next);
    rootRef.current?.querySelector<HTMLButtonElement>(".fp-view-trigger")?.focus();
  };

  const onKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      rootRef.current?.querySelector<HTMLButtonElement>(".fp-view-trigger")?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length];
      next?.focus();
    }
  };

  return (
    <div className="fp-view" ref={rootRef}>
      <button
        type="button"
        className="fp-view-trigger"
        aria-label={currentLabel ? `${labels.view} · ${labels.views[view]}` : labels.view}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <Current aria-hidden="true" width={16} height={16} strokeWidth={1.75} />
        <span>{currentLabel ? labels.views[view] : labels.view}</span>
        <ChevronDown aria-hidden="true" width={14} height={14} strokeWidth={1.75} className="fp-view-chevron" />
      </button>
      {open ? (
        <div id={menuId} ref={listRef} role="menu" aria-label={labels.view} className="fp-view-menu" onKeyDown={onKey}>
          {PLAN_VIEWS.map((choice) => {
            const Icon = VIEW_ICONS[choice];
            return (
              <button key={choice} type="button" role="menuitemradio" aria-checked={choice === view} onClick={() => choose(choice)}>
                <Icon aria-hidden="true" width={16} height={16} strokeWidth={1.75} />
                {labels.views[choice]}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

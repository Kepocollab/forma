import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { X } from "lucide-react";
import { periodAt, type WindowScale } from "./timelineScale";
import { timelineCopy, useTimelineLanguage, type TimelineLanguage } from "./TimelineCopy";

interface Props {
  model: WindowScale;
  period: number | null;
  onChange: (day: number | null) => void;
}

/** Brush actual spans, not completion percentages. The board remains the source of truth. */
export function TimelineBrush({ model, period, onChange }: Props) {
  const { spans, first, last } = model;
  const lang = useTimelineLanguage(model.fr ? "fr" : "en");
  const words = timelineCopy[lang];
  const [unit, plural] = scaleWords(model, lang);
  const count = last - first + 1;
  const label = period === null ? `${plural} ${first}–${last}` : `${unit} ${period}`;
  const target = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; before: number | null } | null>(null);
  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) onChange(periodAt(model, (event.clientX - box.left) / box.width));
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null;
    switch (event.key) {
      case "Home": next = first; break;
      case "End": next = last; break;
      case "ArrowUp":
      case "ArrowRight": next = period === null ? first : Math.min(last, period + 1); break;
      case "ArrowDown":
      case "ArrowLeft": next = period === null ? last : Math.max(first, period - 1); break;
      case "Escape": next = drag.current?.before ?? null; drag.current = null; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    onChange(next);
  };
  const cancel = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    onChange(drag.current.before);
    drag.current = null;
  };

  return <div className="forma-period">
    <div ref={target} data-testid="timeline-window" role="slider" aria-orientation="horizontal"
      aria-label={words.periodFilter}
      aria-valuetext={label} aria-valuemin={first - 1} aria-valuemax={last} aria-valuenow={period ?? first - 1}
      tabIndex={0} className="forma-period-plot" onKeyDown={key}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || drag.current) return;
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, before: period };
        scrub(event);
      }}
      onPointerMove={scrub} onPointerCancel={cancel}
      onLostPointerCapture={event => { if (drag.current?.id === event.pointerId) drag.current = null; }}
      onPointerUp={event => { if (drag.current?.id === event.pointerId) drag.current = null; }}>
      {spans.map(s => <span key={s.id} aria-hidden="true"
        data-active={period === null || (s.start <= period && period <= s.end)}
        style={{ left: (s.start - first) / count * 100 + "%", width: (s.end - s.start + 1) / count * 100 + "%" }} />)}
      {period !== null && <i aria-hidden="true" style={{ left: (period - first + .5) / count * 100 + "%" }} />}
    </div>
    <div className="forma-period-key min-w-0 shrink-0 [overflow-wrap:anywhere]">
      <span>{label}</span>
      {period !== null && <button type="button" aria-label={words.clearPeriod}
        onClick={() => { onChange(null); target.current?.focus({ preventScroll: true }); }}>
        <X size={15} aria-hidden />
      </button>}
    </div>
  </div>;
}

const periodNames = {
  fr: [["Jour","Jours"],["Semaine","Semaines"],["Mois","Mois"]],
  en: [["Day","Days"],["Week","Weeks"],["Month","Months"]],
} as const;
function scaleWords(model: WindowScale, lang: TimelineLanguage) {
  const id = /^(Jour|Day)$/u.test(model.unit) ? 0 : /^(Semaine|Week)$/u.test(model.unit) ? 1 : 2;
  return periodNames[lang][id];
}

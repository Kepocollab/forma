import { useRef, useState } from "react";
import { formatRange } from "@/plan/planDates";
import { MAX_TASK_DAYS } from "@/plan/planSchedule";
import type { PlanSchedule, ScheduledTask } from "@/plan/planTypes";
import { PlanCheckButton } from "./PlanCheckButton";
import { stageHeight } from "./planLayout";
import type { ViewProps } from "./PlanStage";
import { usePlanDrag } from "./usePlanDrag";

interface BlockHold {
  id: string;
  value: number;
  snapped: number;
  boundary: "min" | "max" | null;
  maxAllowed: number;
}

/**
 * Architectural proportional duration columns in restrained workspace ink (`--ink-data`, optical rim border):
 * - Direct 1-click completion checkbox on every block
 * - Top resize grip handle (`touch-action: none`) with smooth [1, maxAllowed] clamping (never snaps back/reverts!)
 * - Only Escape cancels mid-drag
 */
export function BlocksView(props: ViewProps) {
  const { model, mobile, labels, lang, scale } = props;
  const schedule = model.schedule as PlanSchedule;
  const towers = schedule.tasks.filter((task) => !task.fixed);
  const H = props.openTrial
    ? (mobile ? 240 : 268)
    : stageHeight("blocks", { slots: new Map(), depth: 1, lanes: 1 }, towers.length, mobile);
  const maxAllowed = Math.min(MAX_TASK_DAYS, Math.max(scale, ...towers.map((t) => t.days), 1));
  const trackRefs = useRef(new Map<string, HTMLSpanElement>());
  const [hold, setHold] = useState<BlockHold | null>(null);
  const holdRef = useRef<BlockHold | null>(null);
  holdRef.current = hold;

  const drag = usePlanDrag({
    axis: "y",
    onStart: (id) => {
      const task = schedule.byId.get(id);
      const trackEl = trackRefs.current.get(id);
      const trackH = trackEl?.getBoundingClientRect().height || Math.max(120, H - 104);
      const limit = Math.min(MAX_TASK_DAYS, Math.max(scale, ...towers.map((t) => t.days), 1));
      const unitPx = Math.max(6, trackH / limit);
      model.preview({ selected: id });
      return { days: task?.days ?? 1, unitPx, maxAllowed: limit };
    },
    onMove: (id, delta, base) => {
      const raw = base.days - delta.dy / base.unitPx;
      const value = Math.max(1, Math.min(base.maxAllowed, raw));
      const snapped = Math.round(value);
      const boundary: "min" | "max" | null = raw >= base.maxAllowed ? "max" : raw <= 1 ? "min" : null;
      const nextHold: BlockHold = { id, value, snapped, boundary, maxAllowed: base.maxAllowed };
      holdRef.current = nextHold;
      setHold(nextHold);
      if (snapped !== (model.draft?.days[id] ?? base.days)) {
        model.preview({ days: { [id]: snapped } });
      }
    },
    onEnd: (id, moved) => {
      const latest = holdRef.current;
      holdRef.current = null;
      setHold(null);
      if (moved && latest?.id === id) {
        model.commit({ days: { [id]: latest.snapped }, selected: id });
      } else {
        model.commit();
      }
    },
    onCancel: () => {
      holdRef.current = null;
      setHold(null);
      model.cancel();
    },
  });

  const keyStep = (task: ScheduledTask, event: React.KeyboardEvent) => {
    const dir = ({ ArrowUp: 1, ArrowRight: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[event.key];
    if (!dir) return;
    event.preventDefault();
    const limit = Math.max(maxAllowed, task.days);
    if (dir > 0 ? task.days < limit : task.days > 1) {
      model.setDays(task.id, task.days + dir);
    }
  };

  const midTick = Math.max(1, Math.round(maxAllowed / 2));
  const showMidTick = maxAllowed >= 4 && midTick > 1 && midTick < maxAllowed - 1 && (H - 110) >= 84;

  return (
    <div
      className="fp-scene fp-blocks"
      style={{ minHeight: `${H}px`, ["--fp-cols" as string]: Math.max(1, towers.length) }}
      role="group"
      aria-label={labels.views.blocks}
    >
      <div className="fp-blocks-guides" aria-hidden="true">
        <span className="fp-guide-line fp-guide-top"><em>{labels.daysShort(maxAllowed)}</em></span>
        {showMidTick ? <span className="fp-guide-line fp-guide-mid"><em>{labels.daysShort(midTick)}</em></span> : null}
        <span className="fp-guide-line fp-guide-base"><em>{labels.daysShort(1)}</em></span>
      </div>
      <div className="fp-blocks-grid" style={{ gridTemplateColumns: `repeat(${Math.max(1, towers.length)}, minmax(0, 1fr))` }}>
        {towers.map((task) => {
          const active = task.id === model.selected;
          const done = task.status === "done";
          const held = hold?.id === task.id ? hold : null;
          const activeLimit = held ? held.maxAllowed : maxAllowed;
          const continuousValue = held ? held.value : task.days;
          const displayDays = held ? held.snapped : task.days;
          const pct = Math.max(12, Math.min(100, (continuousValue / activeLimit) * 100));
          const range = formatRange(task.start, task.end, lang);
          const boundaryText = held?.boundary === "max"
            ? `Max · ${labels.daysShort(activeLimit)}`
            : held?.boundary === "min"
              ? `Min · ${labels.daysShort(1)}`
              : null;
          const columnRoom = props.width / Math.max(1, towers.length);
          const capped = held?.boundary === "max" && activeLimit < MAX_TASK_DAYS && columnRoom >= 132;

          return (
            <div
              key={task.id}
              className="fp-block-col"
              data-selected={active ? "true" : undefined}
              data-done={done ? "true" : undefined}
              data-clamped={held?.boundary ?? undefined}
            >
              <div className="fp-block-head">
                <PlanCheckButton
                  task={task}
                  lang={lang}
                  readOnly={model.readOnly}
                  onToggle={(next) => model.setStatus(task.id, next)}
                  className="fp-block-check"
                />
              </div>
              <button
                type="button"
                className="fp-tower"
                aria-pressed={active}
                aria-label={`${task.name}, ${labels.days(displayDays)}, ${range}, ${labels.resizeHint}`}
                onClick={(event) => {
                  if (event.detail === 0) model.select(task.id);
                }}
                onKeyDown={(event) => keyStep(task, event)}
                {...drag.bind(task.id)}
              >
                <span
                  className="fp-block-well"
                  ref={(el) => {
                    if (el) trackRefs.current.set(task.id, el);
                    else trackRefs.current.delete(task.id);
                  }}
                >
                  {boundaryText ? (
                    <span className="fp-clamp-pill" role="status">
                      {boundaryText}
                      {capped ? <em className="fp-clamp-hint">{labels.stepHint}</em> : null}
                    </span>
                  ) : null}
                  <span className="fp-block-bar" style={{ height: `${pct}%` }}>
                    <span className="fp-block-grip" aria-hidden="true"><i /><i /></span>
                    <small className="fp-block-dur">{labels.days(displayDays)}</small>
                  </span>
                </span>
                <span className="fp-block-meta">
                  <b className="forma-strike-text" data-done={done ? "true" : "false"}>{task.name}</b>
                  <span className="fp-block-range">{range}</span>
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

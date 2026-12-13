import { useLayoutEffect, useRef, useState } from "react";
import { durationLabel, formatRange } from "@/plan/planDates";
import { TASK_STATUSES, type PlanSchedule, type ScheduledTask, type TaskStatus } from "@/plan/planTypes";
import { dropIndex, laneTickets, reorder } from "./kanbanOrder";
import { LANE_ICONS } from "./planIcons";
import { stageHeight } from "./planLayout";
import { motion, visualRect, type Rect } from "./planMotion";
import { PlanCheckButton } from "./PlanCheckButton";
import type { ViewProps } from "./PlanStage";
import { usePlanDrag } from "./usePlanDrag";

interface Target {
  lane: TaskStatus;
  index: number;
}

/** Magnetic Kanban: 1-click completion checkbox on every card, drag or arrow keys to move lanes. */
export function KanbanView(props: ViewProps) {
  const { model, mobile, labels, lang, ticket, setTicket } = props;
  const schedule = model.schedule as PlanSchedule;
  const maxLane = Math.max(...TASK_STATUSES.map((s) => schedule.tasks.filter((t) => t.status === s).length));
  const H = stageHeight("kanban", { slots: new Map(), depth: 1, lanes: 1 }, maxLane, mobile);
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const laneRefs = useRef(new Map<TaskStatus, HTMLDivElement>());
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const painted = useRef(new Map<string, Rect>());
  const focusId = useRef<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");

  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const next = new Map<string, Rect>();
    for (const [id, el] of cardRefs.current) {
      if (id === dragId) continue;
      const before = painted.current.get(id);
      el.getAnimations().forEach((animation) => { if (!("transitionProperty" in animation)) animation.cancel(); });
      const after = visualRect(el, scene);
      next.set(id, after);
      if (before && Math.abs(before.x - after.x) + Math.abs(before.y - after.y) > 0.5) {
        motion(el, [{ transform: `translate3d(${before.x - after.x}px, ${before.y - after.y}px, 0)` }, { transform: "translate3d(0, 0, 0)" }], 320);
      }
    }
    painted.current = next;
    if (focusId.current) {
      cardRefs.current.get(focusId.current)?.querySelector<HTMLButtonElement>(".fp-ticket")?.focus({ preventScroll: true });
      focusId.current = null;
    }
  });

  const tickets = (status: TaskStatus) => laneTickets(schedule.tasks, model.order, status);
  const choose = (task: ScheduledTask) => {
    setTicket(task.id);
    if (!task.fixed) model.preview({ selected: task.id });
  };
  const move = (task: ScheduledTask, lane: TaskStatus, index: number) => {
    const ids = tickets(lane).map((item) => item.id);
    const order = reorder(model.order, ids, task.id, index);
    model.commit({ status: { [task.id]: lane }, order, ...(task.fixed ? {} : { selected: task.id }) });
    setAnnounce(`${task.name} · ${labels.lanes[lane]} · ${Math.min(index, ids.filter((id) => id !== task.id).length) + 1}`);
  };

  const drag = usePlanDrag({
    axis: "xy",
    threshold: 4,
    onStart: (id) => {
      const task = schedule.byId.get(id) as ScheduledTask;
      choose(task);
      const lanes = TASK_STATUSES.map((status) => ({ status, rect: laneRefs.current.get(status)?.getBoundingClientRect() }));
      return { task, lanes };
    },
    onMove: (id, delta, base, event) => {
      const el = cardRefs.current.get(id);
      if (!el) return;
      if (dragId !== id) setDragId(id);
      el.classList.add("fp-move");
      el.style.transform = `translate3d(${delta.dx}px, ${delta.dy}px, 0) rotate(-1.5deg)`;
      const hit = base.lanes.find(({ rect }) => rect && event.clientX >= rect.left - 3 && event.clientX <= rect.right + 3 && event.clientY >= rect.top - 3 && event.clientY <= rect.bottom + 3);
      if (!hit) {
        if (target) setTarget(null);
        return;
      }
      const rects = tickets(hit.status).map((item) => {
        const r = cardRefs.current.get(item.id)?.getBoundingClientRect();
        return { id: item.id, top: r?.top ?? 0, height: r?.height ?? 0 };
      });
      const index = dropIndex(event.clientY, rects, id);
      if (!target || target.lane !== hit.status || target.index !== index) setTarget({ lane: hit.status, index });
    },
    onEnd: (id, moved, _event, base) => {
      const el = cardRefs.current.get(id);
      const scene = sceneRef.current;
      if (el && scene) painted.current.set(id, visualRect(el, scene));
      el?.classList.remove("fp-move");
      if (el) el.style.transform = "";
      setDragId(null);
      const goal = target;
      setTarget(null);
      if (moved && goal) move(base.task, goal.lane, goal.index);
      else model.commit();
    },
    onCancel: (id) => {
      const el = cardRefs.current.get(id);
      const scene = sceneRef.current;
      if (el && scene) painted.current.set(id, visualRect(el, scene));
      el?.classList.remove("fp-move");
      if (el) el.style.transform = "";
      setDragId(null);
      setTarget(null);
      model.cancel();
    },
  });

  const onKey = (task: ScheduledTask, event: React.KeyboardEvent) => {
    const lane = TASK_STATUSES.indexOf(task.status);
    const ids = tickets(task.status).map((item) => item.id);
    const at = ids.indexOf(task.id);
    focusId.current = task.id;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next = TASK_STATUSES[Math.max(0, Math.min(2, lane + (event.key === "ArrowRight" ? 1 : -1)))] as TaskStatus;
      setTicket(task.id);
      if (next !== task.status) move(task, next, tickets(next).length);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const index = at + (event.key === "ArrowDown" ? 1 : -1);
      if (index >= 0 && index < ids.length) move(task, task.status, index);
    } else focusId.current = null;
  };

  return (
    <div ref={sceneRef} className="fp-scene fp-board" style={{ minHeight: `${H}px` }}>
      {TASK_STATUSES.map((status) => {
        const LaneIcon = LANE_ICONS[status];
        const list = tickets(status);
        const showSlot = target?.lane === status && dragId !== null;
        const slotAt = showSlot ? Math.min(target.index, list.filter((item) => item.id !== dragId).length) : -1;
        let visible = 0;
        return (
          <div
            key={status}
            ref={(el) => { if (el) laneRefs.current.set(status, el); }}
            className={`fp-lane${showSlot ? " fp-over" : ""}`}
            role="list"
            aria-label={`${labels.lanes[status]}, ${list.length}`}
          >
            <div className="fp-lane-head">
              <LaneIcon aria-hidden="true" width={15} height={15} strokeWidth={1.85} />
              <span>{labels.lanes[status]}</span>
              <em>{list.length}</em>
            </div>
            {list.map((task) => {
              const slot = showSlot && task.id !== dragId && visible === slotAt;
              if (task.id !== dragId) visible += 1;
              const done = task.status === "done";
              const selected = ticket === task.id;
              return [
                slot ? <span key={`slot-${task.id}`} className="fp-slot" aria-hidden="true" /> : null,
                <div
                  key={task.id}
                  ref={(el) => { if (el) cardRefs.current.set(task.id, el); else cardRefs.current.delete(task.id); }}
                  role="listitem"
                  className="fp-ticket-card"
                  data-selected={selected ? "true" : undefined}
                  data-done={done ? "true" : undefined}
                >
                  <PlanCheckButton
                    task={task}
                    lang={lang}
                    readOnly={model.readOnly}
                    onToggle={(next) => model.setStatus(task.id, next)}
                    className="fp-ticket-check"
                  />
                  <button
                    type="button"
                    className="fp-ticket"
                    aria-pressed={selected}
                    aria-label={`${task.name}, ${labels.lanes[status]}, ${labels.laneHint}`}
                    onClick={(event) => {
                      if (event.detail === 0) {
                        setTicket(task.id);
                        if (!task.fixed) model.select(task.id);
                      }
                    }}
                    onKeyDown={(event) => onKey(task, event)}
                    {...drag.bind(task.id)}
                  >
                    <b className="forma-strike-text" data-done={done ? "true" : "false"}>{task.name}</b>
                    <span className="fp-ticket-meta">
                      <small>{formatRange(task.start, task.end, lang)}</small>
                      <span className="fp-ticket-dur">{task.fixed ? labels.milestone : durationLabel(task.days, lang)}</span>
                    </span>
                  </button>
                </div>,
              ];
            })}
            {showSlot && slotAt >= visible ? <span className="fp-slot" aria-hidden="true" /> : null}
          </div>
        );
      })}
      <span className="fp-sr" aria-live="polite">{announce}</span>
    </div>
  );
}

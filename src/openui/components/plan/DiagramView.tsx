import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatRange } from "@/plan/planDates";
import { MAX_TASK_DAYS } from "@/plan/planSchedule";
import type { PlanSchedule, ScheduledTask } from "@/plan/planTypes";
import { dependencyMoved, NodeContent, PlanningTicks } from "./diagramParts";
import { diagramBoxes, graphLayout, linkPath, planningBoxes, planningGrid, snapBox, stageHeight, type Box } from "./planLayout";
import { flipTo, motion, visualRect } from "./planMotion";
import { PlanCheckButton } from "./PlanCheckButton";
import type { ViewProps } from "./PlanStage";
import { usePlanDrag } from "./usePlanDrag";
import { useSceneBox } from "./useSceneBox";

interface Hold {
  id: string;
  shift: number;
  value: number;
  before: PlanSchedule;
}

const SWAP_MS = 480;
const MOVE_MS = 245;

function heldBox(box: Box, hold: Hold | null, id: string, planning: boolean, unit: number): Box {
  if (!hold || hold.id !== id) return box;
  if (planning) return { ...box, w: Math.max(8, hold.value * unit - 3) };
  return { ...box, x: box.x + hold.shift };
}

/** Diagram ⇄ Planning: clear dependency cards & timeline bars with 1-click checkboxes. */
export function DiagramView(props: ViewProps) {
  const { model, view, mobile, labels, lang, setView } = props;
  const schedule = model.schedule as PlanSchedule;
  const planning = view === "planning";
  const structureKey = schedule.tasks.map((task) => `${task.id}<${task.after.join(",")}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => graphLayout(schedule), [structureKey]);
  const fullHeight = stageHeight(planning ? "planning" : "diagram", layout, schedule.tasks.length, mobile);
  const H = planning && props.manual ? Math.min(fullHeight, Math.max(164, 40 + schedule.tasks.length * 64)) : fullHeight;
  const { sceneRef, box } = useSceneBox();
  const grid = planningGrid(schedule.releaseDay, box.w, H, schedule.tasks.length, props.manual);
  const boxes = useMemo(() => {
    if (box.w <= 0) return new Map<string, Box>();
    if (planning) return planningBoxes(schedule, grid, mobile);
    const raw = diagramBoxes(schedule, layout, box.w, H, mobile);
    for (const [id, value] of raw) raw.set(id, snapBox(value, box.ox, box.oy));
    return raw;
  }, [schedule, grid, layout, box, H, mobile, planning]);
  const [hold, setHold] = useState<Hold | null>(null);
  const nodeRefs = useRef(new Map<string, HTMLDivElement>());
  const pulseRefs = useRef(new Map<string, SVGPathElement>());
  const painted = useRef<{ boxes: Map<string, Box>; view: string; hold: Hold | null } | null>(null);
  const dragging = useRef(false);
  const committed = useRef(schedule);

  const links = useMemo(() => {
    const topo = new Map(schedule.topo.map((id, index) => [id, index]));
    return schedule.tasks
      .flatMap((task) => task.after.map((dep) => ({ from: dep, to: task.id })))
      .sort((a, b) => (topo.get(a.from) ?? 0) - (topo.get(b.from) ?? 0));
  }, [schedule]);

  useLayoutEffect(() => {
    if (dragging.current || (model.draft && !model.draft.committed)) return;
    const before = committed.current;
    committed.current = schedule;
    if (planning || before === schedule || before.start !== schedule.start) return;
    for (const link of links) {
      if (!dependencyMoved(before, schedule, link.from, link.to)) continue;
      const trace = pulseRefs.current.get(`${link.from}>${link.to}`);
      trace?.getAnimations().forEach((animation) => animation.cancel());
      motion(trace, [{ strokeDashoffset: ".2" }, { strokeDashoffset: "-1" }], 260, link.from === model.selected ? 0 : 90);
    }
  }, [links, schedule, planning, model.draft, model.selected]);

  useLayoutEffect(() => {
    const scene = sceneRef.current;
    const previous = painted.current;
    painted.current = { boxes, view, hold };
    if (!scene || !previous || dragging.current || boxes.size === 0) return;
    const swapped = previous.view !== view;
    const unit = grid.unit;
    schedule.tasks.forEach((task, index) => {
      const el = nodeRefs.current.get(task.id);
      const to = boxes.get(task.id);
      const before = previous.boxes.get(task.id);
      if (!el || !to || !before) return;
      const running = el.getAnimations().some((animation) => !("transitionProperty" in animation));
      const from = running ? visualRect(el, scene) : heldBox(before, previous.hold, task.id, previous.view === "planning", unit);
      flipTo(el, from, heldBox(to, hold, task.id, planning, unit), swapped ? SWAP_MS : MOVE_MS, swapped ? index * 14 : 0);
      if (swapped && !planning) {
        motion(el.querySelector(".fp-node-in"), [{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "translateY(0)" }], 180, SWAP_MS * 0.6);
      }
    });
    if (swapped) {
      motion(scene.querySelector(planning ? ".fp-ticks" : ".fp-map"), [{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1, transform: "translateY(0)" }], 225, SWAP_MS * 0.42);
    }
  });

  const drag = usePlanDrag({
    axis: "x",
    onStart: (id) => {
      dragging.current = true;
      for (const node of nodeRefs.current.values()) {
        node.getAnimations().forEach((animation) => { if (!("transitionProperty" in animation)) animation.cancel(); });
      }
      pulseRefs.current.forEach((trace) => trace.getAnimations().forEach((animation) => animation.cancel()));
      model.preview({ selected: id });
      const task = schedule.byId.get(id);
      const maxAllowed = Math.min(MAX_TASK_DAYS, Math.max(props.scale, grid.limit, task?.days ?? 1));
      return { before: schedule, days: task?.days ?? 1, step: Math.max(6, planning ? grid.unit : 21), maxAllowed };
    },
    onMove: (id, delta, base) => {
      const value = Math.max(1, Math.min(base.maxAllowed, base.days + delta.dx / base.step));
      const snapped = Math.round(value);
      const max = mobile ? 7 : 13;
      setHold({ id, value, before: base.before, shift: Math.max(-max, Math.min(max, delta.dx * 0.42)) });
      if (snapped !== (model.draft?.days[id] ?? base.days)) model.preview({ days: { [id]: snapped } });
    },
    onEnd: (_id, moved) => {
      dragging.current = false;
      setHold(null);
      if (moved) model.commit();
      else model.commit();
    },
    onCancel: () => {
      dragging.current = false;
      setHold(null);
      model.cancel();
    },
  });

  const toggleView = () => setView(planning ? "diagram" : "planning");
  const keyStep = (task: ScheduledTask, event: React.KeyboardEvent) => {
    const dir = ({ ArrowUp: 1, ArrowRight: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[event.key];
    if (!dir) return;
    event.preventDefault();
    const limit = Math.min(MAX_TASK_DAYS, Math.max(props.scale, task.days));
    if (dir > 0 ? task.days >= limit : task.days <= 1) return;
    model.setDays(task.id, task.days + dir);
  };

  const unit = grid.unit;
  return (
    <div ref={sceneRef} className={`fp-scene fp-graph${planning ? " fp-time" : ""}${mobile ? " fp-vertical" : ""}`} style={{ height: `${H}px` }} role="group" aria-label={planning ? labels.views.planning : labels.sceneLabel}>
      <div className="fp-base" />
      <svg className="fp-map" aria-hidden="true">
        {links.map((link) => {
          const a = boxes.get(link.from);
          const b = boxes.get(link.to);
          if (!a || !b) return null;
          const d = linkPath(a, b, mobile, hold?.id === link.from ? hold.shift : 0, hold?.id === link.to ? hold.shift : 0);
          const key = `${link.from}>${link.to}`;
          return (
            <g key={key}>
              <path d={d} className={link.from === model.selected || link.to === model.selected ? "fp-route" : undefined} />
              <path d={d} className="fp-pulse" pathLength={1} ref={(el) => { if (el) pulseRefs.current.set(key, el); else pulseRefs.current.delete(key); }} />
            </g>
          );
        })}
      </svg>
      {box.w > 0 ? (
        <PlanningTicks
          before={hold?.before}
          schedule={schedule}
          grid={grid}
          selected={model.selected}
          lang={lang}
          readOnly={model.readOnly}
          onSelect={(id) => model.select(id)}
          onToggle={(id, next) => model.setStatus(id, next)}
        />
      ) : null}
      {schedule.tasks.map((task) => {
        const b = boxes.get(task.id);
        if (!b) return null;
        const pressed = !task.fixed && task.id === model.selected;
        const done = task.status === "done";
        const held = hold?.id === task.id ? hold : null;
        const transform = held && planning
          ? `translate3d(${b.x}px, ${b.y}px, 0) scaleX(${Math.max(0.25, (held.value * unit - 3) / b.w)})`
          : `translate3d(${b.x + (held ? held.shift : 0)}px, ${b.y}px, 0)`;
        const range = formatRange(task.start, task.end, lang);
        const other = labels.views[planning ? "diagram" : "planning"];
        return (
          <div
            key={task.id}
            ref={(el) => { if (el) nodeRefs.current.set(task.id, el); else nodeRefs.current.delete(task.id); }}
            className="fp-node"
            data-selected={pressed ? "true" : undefined}
            data-done={done ? "true" : undefined}
            data-fixed={task.fixed ? "true" : undefined}
            style={{ width: `${b.w}px`, height: `${b.h}px`, transform }}
          >
            <button
              type="button"
              className="fp-node-hit"
              aria-pressed={task.fixed ? undefined : pressed}
              aria-label={task.fixed ? `${task.name}, ${range}, ${labels.milestoneHint(other)}` : `${task.name}, ${range}, ${labels.days(task.days)}, ${labels.dragHint}`}
              onClick={task.fixed ? toggleView : (event) => { if (event.detail === 0) model.select(task.id); }}
              onKeyDown={task.fixed ? undefined : (event) => keyStep(task, event)}
              {...(task.fixed ? {} : drag.bind(task.id))}
            >
              <NodeContent
                task={task}
                lang={lang}
                hasIn={task.after.length > 0}
                hasOut={links.some((link) => link.from === task.id)}
                barWidth={planning ? b.w : undefined}
                outsideLeft={planning && b.x + b.w + 92 > box.w}
              />
            </button>
            {!planning ? (
              <PlanCheckButton
                task={task}
                lang={lang}
                readOnly={model.readOnly}
                compact={mobile}
                onToggle={(next) => model.setStatus(task.id, next)}
                className="fp-node-check"
              />
            ) : null}
            {task.fixed || b.w < 40 ? null : <span className="fp-node-grip" aria-hidden="true"><i /><i /></span>}
          </div>
        );
      })}
    </div>
  );
}

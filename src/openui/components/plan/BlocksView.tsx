import { useLayoutEffect, useRef, useState } from "react";
import type { PlanSchedule, ScheduledTask } from "@/plan/planTypes";
import { blockMetrics, stageHeight, type BlockMetrics } from "./planLayout";
import { motion } from "./planMotion";
import type { ViewProps } from "./PlanStage";
import { usePlanDrag } from "./usePlanDrag";
import { useSceneBox } from "./useSceneBox";

const ACTIVE = [98, 78, 59] as const;
const IDLE = [31, 23, 15] as const;
const tint = (pct: number) => `color-mix(in srgb, var(--fp-fg) ${pct}%, var(--fp-bg))`;

function Tower({ metrics, levels, colW, active, value }: { metrics: BlockMetrics; levels: number; colW: number; active: boolean; value: number }) {
  const shade = active ? ACTIVE : IDLE;
  const { half, depth, thick } = metrics;
  const L = -half;
  const R = half;
  const groups: React.ReactElement[] = [];
  for (let level = 0; level < levels; level += 1) {
    const z = Math.max(0, Math.min(1, value - level));
    const base = metrics.base(level);
    groups.push(
      <g key={level} data-level={level} style={{ transform: `translate(${colW / 2}px, ${base + (1 - z) * metrics.unit}px)`, opacity: z === 0 ? 0 : Math.min(1, z * 1.7) }}>
        <path d={`M ${L} 0 L 0 ${depth} V ${depth + thick} L ${L} ${thick} Z`} fill={tint(shade[1])} stroke={tint(shade[1])} strokeWidth={1.4} strokeLinejoin="round" />
        <path d={`M 0 ${depth} L ${R} 0 V ${thick} L 0 ${depth + thick} Z`} fill={tint(shade[2])} stroke={tint(shade[2])} strokeWidth={1.4} strokeLinejoin="round" />
        <path d={`M ${L} 0 L 0 ${-depth} L ${R} 0 L 0 ${depth} Z`} fill={tint(shade[0])} stroke={tint(shade[0])} strokeWidth={1.4} strokeLinejoin="round" />
      </g>,
    );
  }
  return <>{groups}</>;
}

/** Blocks in relief: one isometric layer per day, sculpted by dragging a tower up or down. */
export function BlocksView(props: ViewProps) {
  const { model, mobile, labels, scale } = props;
  const schedule = model.schedule as PlanSchedule;
  const towers = schedule.tasks.filter((task) => !task.fixed);
  const H = props.openTrial ? (mobile ? 176 : 235) : stageHeight("blocks", { slots: new Map(), depth: 1, lanes: 1 }, towers.length, mobile);
  const { sceneRef, box } = useSceneBox();
  const gap = mobile ? 0 : 4;
  const colW = towers.length > 0 ? (box.w - gap * (towers.length - 1)) / towers.length : 0;
  const levels = Math.max(scale, ...towers.map((task) => task.days));
  const metrics = blockMetrics(colW, H, levels);
  const [hold, setHold] = useState<{ id: string; value: number } | null>(null);
  const svgRefs = useRef(new Map<string, SVGSVGElement>());
  const painted = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    for (const task of towers) {
      const prev = painted.current.get(task.id);
      painted.current.set(task.id, task.days);
      if (prev === undefined || prev === task.days || hold) continue;
      const svg = svgRefs.current.get(task.id);
      if (!svg) continue;
      const lo = Math.min(prev, task.days);
      const hi = Math.max(prev, task.days);
      svg.querySelectorAll<SVGGElement>("g[data-level]").forEach((group) => {
        const level = Number(group.dataset.level);
        if (level < lo || level >= hi) return;
        const final = group.style.transform;
        const base = metrics.base(level);
        const from = task.days > prev ? `translate(${colW / 2}px, ${base - 12}px)` : final;
        motion(group, [{ opacity: task.days > prev ? 0 : 1, transform: from }, { opacity: task.days > prev ? 1 : 0, transform: final }], 320);
      });
    }
  });

  const drag = usePlanDrag({
    axis: "y",
    onStart: (id) => {
      model.preview({ selected: id });
      return { days: schedule.byId.get(id)?.days ?? 1, unit: metrics.unit };
    },
    onMove: (id, delta, base) => {
      const value = Math.max(1, Math.min(scale, base.days - delta.dy / base.unit));
      setHold({ id, value });
      if (Math.round(value) !== (model.draft?.days[id] ?? base.days)) model.preview({ days: { [id]: value } });
    },
    onEnd: () => {
      setHold(null);
      model.commit();
    },
    onCancel: () => {
      setHold(null);
      model.cancel();
    },
  });

  const keyStep = (task: ScheduledTask, event: React.KeyboardEvent) => {
    const dir = ({ ArrowUp: 1, ArrowRight: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[event.key];
    if (!dir) return;
    event.preventDefault();
    if (dir > 0 ? task.days < scale : task.days > 1) model.setDays(task.id, task.days + dir);
  };

  return (
    <div ref={sceneRef} className="fp-scene fp-blocks" style={{ height: `${H}px`, gridTemplateColumns: `repeat(${Math.max(1, towers.length)}, minmax(0, 1fr))` }} role="group" aria-label={labels.views.blocks}>
      {towers.map((task) => {
        const active = task.id === model.selected;
        const value = hold?.id === task.id ? hold.value : task.days;
        return (
          <button
            key={task.id}
            type="button"
            className="fp-tower"
            aria-pressed={active}
            aria-label={`${task.name}, ${labels.days(task.days)}, ${labels.dragHint}`}
            onClick={(event) => { if (event.detail === 0) model.select(task.id); }}
            onKeyDown={(event) => keyStep(task, event)}
            {...drag.bind(task.id)}
          >
            <svg className="fp-cubes" aria-hidden="true" ref={(el) => { if (el) svgRefs.current.set(task.id, el); else svgRefs.current.delete(task.id); }}>
              {colW > 0 ? <Tower metrics={metrics} levels={levels} colW={colW} active={active} value={value} /> : null}
            </svg>
            <b>{task.name}</b>
            <small>{labels.days(task.days)}</small>
          </button>
        );
      })}
    </div>
  );
}

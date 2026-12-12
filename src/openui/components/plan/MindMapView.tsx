import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { formatRange } from "@/plan/planDates";
import type { PlanSchedule } from "@/plan/planTypes";
import { TaskIcon } from "./planIcons";
import type { ViewProps } from "./PlanStage";
import { useSceneBox } from "./useSceneBox";
import { usePlanIdeas } from "./ideaContext";

/** Mind map: the project at the root, planned tasks as branches and unscheduled ideas as leaves. */
export function MindMapView({ model, labels, lang, mobile }: ViewProps) {
  const schedule = model.schedule as PlanSchedule;
  const ideas = usePlanIdeas();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const { sceneRef, box } = useSceneBox();
  const rows = useMemo(() => schedule.tasks.map((task) => ({
    task,
    leaves: folded.has(task.id) ? [] : ideas.filter((idea) => idea.parent === task.id),
    total: ideas.filter((idea) => idea.parent === task.id).length,
  })), [schedule, ideas, folded]);
  const leafCount = rows.reduce((sum, row) => sum + Math.max(1, row.leaves.length), 0);
  const rowH = mobile ? 46 : 40;
  const H = Math.max(mobile ? 378 : 288, 24 + leafCount * rowH);
  const W = box.w;
  const rootX = mobile ? 0 : 0;
  const taskX = mobile ? Math.round(W * 0.2) : Math.round(W * 0.3);
  const ideaX = mobile ? Math.round(W * 0.56) : Math.round(W * 0.64);
  let cursor = 12;
  const placed = rows.map((row) => {
    const span = Math.max(1, row.leaves.length) * rowH;
    const y = cursor + span / 2;
    const leaves = row.leaves.map((idea, k) => ({ idea, y: cursor + rowH * (k + 0.5) }));
    cursor += span;
    return { ...row, y, leaves };
  });
  const rootY = H / 2;
  const curve = (x1: number, y1: number, x2: number, y2: number) => `M ${x1} ${y1} C ${x1 + (x2 - x1) * 0.5} ${y1} ${x2 - (x2 - x1) * 0.5} ${y2} ${x2} ${y2}`;
  const toggle = (id: string) => setFolded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <div ref={sceneRef} className="fp-scene fp-mind fp-swap-in" style={{ height: `${H}px` }} role="tree" aria-label={labels.views.mindmap}>
      {W > 0 ? (
        <svg className="fp-map" aria-hidden="true">
          {placed.map((row) => <path key={row.task.id} d={curve(rootX + (mobile ? 64 : 150), rootY, taskX, row.y)} className={row.task.id === model.selected ? "fp-route" : undefined} />)}
          {placed.flatMap((row) => row.leaves.map((leaf) => <path key={leaf.idea.id} d={curve(taskX + (mobile ? 110 : 170), row.y, ideaX, leaf.y)} className="fp-idea-link" />))}
        </svg>
      ) : null}
      <div className="fp-mind-root" style={{ transform: `translate3d(${rootX}px, ${rootY - 20}px, 0)` }}>{schedule.tasks.length > 0 ? labels.views.mindmap : ""}</div>
      {placed.map((row) => (
        <div key={row.task.id} role="treeitem" aria-expanded={row.total > 0 ? !folded.has(row.task.id) : undefined} aria-selected={row.task.id === model.selected} className="fp-mind-branch" style={{ transform: `translate3d(${taskX}px, ${row.y - 18}px, 0)` }}>
          <button type="button" className="fp-mind-task" aria-pressed={row.task.id === model.selected} onClick={() => !row.task.fixed && model.select(row.task.id)}>
            <TaskIcon name={row.task.icon} size={15} />
            <b>{row.task.name}</b>
            <small>{formatRange(row.task.start, row.task.end, lang)}</small>
          </button>
          {row.total > 0 ? (
            <button type="button" className="fp-mind-fold" aria-label={`${row.task.name}: ${row.total}`} onClick={() => toggle(row.task.id)}>
              <ChevronRight aria-hidden="true" width={14} height={14} strokeWidth={1.75} style={{ transform: folded.has(row.task.id) ? "none" : "rotate(90deg)" }} />
              {row.total}
            </button>
          ) : null}
        </div>
      ))}
      {placed.flatMap((row) => row.leaves.map((leaf) => (
        <div key={leaf.idea.id} role="treeitem" className="fp-mind-idea" style={{ transform: `translate3d(${ideaX}px, ${leaf.y - 15}px, 0)` }}>
          <input aria-label={leaf.idea.label} defaultValue={leaf.idea.label} onBlur={(event) => leaf.idea.rename(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        </div>
      )))}
    </div>
  );
}

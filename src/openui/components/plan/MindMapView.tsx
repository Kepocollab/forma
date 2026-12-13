import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { durationLabel, formatRange } from "@/plan/planDates";
import type { PlanSchedule } from "@/plan/planTypes";
import { PlanCheckButton } from "./PlanCheckButton";
import type { ViewProps } from "./PlanStage";
import { useSceneBox } from "./useSceneBox";
import { usePlanIdeas } from "./ideaContext";

/** Mind map: the project at the root, checkable task branches and unscheduled ideas as leaves. */
export function MindMapView({ model, title, labels, lang }: ViewProps) {
  const schedule = model.schedule as PlanSchedule;
  const ideas = usePlanIdeas();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const { sceneRef, box } = useSceneBox();
  const rows = useMemo(() => schedule.tasks.map((task) => ({
    task,
    leaves: folded.has(task.id) ? [] : ideas.filter((idea) => idea.parent === task.id),
    total: ideas.filter((idea) => idea.parent === task.id).length,
  })), [schedule, ideas, folded]);
  const W = box.w;
  const narrow = W < 680;
  const spanOf = (count: number) => narrow ? 74 + count * 42 : Math.max(1, count) * 58;
  const extent = rows.reduce((sum, row) => sum + spanOf(row.leaves.length), 0);
  const H = narrow ? 78 + extent : Math.max(276, extent + 28);
  const rootY = narrow ? 32 : H / 2;
  const rootWidth = narrow ? W - 4 : Math.min(196, Math.round(W * 0.21));
  const taskX = narrow ? 32 : Math.round(W * 0.26);
  const ideaX = narrow ? 56 : Math.round(W * 0.72);
  const branchWidth = Math.max(120, (narrow ? W - 8 : ideaX - 34) - taskX);
  let cursor = narrow ? 70 : (H - extent) / 2;
  const placed = rows.map((row) => {
    const span = spanOf(row.leaves.length);
    const y = cursor + (narrow ? 30 : span / 2);
    const leaves = row.leaves.map((idea, k) => ({ idea, y: narrow ? y + 48 + k * 42 : cursor + 58 * (k + 0.5) }));
    cursor += span;
    return { ...row, y, leaves };
  });
  const elbow = (x1: number, y1: number, x2: number, y2: number) =>
    `M ${x1} ${y1} V ${y2 - 12} Q ${x1} ${y2} ${x1 + 12} ${y2} H ${x2}`;
  const curve = (x1: number, y1: number, x2: number, y2: number) =>
    `M ${x1} ${y1} C ${x1 + (x2 - x1) * 0.5} ${y1} ${x2 - (x2 - x1) * 0.5} ${y2} ${x2} ${y2}`;
  const toggle = (id: string) => setFolded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <div ref={sceneRef} className="fp-scene fp-mind fp-swap-in" data-stacked={narrow} style={{ height: H }} role="tree" aria-label={labels.views.mindmap}>
      {W > 0 ? (
        <svg className="fp-map" aria-hidden="true">
          {placed.map((row) => (
            <path
              key={row.task.id}
              d={narrow ? elbow(16, rootY, taskX, row.y) : curve(rootWidth, rootY, taskX, row.y)}
              className={row.task.id === model.selected ? "fp-route" : undefined}
            />
          ))}
          {placed.flatMap((row) => row.leaves.map((leaf) => (
            <path
              key={leaf.idea.id}
              d={narrow ? elbow(taskX + 8, row.y, ideaX, leaf.y) : curve(taskX + branchWidth, row.y, ideaX, leaf.y)}
              className="fp-idea-link"
            />
          )))}
        </svg>
      ) : null}
      <div
        className="fp-mind-root"
        title={title}
        style={{ width: narrow ? undefined : rootWidth, transform: `translate3d(0, ${rootY - 20}px, 0)` }}
      >
        {title || labels.views.mindmap}
      </div>
      {placed.map((row) => {
        const selected = row.task.id === model.selected;
        const done = row.task.status === "done";
        return (
          <div
            key={row.task.id}
            role="treeitem"
            aria-expanded={row.total > 0 ? !folded.has(row.task.id) : undefined}
            aria-selected={selected}
            className="fp-mind-branch"
            data-selected={selected ? "true" : undefined}
            data-done={done ? "true" : undefined}
            style={{ width: branchWidth, transform: `translate3d(${taskX}px, ${row.y - (narrow ? 28 : 22)}px, 0)` }}
          >
            <PlanCheckButton
              task={row.task}
              lang={lang}
              readOnly={model.readOnly}
              onToggle={(next) => model.setStatus(row.task.id, next)}
              className="fp-mind-check"
            />
            <button
              type="button"
              className="fp-mind-task"
              title={row.task.name}
              aria-pressed={selected}
              onClick={() => !row.task.fixed && model.select(row.task.id)}
            >
              <b className="forma-strike-text" data-done={done ? "true" : "false"}>{row.task.name}</b>
              <span className="fp-mind-meta">
                <span className="fp-mind-dur">{row.task.fixed ? labels.milestone : durationLabel(row.task.days, lang)}</span>
                <small>{formatRange(row.task.start, row.task.end, lang)}</small>
              </span>
            </button>
            {row.total > 0 ? (
              <button type="button" className="fp-mind-fold" aria-label={`${row.task.name}: ${row.total}`} onClick={() => toggle(row.task.id)}>
                <ChevronRight aria-hidden="true" width={14} height={14} strokeWidth={1.75} style={{ transform: folded.has(row.task.id) ? "none" : "rotate(90deg)" }} />
                {row.total}
              </button>
            ) : null}
          </div>
        );
      })}
      {placed.flatMap((row) => row.leaves.map((leaf) => (
        <div key={leaf.idea.id} role="treeitem" className="fp-mind-idea" style={{ width: Math.max(120, W - ideaX - 4), transform: `translate3d(${ideaX}px, ${leaf.y - 16}px, 0)` }}>
          <input
            aria-label={leaf.idea.label}
            defaultValue={leaf.idea.label}
            onBlur={(event) => leaf.idea.rename(event.currentTarget.value)}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          />
        </div>
      )))}
    </div>
  );
}

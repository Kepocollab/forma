import "@/styles/adaptiveWorkspace.css";
import { X } from "lucide-react";
import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { clock } from "@/day/clock";
import { taskNotebookRefs, taskTimeBlocks } from "@/entities/dispatcher";
import type { DispatchResult, EntityAction, EntityGraph, TaskEntity } from "@/entities/types";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { CheckGlyph } from "@/openui/components/interactive/CheckGlyph";

export interface AdaptiveTasksProps {
  graph: EntityGraph;
  lang: "fr" | "en";
  dispatch: (action: EntityAction) => DispatchResult;
  onNotify: (message: string, undoable?: boolean) => void;
}

export function AdaptiveTasks({ graph, lang, dispatch, onNotify }: AdaptiveTasksProps) {
  const fr = lang === "fr";
  const wave = useOpticalWave("positive");
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [morphId, setMorphId] = useState<string | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const composerRowRef = useRef<HTMLDivElement | null>(null);

  const doneCount = graph.tasks.filter((t) => t.status === "done").length;

  const commitComposer = () => {
    const title = draft.trim();
    if (!title) return;
    const res = dispatch({ type: "add_task", title, category: "work", estimatedMinutes: 30 });
    const created = res.graph.tasks[res.graph.tasks.length - 1];
    if (created) setMorphId(created.id);
    setDraft("");
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!reduced && typeof composerRowRef.current?.animate === "function") {
      composerRowRef.current.animate(
        [{ transform: "translate3d(0, -28px, 0)" }, { transform: "translate3d(0, 0, 0)" }],
        { duration: 220, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
      );
    }
    requestAnimationFrame(() => composerInputRef.current?.focus({ preventScroll: true }));
  };

  const startRename = (task: TaskEntity) => {
    setConfirmDeleteId(null);
    setEditingId(task.id);
    setEditValue(task.title);
  };

  const commitRename = (task: TaskEntity) => {
    const next = editValue.trim();
    setEditingId(null);
    if (next && next !== task.title) dispatch({ type: "update_task", taskId: task.id, title: next });
  };

  const unscheduleTask = (task: TaskEntity) => {
    const blocks = taskTimeBlocks(graph, task.id);
    for (const blk of blocks) dispatch({ type: "remove_time_block", blockId: blk.id });
    if (blocks.length > 0) onNotify(fr ? `« ${task.title} » déplanifiée` : `Unscheduled "${task.title}"`, true);
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>, task: TaskEntity) => {
    if (editingId === task.id || confirmDeleteId === task.id) { event.preventDefault(); return; }
    event.dataTransfer.setData("application/x-forma-entity", JSON.stringify({ kind: "task", id: task.id }));
    event.dataTransfer.setData("text/plain", task.title);
    event.dataTransfer.effectAllowed = "copyMove";
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); commitComposer(); }
    else if (event.key === "Escape") setDraft("");
  };

  return (
    <section className="ad-panel tasks-card" data-testid="adaptive-tasks" aria-label={fr ? "Tâches" : "Tasks"}>
      <header className="ad-head">
        <h2 className="ad-title">{fr ? "Tâches" : "Tasks"}</h2>
        {graph.tasks.length > 0 && <span className="ad-meta tabular-nums">{doneCount}/{graph.tasks.length}</span>}
      </header>

      <div className="ad-task-list">
        {graph.tasks.map((task) => {
          const done = task.status === "done";
          const blocks = taskTimeBlocks(graph, task.id);
          const nbRefs = taskNotebookRefs(graph, task.id);
          const isEditing = editingId === task.id;
          const isConfirming = confirmDeleteId === task.id;
          const firstBlock = blocks[0];

          return (
            <div key={task.id} className="ad-task-row forma-wave-row" data-entity-task={task.id} data-done={done}
              draggable={!isEditing && !isConfirming} onDragStart={(e) => handleDragStart(e, task)}>
              <button type="button" role="checkbox" aria-checked={done}
                aria-label={fr ? `Terminer ${task.title}` : `Complete ${task.title}`}
                className={`ad-task-check forma-wave-host ${morphId === task.id ? "ad-task-dot-in" : ""}`}
                onPointerDown={wave.onPointerDown}
                onClick={(e) => { dispatch({ type: "toggle_task", taskId: task.id }); if (!done) wave.trigger(e); }}>
                <CheckGlyph checked={done} shape="circle" />
              </button>

              <div className="ad-task-main">
                {isEditing ? (
                  <input type="text" className="ad-task-title-edit" aria-label={fr ? "Renommer la tâche" : "Rename task"}
                    value={editValue} autoFocus onChange={(e) => setEditValue(e.target.value)} onBlur={() => commitRename(task)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); commitRename(task); }
                      else if (e.key === "Escape") setEditingId(null);
                    }} />
                ) : (
                  <button type="button" className="ad-task-title-btn" title={task.title}
                    onClick={() => startRename(task)} onDoubleClick={() => startRename(task)}>
                    <span className="ad-strike" data-done={done}>{task.title}</span>
                  </button>
                )}

                {(firstBlock || nbRefs.length > 0) && (
                  <div className="ad-task-pills">
                    {firstBlock && (
                      <button
                        type="button"
                        className="ad-pill ad-pill-sched tabular-nums"
                        data-linked="true"
                        title={fr ? "Déplanifier" : "Unschedule"}
                        aria-label={fr ? `Déplanifier ${task.title} (${clock(firstBlock.startMin)})` : `Unschedule ${task.title} (${clock(firstBlock.startMin)})`}
                        onClick={() => unscheduleTask(task)}
                      >
                        <span>{clock(firstBlock.startMin)}</span>
                        <X size={11} className="ad-pill-x" aria-hidden="true" />
                      </button>
                    )}
                    {nbRefs.length > 0 && (
                      <span className="ad-pill ad-pill-quiet">{fr ? "Carnet" : "Notebook"}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="ad-task-acts">
                {isConfirming ? (
                  <>
                    <button type="button" className="ad-task-del-confirm" data-testid={`confirm-delete-task-${task.id}`}
                      onClick={() => {
                        dispatch({ type: "delete_task", taskId: task.id, confirmed: true });
                        setConfirmDeleteId(null);
                        onNotify(fr ? "Tâche supprimée partout" : "Task deleted everywhere", true);
                      }}>
                      {fr ? "Supprimer partout ?" : "Delete everywhere?"}
                    </button>
                    <button type="button" className="ad-icon-btn" aria-label={fr ? "Annuler" : "Cancel"}
                      onClick={() => setConfirmDeleteId(null)}>
                      <X size={14} aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <button type="button" className="ad-icon-btn"
                    aria-label={fr ? `Supprimer ${task.title}` : `Delete ${task.title}`}
                    onClick={() => setConfirmDeleteId(task.id)}>
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        <div ref={composerRowRef} className="ad-composer">
          <span className="ad-black-dot" aria-hidden="true" />
          <input ref={composerInputRef} type="text" className="ad-composer-input" data-testid="adaptive-task-composer"
            aria-label={fr ? "Nouvelle tâche" : "New task"} placeholder={fr ? "Écrire une tâche…" : "Write a task…"}
            value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={handleComposerKeyDown} />
        </div>
      </div>
    </section>
  );
}

import { CalendarDays, Pencil, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { formatDay } from "@/plan/planDates";
import type { ManualPlan, ManualProject as Project } from "@/plan/manualProject";
import { ManualProjectForm, readProjectDraft, type EditMode } from "./ManualProjectForm";
import { useFormaHost } from "@/openui/hostContext";
import { planLabels } from "./planLabels";

// The OpenUI schema is also loaded by the prompt compiler in Node, without a CSS loader.
if (typeof document !== "undefined") void import("@/styles/projectEdit.css");

interface Props {
  plan: ManualPlan;
  commit?: (next: Project) => boolean;
  children: ReactNode;
}

/** Only the dedicated blank-project program receives these controls. Generated plans keep their stage. */
export function ManualProject({ plan, commit, children }: Props) {
  const { title, start, tasks, lang } = plan;
  const fr = lang === "fr";
  const empty = !tasks.length;
  const host = useFormaHost();
  const owner = host?.workspaceId ?? "";
  const [mode, setMode] = useState<EditMode | null>(() => empty ? "add" : readProjectDraft(owner)?.mode ?? null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const editing = Boolean(commit && mode);
  const open = (next: EditMode, button: HTMLButtonElement) => {
    trigger.current = button;
    setMode(next);
  };
  useLayoutEffect(() => {
    if (mode || !trigger.current) return;
    trigger.current.focus({ preventScroll: true });
    trigger.current = null;
  }, [mode]);
  const labels = planLabels(lang);
  const heading = (
    <span className="fp-project-heading">
      {commit ? <CalendarDays size={15} aria-hidden /> : <strong>{title}</strong>}
      <span>{fr ? "Début le" : "Starts"} {formatDay(start, lang)} {start.slice(0, 4)}</span>
    </span>
  );

  return (
    <div className="fp-project" data-empty={empty} data-editing={editing}>
      <div className="fp-project-tools" hidden={editing}>
        {commit ? (
          <>
            <button type="button" className="fp-project-meta" onClick={(event) => open("project", event.currentTarget)}
              aria-label={fr ? "Modifier le nom et la date de début" : "Edit project name and start date"}>
              {heading}
            </button>
            <div className="fp-project-actions">
              <button type="button" onClick={(event) => open("edit", event.currentTarget)}>
                <Pencil size={15} strokeWidth={1.75} aria-hidden="true" />{fr ? "Modifier" : "Edit"}
              </button>
              <button type="button" className="fp-project-cta" onClick={(event) => open("add", event.currentTarget)}>
                <Plus size={16} aria-hidden="true" />{fr ? "Ajouter une tâche" : "Add task"}
              </button>
            </div>
          </>
        ) : heading}
      </div>
      {commit && mode ? (
        <ManualProjectForm plan={plan} mode={mode} commit={commit} cancel={() => setMode(null)} />
      ) : null}
      {!commit && empty ? <p className="fp-project-blank">{fr ? "Aucune tâche" : "No tasks"}</p> : null}
      {!commit && !empty ? (
        <ol className="fp-sr">
          {tasks.map((task) => (
            <li key={task.id}>{task.name}, {labels.days(task.days)}, {labels.lanes[task.status]}</li>
          ))}
        </ol>
      ) : null}
      {children ? <div inert={editing || (!commit && !host?.readOnly)}>{children}</div> : null}
    </div>
  );
}

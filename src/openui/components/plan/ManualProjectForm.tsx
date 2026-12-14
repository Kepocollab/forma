import { Check, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AtelierSelect } from "@/components/studio/AtelierSelect";
import { projectDraft } from "@/engine/formDrafts";
import { useFormaHost } from "@/openui/hostContext";
import { readTabDraft, setTabDraft } from "@/engine/tabDraft";
import {
  defaultProjectTitle, editManualProject, eligibleParents, projectEditTiming,
  type ManualPlan, type ManualProject, type ProjectEdit,
} from "@/plan/manualProject";
import { formatDay, formatRange } from "@/plan/planDates";
import { MAX_TASK_DAYS } from "@/plan/planSchedule";
import { TASK_STATUSES, isTaskStatus, type PlanTaskSpec } from "@/plan/planTypes";
import { planLabels } from "./planLabels";
import { ProjectStart } from "./ProjectStart";

export type EditMode = "add" | "edit" | "project";
interface Props {
  plan: ManualPlan;
  mode: EditMode;
  commit: (next: ManualProject) => boolean;
  cancel: () => void;
}

function fields(task?: PlanTaskSpec) {
  return {
    id: task?.id, name: task?.name ?? "", duration: String(task?.days ?? 1),
    status: task?.status ?? "todo", after: task?.after ?? [], fixed: task?.fixed ?? false,
  };
}

export function readProjectDraft(id: string) {
  return readTabDraft(id, "project", projectDraft);
}

export function ManualProjectForm({ plan, mode, commit, cancel: close }: Props) {
  const owner = useFormaHost()?.workspaceId ?? "";
  const [stored] = useState(() => readProjectDraft(owner));
  const draft = stored?.mode === mode ? stored : undefined;
  const discard = () => setTabDraft(owner, "project", null);
  const cancel = () => { discard(); close(); };
  const { lang, tasks } = plan;
  const fr = lang === "fr";
  const empty = !tasks.length;
  const project = mode === "project" || empty;
  const defaultTitle = defaultProjectTitle(lang);
  const titleValue = plan.title === defaultTitle ? "" : plan.title;
  const [title, setTitle] = useState(draft?.title ?? titleValue);
  const [start, setStart] = useState(draft?.start ?? plan.start);
  const initial = fields(mode === "edit" ? tasks.find((t) => t.id === plan.selected) ?? tasks[0] : undefined);
  const [task, setTask] = useState(() => draft ? { ...draft.task, id: draft.task.id } : initial);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const lastTitle = useRef(titleValue);
  useEffect(() => {
    if (lastTitle.current !== titleValue) setTitle(titleValue);
    lastTitle.current = titleValue;
  }, [titleValue]);
  const dirty = title !== titleValue || start !== plan.start || JSON.stringify(initial) !== JSON.stringify(task);
  useEffect(() => {
    setTabDraft(owner, "project", dirty ? { mode, title, start, task } : null);
  }, [owner, mode, start, task, title, dirty]);
  useEffect(() => {
    if (empty && !window.matchMedia?.("(pointer:fine)").matches) return;
    const input = mode === "project" || (empty && !titleValue) ? projectInput.current : nameInput.current;
    input?.focus({ preventScroll: true });
    input?.select();
  }, [empty, mode]);

  const labels = planLabels(lang);
  const changed = title.trim() !== titleValue || start !== plan.start;
  const metadataOnly = mode === "project" || (empty && changed && !task.name.trim());
  const parents = eligibleParents(tasks, task.id ?? "");
  const current = { ...plan, title: project ? title : plan.title, start };
  const change = metadataOnly ? undefined : {
    id: task.id, name: task.name, after: task.after, days: Number(task.duration), status: task.status,
  };
  const timing = projectEditTiming(current, confirm && task.id ? { remove: task.id } : change);
  const save = (edit?: ProjectEdit) => {
    const next = editManualProject(current, edit);
    if (!next) {
      setError(fr ? "Vérifiez la date, la durée et les dépendances." : "Check the date, duration and dependencies.");
    } else if (!commit(next)) {
      setError(fr ? "Enregistrement impossible. Réessayez." : "Could not save. Try again.");
    } else discard();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (confirm) return;
    if (metadataOnly) return save();
    if (!task.name.trim()) {
      nameInput.current?.focus();
      setError(fr ? "Nommez la tâche." : "Enter a task name.");
      return;
    }
    save(change);
  };
  const isAdding = mode === "add" && !metadataOnly;
  const titleLabel = fr ? "Nom du projet" : "Project name";
  const taskLabel = empty ? (fr ? "Première tâche" : "First task") : (fr ? "Nom de la tâche" : "Task name");
  const affected = tasks.filter((item) => item.after.includes(task.id ?? ""));
  const original = tasks.find((item) => item.id === task.id);
  const toggle = (id: string, checked: boolean) => {
    setTask({ ...task, after: checked ? [...task.after, id] : task.after.filter((key) => key !== id) });
  };

  return (
    <form className="fp-project-form" onSubmit={submit} onChange={() => setError("")}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || empty) return;
        event.preventDefault();
        event.stopPropagation();
        if (confirm) setConfirm(false);
        else cancel();
      }}>
      {project ? (
        <>
          <input ref={projectInput} name="title" type="text" className="fp-project-name" autoComplete="off"
            value={title} aria-label={titleLabel} placeholder={titleLabel} onChange={(event) => setTitle(event.target.value)} />
          <ProjectStart lang={lang} value={start} onChange={setStart} />
        </>
      ) : null}
      {mode === "edit" ? (
        <label className="fp-project-picker">
          <span>{fr ? "Tâche à modifier" : "Task to edit"}</span>
          <AtelierSelect
            value={task.id ?? ""}
            disabled={confirm}
            ariaLabel={fr ? "Tâche à modifier" : "Task to edit"}
            className="fp-select"
            options={tasks.map((item, index) => ({ value: item.id, label: `${index + 1}. ${item.name}` }))}
            onChange={(next) => setTask(fields(tasks.find((item) => item.id === next)))}
          />
        </label>
      ) : null}
      {mode !== "project" && !confirm ? (
        <>
          <div className="fp-project-fields">
            <label>
              {taskLabel}
              <input ref={nameInput} name="task" type="text" autoComplete="off" required={!metadataOnly}
                value={task.name} placeholder={fr ? "Que faut-il faire ?" : "What needs doing?"}
                onChange={(event) => setTask({ ...task, name: event.target.value })} />
            </label>
            <label>
              {fr ? "Durée (jours)" : "Days"}
              <input type="number" name="days" required={!metadataOnly} min={1} max={MAX_TASK_DAYS} step={1}
                disabled={task.fixed} value={task.duration} inputMode="numeric"
                onChange={(event) => setTask({ ...task, duration: event.target.value })} />
            </label>
            <label>
              {fr ? "Statut" : "Status"}
              <AtelierSelect
                value={task.status}
                ariaLabel={fr ? "Statut de la tâche" : "Task status"}
                className="fp-select"
                options={TASK_STATUSES.map((status) => ({ value: status, label: labels.lanes[status] }))}
                onChange={(next) => {
                  if (isTaskStatus(next)) setTask({ ...task, status: next });
                }}
              />
            </label>
          </div>
          {parents.length ? (
            <fieldset className="fp-project-parents">
              <legend>{fr ? "Dépend de" : "Depends on"}</legend>
              <div>
                {parents.map((item) => (
                  <label key={item.id}>
                    <input type="checkbox" checked={task.after.includes(item.id)} onChange={(event) => toggle(item.id, event.target.checked)} />
                    {item.name}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
        </>
      ) : null}
      {confirm && original ? (
        <p role="alert">
          {fr ? `Retirer « ${original.name} » ?` : `Remove “${original.name}”?`}
          {affected.length ? (fr ? " Dépendance retirée pour " : " Dependency removed for ") + affected.map((item) => item.name).join(", ") + "." : ""}
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <div className="fp-project-actions">
        <output className="fp-project-timing" aria-live="polite">
          {timing ? (
            <span key={timing.start + timing.end + timing.release}>
              {timing.end !== timing.release ? <span>{formatRange(timing.start, timing.end, lang)} · </span> : null}
              {fr ? "Fin du projet le" : "Project ends"} {formatDay(timing.release, lang)}
            </span>
          ) : null}
        </output>
        {original && !confirm ? (
          <button type="button" className="fp-project-remove" onClick={() => setConfirm(true)}>
            <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />{fr ? "Retirer" : "Remove"}
          </button>
        ) : null}
        {!empty ? (
          <button type="button" onClick={() => confirm ? setConfirm(false) : cancel()}>
            {fr ? "Annuler" : "Cancel"}
          </button>
        ) : null}
        {confirm && original ? (
          <button className="fp-project-cta" type="button" onClick={() => save({ remove: original.id })}>
            {fr ? "Confirmer le retrait" : "Confirm removal"}
          </button>
        ) : (
          <button className="fp-project-cta" type="submit">
            {isAdding ? <Plus size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
            {isAdding ? (fr ? "Ajouter" : "Add") : (fr ? "Enregistrer" : "Save")}
          </button>
        )}
      </div>
    </form>
  );
}

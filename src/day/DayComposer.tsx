import { Plus } from "lucide-react";
import { useRef, type FormEvent } from "react";
import type { DayTask } from "./schedule";
import { proposedTask } from "./taskInput";

interface Props {
  fr: boolean;
  empty: boolean;
  draft?: DayTask;
  onDraft: (draft: DayTask) => void;
  onAdd: (task: DayTask) => void;
}

/** One persistent input, also usable entirely with the keyboard. */
export function DayComposer({ fr, empty, draft = { label: "", minutes: 30 }, onDraft, onAdd }: Props) {
  const name = useRef<HTMLInputElement>(null);
  const duration = useRef<HTMLInputElement>(null);
  const proposed = proposedTask(draft);
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proposed.label) return name.current?.focus();
    if (!proposed.minutes) return duration.current?.focus();
    onAdd(proposed);
    name.current?.focus();
  }
  const action = fr ? "Ajouter une tâche" : "Add a task";
  return (
    <form className="dy-composer" onSubmit={add} aria-label={action} data-first={empty}>
      <input type="text" className="dy-new" data-testid="day-add-name" ref={name} autoFocus={empty}
        autoComplete="off" maxLength={100} aria-label={fr ? "Nouvelle tâche" : "New task"}
        value={draft.label} onChange={(event) => onDraft({ ...draft, label: event.target.value })}
        placeholder={empty ? (fr ? "Ta première tâche" : "Your first task") : (fr ? "Nouvelle tâche" : "New task")} />
      <label className="dy-minutes">
        <input type="number" inputMode="numeric" min={1} max={1440} data-testid="day-add-minutes" ref={duration}
          aria-label={fr ? "Durée en minutes" : "Duration in minutes"} aria-invalid={!proposed.minutes}
          value={proposed.minutes ?? ""} placeholder="?" onFocus={(event) => event.target.select()} onChange={(e) => {
            const value = e.target.valueAsNumber;
            if (!e.target.value) onDraft({ ...proposed, minutes: null });
            else if (Number.isInteger(value) && value >= 1 && value <= 1440) onDraft({ ...proposed, minutes: value });
          }} />
        min
      </label>
      <button className="forma-press" data-testid="day-add-task" type="submit" aria-label={action}>
        <Plus size={16} aria-hidden="true" /><span>{fr ? "Ajouter" : "Add"}</span>
      </button>
    </form>
  );
}

import { useLayoutEffect, useRef, useState } from "react";

interface EntryProps {
  name: string;
  days: number;
  label: string;
  limit: number;
  fr: boolean;
  onCommit: (n: number) => void;
}

/** Type a precise duration without introducing another control or intermediate schedule. */
export function DurationEntry({ name, days, label, limit, fr, onCommit }: EntryProps) {
  const [editing, setEditing] = useState(false);
  const target = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const restore = useRef(false);
  const action = fr ? "Modifier la durée" : "Edit duration";
  const units = fr ? "jours" : "days";

  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    } else if (restore.current) {
      target.current?.focus({ preventScroll: true });
      restore.current = false;
    }
  }, [editing]);

  if (!editing) {
    return <button ref={target} type="button" className="fp-duration fp-days-entry" data-testid="plan-enter-days"
      aria-label={action + " · " + name + " : " + label} aria-live="polite" onClick={() => setEditing(true)}>
      {label}
    </button>;
  }

  function finish(field: HTMLInputElement, save: boolean, returnFocus: boolean) {
    if (restore.current) return; // A key press may also cause blur when the input unmounts.
    if (save && !field.validity.valid && returnFocus) {
      field.reportValidity();
      return;
    }
    restore.current = returnFocus;
    if (save && field.validity.valid && days !== field.valueAsNumber) onCommit(field.valueAsNumber);
    setEditing(false);
  }

  return <input ref={input} className="fp-duration fp-days-entry" type="number" inputMode="numeric"
    min={1} max={limit} step={1} required defaultValue={days} enterKeyHint="done"
    aria-label={name + " · " + units + " (1–" + limit + ")"}
    onBlur={event => finish(event.currentTarget, true, false)}
    onKeyDown={event => {
      if (event.key !== "Escape" && event.key !== "Enter") return;
      event.stopPropagation();
      event.preventDefault();
      finish(event.currentTarget, event.key === "Enter", true);
    }} />;
}

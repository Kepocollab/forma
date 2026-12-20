/* Inline add step composer & quiet utility footer for MorningRoutine. */
import "@/styles/outils-bill-edit.css";
import { useRef, useState, type FormEvent } from "react";
import { clamp, shake } from "../cadre/outilKit";
import { ROUTINE_MIN_DUR } from "./tempsLogic";

interface RoutineFooterProps {
  readonly fr: boolean;
  readonly onAdd: (name: string, dur: number) => void;
  readonly onReset: () => void;
}

export function RoutineFooter({ fr, onAdd, onReset }: RoutineFooterProps) {
  const [name, setName] = useState("");
  const [minutes, setMinutes] = useState("10");
  const nameRef = useRef<HTMLInputElement | null>(null);
  const minutesBeforeEditRef = useRef("10");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim().slice(0, 28);
    if (!cleanName) { shake(nameRef.current); return; }
    const rawMin = Number(minutes.replace(/[^\d]/g, ""));
    const dur = clamp(Number.isFinite(rawMin) && rawMin > 0 ? Math.round(rawMin) : ROUTINE_MIN_DUR, ROUTINE_MIN_DUR, 90);
    onAdd(cleanName, dur);
    setName("");
    setMinutes("10");
    minutesBeforeEditRef.current = "10";
    nameRef.current?.focus();
  };

  return (
    <>
      <form className="outil-inline-add" data-no-drag="" data-testid="routine-add-form" onSubmit={submit}>
        <input
          ref={nameRef}
          type="text"
          className="outil-inline-in"
          value={name}
          maxLength={28}
          placeholder={fr ? "Ajouter une étape…" : "Add step…"}
          aria-label={fr ? "Nom de l'étape" : "Step name"}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setName(""); e.currentTarget.blur(); } }}
        />
        <input
          type="text"
          inputMode="numeric"
          className="num outil-inline-in outil-inline-num"
          value={minutes}
          maxLength={2}
          aria-label={fr ? "Durée en minutes" : "Duration in minutes"}
          onFocus={() => { minutesBeforeEditRef.current = minutes; }}
          onChange={(e) => setMinutes(e.target.value.replace(/[^\d]/g, ""))}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setMinutes(minutesBeforeEditRef.current); e.currentTarget.blur(); } }}
        />
        <span className="rt-inline-unit" aria-hidden="true">min</span>
        <button type="submit" className="outil-inline-btn" aria-label={fr ? "Ajouter" : "Add"}>+</button>
      </form>
      <div className="outil-util-foot" data-no-drag="">
        <button type="button" className="outil-util-btn" data-testid="routine-reset" onClick={onReset}>
          {fr ? "Réinitialiser" : "Reset"}
        </button>
      </div>
    </>
  );
}

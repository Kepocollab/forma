import { useEffect, useRef, useState, type FormEvent } from "react";
import { matrixLabels, type MatrixLanguage } from "./matrixLabels";
import type { WeightedCriterion } from "./weightedContext";
import { focusNextFrame, MATRIX_FIELD_CLS, MatrixErrorAlert } from "./WeightedCriterionControls";

export interface CandidateScoreEditorProps {
  open: boolean;
  candidateName: string;
  criteria: readonly WeightedCriterion[];
  scores: readonly number[];
  lang: MatrixLanguage;
  onSave: (next: number[]) => void;
  onClose: () => void;
}

/** Smooth `0fr <-> 1fr` inline 0–100 score editor for any MatrixCandidate row. */
export function CandidateScoreEditor({ open, candidateName, criteria, scores, lang, onSave, onClose }: CandidateScoreEditorProps) {
  const [drafts, setDrafts] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLInputElement | null>(null);
  const prevOpenRef = useRef(false);
  const scoresRef = useRef(scores);
  scoresRef.current = scores;
  const fr = lang === "fr", labels = matrixLabels[lang];

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!open) return;
    if (justOpened) {
      setDrafts(criteria.map((_, i) => (scoresRef.current[i] !== undefined ? String(scoresRef.current[i]) : "50")));
      setError(null);
      return focusNextFrame(firstRef.current);
    }
    setDrafts((prev) => criteria.map((_, i) => prev[i] ?? (scoresRef.current[i] !== undefined ? String(scoresRef.current[i]) : "50")));
  }, [open, criteria]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed: number[] = [];
    for (let i = 0; i < criteria.length; i += 1) {
      const raw = (drafts[i] ?? "").trim(), n = Number(raw);
      if (raw === "" || !Number.isInteger(n) || n < 0 || n > 100) {
        setError(fr ? "Les notes doivent être des entiers entre 0 et 100." : "Scores must be whole numbers from 0 to 100.");
        return;
      }
      parsed.push(n);
    }
    onSave(parsed);
    onClose();
  };

  return (
    <div className="forma-liquid-expand" data-open={open ? "true" : "false"} aria-hidden={!open} inert={!open}>
      <div className="forma-liquid-inner">
        <form noValidate onSubmit={submit} aria-label={fr ? `Notes de ${candidateName}` : `${candidateName} scores`}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }} className="matrix-score-editor">
          <div className="flex flex-wrap gap-2">
            {criteria.map((c, idx) => (
              <label key={c.id} className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                <span className="min-w-0 [overflow-wrap:anywhere] text-[12px] text-[var(--fg-muted)]">{c.label}</span>
                <input ref={idx === 0 ? firstRef : undefined} type="number" min={0} max={100} step={1} value={drafts[idx] ?? ""} placeholder="50"
                  aria-label={labels.note(c.label)} onChange={(e) => { const v = e.currentTarget.value; setDrafts((p) => criteria.map((_, j) => (j === idx ? v : p[j] ?? ""))); if (error) setError(null); }}
                  className={`${MATRIX_FIELD_CLS} w-[4.2rem] text-right tabular-nums`} />
              </label>
            ))}
          </div>
          <div className="flex flex-col">
            <MatrixErrorAlert error={error} spacing="pb-2.5" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="forma-press forma-focus-glow min-h-11 rounded-lg px-3 text-sm font-medium text-[var(--fg-muted)] [@media(hover:hover)]:hover:text-[var(--fg)]">{fr ? "Annuler" : "Cancel"}</button>
              <button type="submit" className="forma-press forma-focus-glow min-h-11 rounded-xl bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)]">{fr ? "Enregistrer" : "Save"}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

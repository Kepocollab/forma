import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Pencil, X } from "lucide-react";
import { hasScores, useWeightedMatrix, weightedScore, type WeightedCandidate } from "./weightedContext";
import { matrixLabels } from "./matrixLabels";
import { contributionParts, tiedIds } from "./matrixTipping";
import { focusNextFrame, MATRIX_FIELD_CLS, MatrixErrorAlert } from "./WeightedCriterionControls";
import { validateOptionInput } from "./WeightedAddForm";
import { CandidateRowBody, computeLeadDelta, isGenericMeta, isLeaderTag, rankLabel } from "./MatrixRows";
import { useDeferredRemove } from "./interactiveMotion";

/** User-added option row: identical layout to MatrixCandidate, with smooth inline edit and remove. */
export function CustomCandidateRow({ candidate }: { candidate: WeightedCandidate }) {
  const ctx = useWeightedMatrix();
  const wave = useOpticalWave("signal");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(candidate.name);
  const [meta, setMeta] = useState(candidate.meta);
  const [scores, setScores] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const editBtnRef = useRef<HTMLButtonElement | null>(null);
  const restoreEditFocus = useRef(false);
  const removeAnim = useDeferredRemove(() => ctx?.removeCustomCandidate(candidate.id), 220);

  const closeEdit = useCallback(() => {
    restoreEditFocus.current = true;
    setEditing(false);
  }, []);

  useEffect(() => (editing ? focusNextFrame(nameInputRef.current) : undefined), [editing]);
  useLayoutEffect(() => {
    if (!editing && restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editBtnRef.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  if (!ctx) return null;
  const lang = ctx.lang, fr = lang === "fr", labels = matrixLabels[lang];
  const selected = ctx.selected === candidate.id, leader = ctx.leader?.id === candidate.id;
  const rank = ctx.rankedIds.indexOf(candidate.id) + 1;
  const weights = ctx.previewWeights ?? ctx.normalizedWeights;
  const scored = hasScores(candidate.scores, ctx.criteria.length);
  const score = scored ? weightedScore(candidate.scores, weights) : null;
  const parts = scored ? contributionParts(candidate.scores, weights) : [];
  const tied = tiedIds(ctx.ranked, weights).has(candidate.id);
  const leadDelta = computeLeadDelta(ctx, candidate.id, score, rank);
  const metaText = isGenericMeta(candidate.meta) ? "" : candidate.meta.trim();
  const tagText = candidate.tag?.trim() ?? "";
  const badge = !leader && tagText.length > 0 && !isLeaderTag(tagText) ? tagText : null;
  const ariaLabel = [candidate.name, metaText, leader && leadDelta !== 0 ? labels.recommended : rank > 0 ? rankLabel(rank) : "", selected ? labels.myPick : "", tied ? labels.tiedRow : "", badge ?? labels.personal, score === null ? labels.unranked : labels.score(score)].filter(Boolean).join(", ");
  const order = rank > 0 ? rank - 1 : ctx.candidates.length;
  const startEdit = () => {
    setName(candidate.name);
    setMeta(candidate.meta);
    setScores(ctx.criteria.map((_, i) => (candidate.scores[i] !== undefined ? String(candidate.scores[i]) : "")));
    setError(null);
    setEditing(true);
  };
  const saveEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const res = validateOptionInput(name, ctx.criteria.map((_, i) => (scores[i] ?? "").trim()), lang);
    if (!res.ok) { setError(res.error); return; }
    ctx.updateCustomCandidate({ ...candidate, name: res.name, meta: meta.trim(), scores: res.scores, isCustom: true });
    closeEdit();
  };

  return (
    <div data-candidate-id={candidate.id} data-open={!removeAnim.closing ? "true" : "false"} data-closing={removeAnim.closing ? "true" : undefined}
      aria-hidden={removeAnim.closing || undefined} inert={removeAnim.closing || undefined} style={{ order }}
      className="forma-liquid-expand matrix-custom-enter">
      <div className="forma-liquid-inner">
        <div className={`forma-row-hover relative flex w-full min-w-0 flex-col transition-colors duration-[180ms] ${selected || editing ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] [@media(hover:hover)]:hover:bg-[var(--surface-hover)]"}`}>
      <div className="forma-liquid-expand" data-open={!editing ? "true" : "false"} aria-hidden={editing} inert={editing}>
        <div className="forma-liquid-inner">
          <div className="flex w-full min-w-0 items-center">
            <button type="button" aria-label={ariaLabel} aria-pressed={selected}
              onPointerDown={wave.onPointerDown}
              onClick={event => { if (!selected) wave.trigger(event); ctx.select(candidate.id); }}
              className="forma-wave-row forma-focus-glow relative flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 py-2.5 pl-3 pr-1 text-left @max-[17rem]:grid @max-[17rem]:grid-cols-[minmax(0,1fr)_auto] transition-colors duration-[180ms] active:bg-[var(--surface-hover)]">
              <CandidateRowBody name={candidate.name} rank={rank} score={score} leadDelta={leadDelta} parts={parts}
                meta={metaText} badge={badge} tied={tied} selected={selected} activeCriterion={ctx.hoveredCriterionIndex} lang={lang} />
            </button>
            <div className="flex shrink-0 items-center justify-end pr-0.5">
              <button ref={editBtnRef} type="button" aria-expanded={editing} aria-label={fr ? `Modifier ${candidate.name}` : `Edit ${candidate.name}`}
                onClick={e => { e.stopPropagation(); startEdit(); }}
                className="forma-press forma-focus-glow flex size-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-muted)] transition-colors duration-150 [@media(hover:hover)]:hover:bg-[var(--surface-hover)] [@media(hover:hover)]:hover:text-[var(--fg)]">
                <Pencil aria-hidden="true" className="size-3.5" strokeWidth={2} />
              </button>
              <button type="button" disabled={removeAnim.closing} aria-label={labels.remove(candidate.name)} onClick={e => { e.stopPropagation(); removeAnim.trigger(); }}
                className="forma-press forma-focus-glow flex size-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-muted)] transition-colors duration-150 [@media(hover:hover)]:hover:bg-[var(--surface-hover)] [@media(hover:hover)]:hover:text-[var(--fg)]">
                <X aria-hidden="true" className="size-4" strokeWidth={2} />
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="forma-liquid-expand" data-open={editing ? "true" : "false"} aria-hidden={!editing} inert={!editing}>
        <div className="forma-liquid-inner">
          <form noValidate onSubmit={saveEdit} aria-label={fr ? `Modifier ${candidate.name}` : `Edit ${candidate.name}`}
            onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeEdit(); } }}
            className="flex flex-col gap-2 bg-[var(--surface-alt)] p-3">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
              <input ref={nameInputRef} value={name} aria-label={labels.name} placeholder={fr ? "Nom" : "Name"} className={MATRIX_FIELD_CLS}
                onChange={e => { setName(e.currentTarget.value); if (error) setError(null); }} />
              <input value={meta} aria-label={labels.context} placeholder={fr ? "Détail (facultatif)" : "Price or context (optional)"} className={MATRIX_FIELD_CLS}
                onChange={e => setMeta(e.currentTarget.value)} />
            </div>
            {ctx.criteria.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {ctx.criteria.map((c, idx) => (
                  <label key={c.id} className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                    <span className="min-w-0 [overflow-wrap:anywhere] text-[12px] text-[var(--fg-muted)]">{c.label}</span>
                    <input type="number" min={0} max={100} step={1} value={scores[idx] ?? ""} placeholder="—" aria-label={labels.note(c.label)}
                      onChange={e => { const v = e.currentTarget.value; setScores(prev => ctx.criteria.map((_, j) => (j === idx ? v : prev[j] ?? ""))); if (error) setError(null); }}
                      className={`${MATRIX_FIELD_CLS} w-[4.2rem] text-right tabular-nums`} />
                  </label>
                ))}
              </div>
            )}
            <div className="flex flex-col">
              <MatrixErrorAlert error={error} />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={closeEdit} className="forma-press forma-focus-glow min-h-11 rounded-lg px-3 text-sm font-medium text-[var(--fg-muted)] [@media(hover:hover)]:hover:text-[var(--fg)]">{fr ? "Annuler" : "Cancel"}</button>
                <button type="submit" className="forma-press forma-focus-glow min-h-11 rounded-xl bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)]">{fr ? "Enregistrer" : "Save"}</button>
              </div>
            </div>
          </form>
        </div>
      </div>
        </div>
      </div>
    </div>
  );
}

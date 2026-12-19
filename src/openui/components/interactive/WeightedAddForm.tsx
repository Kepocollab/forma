import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useWeightedMatrix } from "./weightedContext";
import { matrixLabels } from "./matrixLabels";
import { MatrixErrorAlert } from "./WeightedCriterionControls";

const inputClass =
  "forma-field-flat w-full min-h-11 min-w-0 rounded-lg border border-[color:var(--control-edge)] bg-[var(--surface)] px-3 py-2 text-base leading-snug text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none";

export function validateOptionInput(
  rawName: string,
  rawScores: string[],
  lang: "fr" | "en",
): { ok: true; name: string; scores: number[] } | { ok: false; error: string } {
  const fr = lang === "fr";
  const label = rawName.trim();
  if (!label) return { ok: false, error: fr ? "Entre un nom d’option." : "Enter an option name." };
  const anyScore = rawScores.some(Boolean);
  if (anyScore && !rawScores.every(Boolean)) {
    return { ok: false, error: fr ? "Note chaque critère ou laisse toutes les notes vides." : "Score every criterion or leave all scores blank." };
  }
  if (anyScore && !rawScores.every((raw) => { const n = Number(raw); return Number.isInteger(n) && n >= 0 && n <= 100; })) {
    return { ok: false, error: fr ? "Les notes doivent être des entiers entre 0 et 100." : "Scores must be whole numbers from 0 to 100." };
  }
  return { ok: true, name: label, scores: anyScore ? rawScores.map(Number) : [] };
}

/**
 * Compact `+ Add option` composer. The candidate is handed to WeightedMatrix,
 * which persists custom rows into OpenUI form state so they survive switches.
 * The form lives in a liquid-expand wrapper: 0fr at rest (zero height), 1fr
 * when open, so opening and closing glide instead of cutting.
 */
export function WeightedAddForm() {
  const ctx = useWeightedMatrix();
  const [open, setOpen] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useRef(false);
  const [name, setName] = useState("");
  const [meta, setMeta] = useState("");
  const [highlight, setHighlight] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // Focus one frame after the liquid wrapper starts opening (1fr), never into
  // the collapsed form; cancelled on close/unmount (StrictMode-safe).
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    if (typeof requestAnimationFrame === "function") {
      raf = requestAnimationFrame(() => nameInputRef.current?.focus({ preventScroll: true }));
    } else {
      nameInputRef.current?.focus({ preventScroll: true });
    }
    return () => { if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf); };
  }, [open]);

  useLayoutEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      opener.current?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!ctx) return null;
  const criteria = ctx.criteria;
  const fr = ctx.lang === "fr", labels = matrixLabels[ctx.lang];

  const close = () => {
    restoreFocus.current = true;
    setOpen(false);
    setName("");
    setMeta("");
    setHighlight("");
    setScores({});
    setError(null);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const res = validateOptionInput(name, criteria.map((c) => (scores[c.id] ?? "").trim()), ctx.lang);
    if (!res.ok) {
      setError(res.error);
      if (!name.trim()) nameInputRef.current?.focus({ preventScroll: true });
      return;
    }
    ctx.addCandidate({
      id: `custom-${Date.now().toString(36)}`,
      name: res.name,
      meta: meta.trim(),
      scores: res.scores,
      highlight: highlight.trim(),
      tradeoff: "",
      isCustom: true,
    });
    close();
  };

  return (
    <div className="flex flex-col">
      {!open ? (
        <button
          type="button"
          ref={opener}
          onClick={() => setOpen(true)}
          className="forma-press forma-focus-glow min-h-11 min-w-11 cursor-pointer rounded-xl border border-dashed border-[color:var(--control-edge)] px-3 py-2 text-base font-medium leading-snug text-[var(--fg-muted)] hover:border-[color:var(--fg-muted)] hover:text-[var(--fg)]"
        >
          {fr ? "+ Ajouter une option" : "+ Add option"}
        </button>
      ) : null}
      <div
        className="forma-liquid-expand"
        data-open={open ? "true" : "false"}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="forma-liquid-inner">
          <form
            noValidate
            onSubmit={submit}
            aria-label={labels.addForm}
            onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } }}
            className="flex min-w-0 flex-col gap-2 rounded-xl bg-[var(--surface-alt)] p-3"
          >
            <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2">
              <input
                ref={nameInputRef}
                value={name}
                onChange={(event) => { setName(event.currentTarget.value); if (error) setError(null); }}
                placeholder={fr ? "Nom" : "Name"}
                aria-label={labels.name}
                className={inputClass}
              />
              <input
                value={meta}
                onChange={(event) => setMeta(event.currentTarget.value)}
                placeholder={fr ? "Prix ou détail (facultatif)" : "Price or context (optional)"}
                aria-label={labels.context}
                className={inputClass}
              />
            </div>
            <input
              value={highlight}
              onChange={(event) => setHighlight(event.currentTarget.value)}
              placeholder={fr ? "Point fort (facultatif)" : "Highlight (optional)"}
              aria-label={labels.highlight}
              className={inputClass}
            />
            {criteria.length > 1 && <p className="text-sm">{fr ? "Note chaque critère ou laisse toutes les notes vides." : "Score every criterion or leave all scores blank."}</p>}
            <div className="flex min-w-0 flex-wrap gap-2">
              {criteria.map((criterion) => (
                <label
                  key={criterion.id}
                  className="flex min-w-0 max-w-full flex-wrap items-center gap-2"
                >
                  <span className="min-w-0 [overflow-wrap:anywhere] text-sm leading-snug text-[var(--fg-muted)]">
                    {criterion.label}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={scores[criterion.id] ?? ""}
                    onChange={(event) => {
                      const next = event.currentTarget.value;
                      setScores((prev) => ({ ...prev, [criterion.id]: next }));
                      if (error) setError(null);
                    }}
                    placeholder="—"
                    aria-label={labels.note(criterion.label)}
                    className="forma-field-flat min-h-11 w-[4.5rem] max-w-full rounded-lg border border-[color:var(--control-edge)] bg-[var(--surface)] px-2 text-right text-base font-medium leading-snug tabular-nums text-[var(--fg)] outline-none"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-col">
              <MatrixErrorAlert error={error} />
              <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={close}
                  className="forma-focus-glow min-h-11 min-w-11 cursor-pointer rounded-lg px-3 py-2 text-sm font-medium leading-snug text-[var(--fg-muted)] hover:text-[var(--fg)]"
                >
                  {fr ? "Annuler" : "Cancel"}
                </button>
                <button
                  type="submit"
                  className="forma-press forma-focus-glow min-h-11 min-w-11 cursor-pointer rounded-xl bg-[var(--accent)] px-4 py-2 text-base font-medium leading-snug text-[var(--accent-fg)]"
                >
                  {fr ? "Ajouter" : "Add option"}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

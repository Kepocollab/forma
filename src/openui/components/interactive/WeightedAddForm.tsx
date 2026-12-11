import { useEffect, useRef, useState, type FormEvent } from "react";
import { clamp } from "../../format";
import { useWeightedMatrix } from "./weightedContext";

const inputClass =
  "min-w-0 rounded-[8px] border border-[color:var(--line)] bg-[var(--surface)] px-2 py-1 text-[14px] leading-5 text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]";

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
  const [name, setName] = useState("");
  const [meta, setMeta] = useState("");
  const [highlight, setHighlight] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});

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

  if (!ctx) return null;
  const criteria = ctx.criteria;

  const close = () => {
    setOpen(false);
    setName("");
    setMeta("");
    setHighlight("");
    setScores({});
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const label = name.trim();
    if (!label) return;
    const parsed = criteria.map((criterion) => {
      const raw = (scores[criterion.id] ?? "").trim();
      const value = raw === "" ? 70 : Number(raw);
      return Number.isFinite(value) ? Math.round(clamp(value, 0, 100)) : 70;
    });
    ctx.addCandidate({
      id: `custom-${Date.now().toString(36)}`,
      name: label,
      meta: meta.trim() || "Custom option",
      scores: parsed,
      highlight: highlight.trim() || "Added by you",
      tradeoff: "Weigh it against the streamed options",
      isCustom: true,
    });
    close();
  };

  return (
    <div className="flex flex-col">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="forma-press h-8 cursor-pointer rounded-[10px] border border-dashed border-[color:var(--line-strong)] text-[14px] font-medium leading-5 text-[var(--fg-muted)] hover:border-[color:var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]"
        >
          + Add option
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
            onSubmit={submit}
            aria-label="Add a decision option"
            className="flex flex-col gap-2 rounded-[12px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-1.5 py-1.5"
          >
            <div className="grid grid-cols-2 gap-1.5">
              <input
                ref={nameInputRef}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                placeholder="Name"
                aria-label="Option name"
                className={inputClass}
              />
              <input
                value={meta}
                onChange={(event) => setMeta(event.currentTarget.value)}
                placeholder="Price / meta"
                aria-label="Option price or meta"
                className={inputClass}
              />
            </div>
            <input
              value={highlight}
              onChange={(event) => setHighlight(event.currentTarget.value)}
              placeholder="Highlight"
              aria-label="Option highlight"
              className={inputClass}
            />
            <div className="flex flex-wrap gap-1.5">
              {criteria.map((criterion) => (
                <label
                  key={criterion.id}
                  className="flex min-w-0 items-center gap-1 rounded-[8px] bg-[var(--surface)] px-2 py-1"
                >
                  <span className="max-w-[5.5rem] truncate text-[13px] leading-4 text-[var(--fg-muted)]">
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
                    }}
                    placeholder="70"
                    aria-label={`${criterion.label} score`}
                    className="w-10 bg-transparent text-right text-[12px] font-medium leading-4 tabular-nums text-[var(--fg)] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]"
                  />
                </label>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={close}
                className="cursor-pointer rounded-[8px] px-2 py-1 text-[13px] font-medium leading-4 text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={name.trim().length === 0}
                className="forma-press h-8 cursor-pointer rounded-[8px] bg-[var(--accent)] px-3 text-[14px] font-medium leading-none text-[var(--accent-fg)] disabled:cursor-default disabled:opacity-40 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--signal)]"
              >
                Add option
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

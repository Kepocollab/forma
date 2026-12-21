/* Adaptive Slow Burn Refine footer for LassoResultSurface: contextual placeholder, focus-only 0fr↔1fr chips & Undo. */
import { ArrowUp, Undo2 } from "lucide-react";
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { getLassoRefineGuide } from "./lassoRefinePrompts";

export interface LassoRefineFooterProps {
  readonly activeCode: string;
  readonly lang: "fr" | "en";
  readonly isStreaming: boolean;
  readonly canUndo: boolean;
  readonly undoPresent: boolean;
  readonly onRefine: (instruction: string) => void;
  readonly onUndo: () => void;
}

export function LassoRefineFooter({
  activeCode, lang, isStreaming, canUndo, undoPresent, onRefine, onUndo,
}: LassoRefineFooterProps) {
  const [refineText, setRefineText] = useState("");
  const [focused, setFocused] = useState(false);
  const fr = lang === "fr";
  const guide = useMemo(() => getLassoRefineGuide(activeCode, lang), [activeCode, lang]);
  const chipsOpen = focused && !isStreaming;

  const handleSubmit = useCallback((e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = refineText.trim();
    if (!trimmed || isStreaming) return;
    setRefineText("");
    setFocused(false);
    onRefine(trimmed);
  }, [refineText, isStreaming, onRefine]);

  const handlePickChip = useCallback((chip: string) => {
    if (isStreaming) return;
    setRefineText("");
    setFocused(false);
    onRefine(chip);
  }, [isStreaming, onRefine]);

  return (
    <footer className="lasso-surface-foot">
      <div
        className="lasso-refine-col"
        onFocus={() => setFocused(true)}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}
      >
        <form className="lasso-refine-form" onSubmit={handleSubmit}>
          <input
            type="text"
            data-testid="lasso-refine-input"
            value={refineText}
            onChange={(e) => setRefineText(e.target.value)}
            placeholder={guide.placeholder}
            aria-label={fr ? "Affiner cette interface" : "Refine this interface"}
            disabled={isStreaming}
            className="forma-field-flat lasso-refine-input"
          />
          <button
            type="submit"
            data-testid="lasso-refine-submit"
            aria-label={fr ? "Appliquer" : "Apply"}
            disabled={isStreaming || !refineText.trim()}
            className="lasso-icon-btn forma-press !bg-[var(--accent)] !text-[var(--accent-fg)]"
          >
            <ArrowUp size={14} strokeWidth={2.1} aria-hidden="true" />
          </button>
        </form>
        <div className="lasso-refine-chips-wrap" data-open={chipsOpen ? "true" : "false"} aria-hidden={!chipsOpen}>
          <div className="lasso-refine-chips-inner">
            <div className="lasso-refine-chips" data-testid="lasso-refine-chips">
              {guide.chips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  tabIndex={chipsOpen ? 0 : -1}
                  className="lasso-refine-chip forma-press"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handlePickChip(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      {undoPresent ? (
        <button
          type="button"
          data-testid="lasso-undo-btn"
          data-closing={!canUndo ? "true" : undefined}
          inert={!canUndo}
          onClick={onUndo}
          className="lasso-undo-btn forma-press"
        >
          <Undo2 size={13} strokeWidth={2} aria-hidden="true" />
          <span>{fr ? "Annuler" : "Undo"}</span>
        </button>
      ) : null}
    </footer>
  );
}

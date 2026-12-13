import { useRef, useState } from "react";

/**
 * Single-line inline rename field. Enter or blur commits, Escape restores the
 * previous text. Focus selects the whole label so typing replaces it directly.
 */
export function InlineRename({
  initial,
  ariaLabel,
  onCommit,
  onCancel,
}: {
  initial: string;
  ariaLabel: string;
  onCommit: (label: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const done = useRef(false);
  const commit = () => {
    if (done.current) return;
    done.current = true;
    const next = draft.trim();
    if (next.length > 0) onCommit(next);
    else onCancel();
  };

  return (
    <input
      value={draft}
      autoFocus
      aria-label={ariaLabel}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
      className="forma-focus-glow min-w-0 flex-1 rounded-[8px] border border-[color:var(--line-strong)] bg-[var(--surface-alt)] px-2 py-0.5 text-[13px] leading-5 text-[var(--fg)] outline-none"
    />
  );
}

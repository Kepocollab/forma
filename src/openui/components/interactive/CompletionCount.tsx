import { useEffect, useRef } from "react";

/** One accessible label for a board. Only the changing digit rolls. */
export function CompletionCount({ done, total }: { done: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; }, []);

  return (
    <span
      role="status"
      aria-atomic="true"
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]"
    >
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" strokeWidth="2">
        <circle cx="8" cy="8" r="6" stroke="var(--line-strong)" />
        <circle
          cx="8" cy="8" r="6" stroke="currentColor" pathLength={1}
          strokeDasharray="1" strokeDashoffset={1 - ratio} transform="rotate(-90 8 8)"
          className="text-[var(--fg)] transition-[stroke-dashoffset] duration-[280ms] ease-[var(--ease-morph)] motion-reduce:transition-none"
        />
      </svg>
      <span>
        <span className="forma-mask-clip text-[var(--fg)]">
          <span key={done} className={mounted.current ? "forma-mask-roll" : undefined}>{done}</span>
        </span> / {total} done
      </span>
    </span>
  );
}

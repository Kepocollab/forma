import type { ReactNode } from "react";

export interface GridRevealRowProps {
  readonly open: boolean;
  readonly children: ReactNode;
  readonly className?: string;
  readonly innerClassName?: string;
  readonly testId?: string;
}

const GRID =
  "grid transition-[grid-template-rows,opacity] duration-200 [transition-timing-function:var(--ease-morph)] motion-reduce:transition-none";
const GLIDE =
  "transition-transform duration-200 [transition-timing-function:var(--ease-morph)] motion-reduce:transition-none motion-reduce:[transform:none]";

/** Pure CSS Grid 0fr <-> 1fr reveal with GPU opacity/translate glide and zero main-thread height reflows. */
export function GridRevealRow({ open, children, className = "", innerClassName = "", testId }: GridRevealRowProps) {
  return (
    <div
      data-open={open ? "true" : "false"}
      data-testid={testId}
      aria-hidden={!open || undefined}
      className={`${GRID} ${open ? "grid-rows-[1fr] opacity-100" : "pointer-events-none grid-rows-[0fr] opacity-0"} ${className}`.trim()}
    >
      <div inert={!open} className="min-h-0 -mx-1 px-1 overflow-hidden overflow-clip">
        <div className={`${GLIDE} ${open ? "[transform:translate3d(0,0,0)]" : "[transform:translate3d(0,-4px,0)]"} ${innerClassName}`.trim()}>
          {children}
        </div>
      </div>
    </div>
  );
}

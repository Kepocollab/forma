import { useEffect, useState, type Ref } from "react";
import type { NormalizedRangeMark } from "./formaRangeMath";

export function FormaRangeVisual({ ratio, preview, marks, dimmed, track, fill, carrier }: {
  ratio: number; preview: number | null; marks: readonly NormalizedRangeMark[]; dimmed: boolean;
  track: Ref<HTMLDivElement>; fill: Ref<HTMLDivElement>; carrier: Ref<HTMLDivElement>;
}) {
  const [ghostRatio, setGhostRatio] = useState<number | null>(preview);
  const [ghostOpen, setGhostOpen] = useState(preview !== null);

  useEffect(() => {
    if (preview !== null) {
      setGhostRatio(preview);
      setGhostOpen(true);
      return;
    }
    setGhostOpen(false);
    const id = window.setTimeout(() => setGhostRatio(null), 190);
    return () => window.clearTimeout(id);
  }, [preview]);

  return (
    <div aria-hidden="true" className="forma-range-visual">
      <div ref={track} className="forma-range-track">
        <div ref={fill} className="forma-range-fill" style={{ transform: "scaleX(" + ratio + ")" }} />
      </div>
      <div className="forma-range-rail">
        {marks.map((mark, index) => {
          const hasLabel = Boolean(mark.label?.trim());
          return (
            <span
              key={mark.kind + "-" + index}
              data-range-mark={mark.kind}
              data-dim={dimmed ? "true" : "false"}
              data-labeled={hasLabel ? "true" : "false"}
              title={hasLabel ? mark.label : undefined}
              className={hasLabel ? "forma-range-mark" : "hidden"}
              style={{ left: mark.ratio * 100 + "%" }}
            />
          );
        })}
        {ghostRatio !== null && (
          <span
            data-testid="forma-range-ghost"
            data-state={ghostOpen ? "open" : "closed"}
            className={`forma-range-ghost motion-reduce:transition-none ${ghostOpen ? "opacity-100" : "opacity-0"}`}
            style={{ transform: "translate3d(" + ghostRatio * 100 + "%, 0, 0)" }}
          >
            <span
              className="forma-range-ghost-ring transition-transform duration-[180ms] ease-[var(--ease-tactile)] motion-reduce:transition-none"
              style={{ transform: ghostOpen ? "translate3d(-50%, -50%, 0) scale(1)" : "translate3d(-50%, -50%, 0) scale(0.75)" }}
            />
          </span>
        )}
        <div ref={carrier} className="forma-range-carrier" style={{ transform: "translate3d(" + ratio * 100 + "%, 0, 0)" }}>
          <span data-testid="forma-range-thumb" className="forma-range-thumb" />
        </div>
      </div>
    </div>
  );
}


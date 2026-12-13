import type { Ref } from "react";
import type { NormalizedRangeMark } from "./formaRangeMath";

export function FormaRangeVisual({ ratio, preview, marks, dimmed, track, fill, carrier }: {
  ratio: number; preview: number | null; marks: readonly NormalizedRangeMark[]; dimmed: boolean;
  track: Ref<HTMLDivElement>; fill: Ref<HTMLDivElement>; carrier: Ref<HTMLDivElement>;
}) {
  return (
    <div aria-hidden="true" className="forma-range-visual">
      <div ref={track} className="forma-range-track">
        <div ref={fill} className="forma-range-fill" style={{ transform: "scaleX(" + ratio + ")" }} />
      </div>
      <div className="forma-range-rail">
        {marks.map((mark, index) => <span key={mark.kind + "-" + index} data-range-mark={mark.kind}
          data-dim={dimmed ? "true" : "false"} className="forma-range-mark" style={{ left: mark.ratio * 100 + "%" }} />)}
        {preview !== null && <span data-testid="forma-range-ghost" className="forma-range-ghost"
          style={{ transform: "translate3d(" + preview * 100 + "%, 0, 0)" }}>
          <span className="forma-range-ghost-ring" />
        </span>}
        <div ref={carrier} className="forma-range-carrier" style={{ transform: "translate3d(" + ratio * 100 + "%, 0, 0)" }}>
          <span data-testid="forma-range-thumb" className="forma-range-thumb" />
        </div>
      </div>
    </div>
  );
}


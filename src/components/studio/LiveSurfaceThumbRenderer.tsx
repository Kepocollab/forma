import { memo, useEffect, useMemo, useRef } from "react";
import { Renderer } from "@openuidev/react-lang";
import { addressReader, matrixBadgeSource } from "@/engine/instrumentOwnership";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { proveRedundantHeader } from "@/openui/components/blocks/surfaceHeaderPolicy";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { withoutRetiredPromotion } from "@/openui/legacyPrompts";
import { formaLibrary } from "@/openui/library";
import { workspaceInk } from "@/openui/workspaceInk";

const noop = () => {};

interface Props {
  id: string;
  code: string;
  state: Record<string, unknown>;
  scale: number;
  stageWidth: number;
}

const LiveSurfaceThumbRenderer = memo(function LiveSurfaceThumbRenderer({ id, code, state, scale, stageWidth }: Props) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (stageRef.current) stageRef.current.inert = true;
  }, []);

  const hydrated = useMemo(
    () => withoutRetiredPromotion(applyStateOverridesToCode(code, state)),
    [code, state],
  );
  const ink = useMemo(() => workspaceInk({ id, code: hydrated }), [id, hydrated]);
  const host = useMemo<FormaHost>(
    () => ({
      workspaceId: id,
      run: null,
      progress: null,
      stop: noop,
      regenerate: noop,
      readOnly: true,
      boardAddress: addressReader(hydrated),
      matrixBadge: matrixBadgeSource(hydrated),
      headerProof: proveRedundantHeader(hydrated),
    }),
    [id, hydrated],
  );

  return (
    <div
      ref={stageRef}
      className="fs-live-thumb-stage"
      data-ink={ink}
      style={{
        width: stageWidth,
        transform: `scale(${scale.toFixed(4)})`,
        wordBreak: "normal",
        overflowWrap: "normal",
        hyphens: "none",
      }}
    >
      <FormaHostContext.Provider value={host}>
        <Renderer
          library={formaLibrary}
          response={hydrated}
          initialState={state}
          isStreaming={false}
          publishObservability={false}
          onAction={noop}
          onStateUpdate={noop}
        />
      </FormaHostContext.Provider>
    </div>
  );
});

export default LiveSurfaceThumbRenderer;

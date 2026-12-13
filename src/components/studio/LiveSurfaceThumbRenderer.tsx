import { memo, useEffect, useMemo, useRef } from "react";
import { Renderer } from "@openuidev/react-lang";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";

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

  const hydrated = useMemo(() => applyStateOverridesToCode(code, state), [code, state]);
  const host = useMemo<FormaHost>(
    () => ({ workspaceId: id, run: null, progress: null, stop: noop, regenerate: noop, readOnly: true }),
    [id],
  );

  return (
    <div
      ref={stageRef}
      className="fs-live-thumb-stage"
      style={{
        width: stageWidth,
        transform: `scale(${scale.toFixed(4)})`,
        wordBreak: "normal",
        overflowWrap: "normal",
        hyphens: "none",
      }}
    >
      <FormaHostContext.Provider value={host}>
        <Renderer library={formaLibrary} response={hydrated} isStreaming={false} onStateUpdate={noop} />
      </FormaHostContext.Provider>
    </div>
  );
});

export default LiveSurfaceThumbRenderer;

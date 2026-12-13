import "@/styles/liveThumb.css";
import { Component, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Renderer } from "@openuidev/react-lang";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";

interface ThumbBoundaryState {
  hasError: boolean;
}

class ThumbBoundary extends Component<{ code: string; children: ReactNode }, ThumbBoundaryState> {
  state: ThumbBoundaryState = { hasError: false };
  static getDerivedStateFromError(): ThumbBoundaryState { return { hasError: true }; }
  componentDidUpdate(prevProps: Readonly<{ code: string; children: ReactNode }>) {
    if (prevProps.code !== this.props.code && this.state.hasError) this.setState({ hasError: false });
  }
  render() { return this.state.hasError ? null : this.props.children; }
}

const VIRTUAL_STAGE_WIDTH = 760;
const noop = () => {};

interface LiveSurfaceThumbProps {
  id: string;
  code: string;
  state: Record<string, unknown>;
}

/** Non-interactive scaled live `<Renderer />` preview of a workspace surface. */
export const LiveSurfaceThumb = memo(function LiveSurfaceThumb({ id, code, state }: LiveSurfaceThumbProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState(354);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    if (visible) return;
    const box = boxRef.current;
    if (!box) return;
    if (box.getBoundingClientRect().top < window.innerHeight + 1100) { setVisible(true); return; }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "1100px 0px" },
    );
    io.observe(box);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const stage = stageRef.current;
    if (stage) stage.inert = true;
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const w = box.clientWidth;
      if (w > 0) setBoxWidth((prev) => (Math.abs(prev - w) > 2 ? w : prev));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [visible]);

  const hydrated = useMemo(() => (visible ? applyStateOverridesToCode(code, state) : ""), [visible, code, state]);
  const host = useMemo<FormaHost>(
    () => ({ workspaceId: id, run: null, progress: null, stop: noop, regenerate: noop, readOnly: true }),
    [id],
  );
  const scale = Math.max(0.16, Math.min(0.75, boxWidth / VIRTUAL_STAGE_WIDTH));

  return (
    <div ref={boxRef} className="fs-live-thumb" data-testid="home-live-preview" aria-hidden="true">
      {visible ? (
        <div ref={stageRef} className="fs-live-thumb-stage" style={{ transform: `scale(${scale.toFixed(4)})` }}>
          <ThumbBoundary code={hydrated}>
            <FormaHostContext.Provider value={host}>
              <Renderer library={formaLibrary} response={hydrated} isStreaming={false} onStateUpdate={noop} />
            </FormaHostContext.Provider>
          </ThumbBoundary>
        </div>
      ) : null}
      <span className="fs-live-thumb-veil" aria-hidden="true" />
    </div>
  );
});

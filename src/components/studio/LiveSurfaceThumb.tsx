import "@/styles/liveThumb.css";
import { Component, lazy, memo, Suspense, useEffect, useRef, useState, type ReactNode } from "react";

const LazyThumbRenderer = lazy(() => import("./LiveSurfaceThumbRenderer"));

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

const VIRTUAL_STAGE_WIDTH = 880;

interface LiveSurfaceThumbProps {
  id: string;
  code: string;
  state: Record<string, unknown>;
  /** Render now instead of waiting to scroll into view (the caller already paces it). */
  eager?: boolean;
}

/** Non-interactive scaled live `<Renderer />` preview of a workspace surface, lazy-loaded when visible. */
export const LiveSurfaceThumb = memo(function LiveSurfaceThumb({ id, code, state, eager = false }: LiveSurfaceThumbProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState(354);
  const [visible, setVisible] = useState(() => eager || typeof IntersectionObserver === "undefined");

  useEffect(() => {
    if (visible) return;
    const box = boxRef.current;
    if (!box) return;
    if (box.getBoundingClientRect().top < window.innerHeight + 240) { setVisible(true); return; }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "240px 0px" },
    );
    io.observe(box);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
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

  const scale = Math.max(0.16, Math.min(0.75, boxWidth / VIRTUAL_STAGE_WIDTH));

  return (
    <div ref={boxRef} className="fs-live-thumb" data-testid="home-live-preview" aria-hidden="true">
      {visible ? (
        <ThumbBoundary code={code}>
          <Suspense fallback={null}>
            <LazyThumbRenderer id={id} code={code} state={state} scale={scale} stageWidth={VIRTUAL_STAGE_WIDTH} />
          </Suspense>
        </ThumbBoundary>
      ) : null}
      <span className="fs-live-thumb-veil" aria-hidden="true" />
    </div>
  );
});

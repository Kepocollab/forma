import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from "react";
import "@/styles/galleryThumb.css";
import { LiveSurfaceThumb } from "@/components/studio/LiveSurfaceThumb";
import {
  claimThumbLeader,
  getFrozenThumb,
  publishThumb,
  queueClone,
  queueMount,
  watchThumb,
} from "./galleryMount";

interface GalleryThumbProps {
  cardKey: string;
  copyIndex: number;
  code: string;
  state: Record<string, unknown>;
}

function hashText(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function hasRenderedContent(stage: Element): boolean {
  if (stage.childElementCount === 0 || stage.querySelector(".forma-shimmer")) return false;
  for (const el of stage.querySelectorAll("svg, table, input, button, li, [data-testid]")) {
    if (!el.closest("[data-surface-header]")) return true;
  }
  let textLen = 0;
  for (const child of stage.querySelectorAll("h2, h3, strong, p, td, span")) {
    if (child.closest("[data-surface-header]")) continue;
    textLen += (child.textContent ?? "").trim().length;
    if (textLen >= 10) return true;
  }
  return false;
}

function makeCacheKey(cardKey: string, code: string, state: Record<string, unknown>): string {
  let stateStr = "";
  try { stateStr = JSON.stringify(state); } catch { stateStr = ""; }
  return `${cardKey}:${code.length}:${hashText(code)}:${hashText(stateStr)}`;
}

/**
 * Renders at most ONE `<LiveSurfaceThumb />` per unique `cacheKey`, captures a frozen
 * static DOM snapshot once real content has settled (never caching blank shells),
 * unmounts the live React `<Renderer />` tree, and clones that snapshot across every
 * duplicate and Light <-> Dark return in < 0.2 ms.
 */
export const GalleryThumb = memo(function GalleryThumb({
  cardKey,
  code,
  state,
}: GalleryThumbProps): JSX.Element {
  const cacheKey = useMemo(() => makeCacheKey(cardKey, code, state), [cardKey, code, state]);
  const [role, setRole] = useState<"frozen" | "leader" | "mirror">(() =>
    getFrozenThumb(cacheKey) ? "frozen" : "mirror",
  );
  const [retryTick, setRetryTick] = useState(0);
  const [mountLive, setMountLive] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (getFrozenThumb(cacheKey)) {
      setRole("frozen");
      return;
    }

    const releaseLeader = claimThumbLeader(cacheKey);
    if (releaseLeader) {
      setRole("leader");
      const cancelMount = queueMount(() => setMountLive(true));
      return () => {
        cancelMount();
        setMountLive(false);
        releaseLeader();
      };
    }

    setRole("mirror");
    let cancelClone = () => {};
    const stopWatch = watchThumb(cacheKey, (stage) => {
      if (!stage) {
        setRetryTick((n) => n + 1);
        return;
      }
      cancelClone();
      cancelClone = queueClone(() => {
        const box = boxRef.current;
        if (!box) return;
        box.querySelector(".fs-live-thumb-stage")?.remove();
        box.prepend(stage.cloneNode(true));
        setRole("frozen");
      });
    });
    return () => { cancelClone(); stopWatch(); };
  }, [cacheKey, retryTick]);

  // Populate immediately before paint on Light <-> Dark return so 36/36 cards appear on frame 1.
  useLayoutEffect(() => {
    if (role !== "frozen") return;
    const box = boxRef.current;
    const cached = getFrozenThumb(cacheKey);
    if (!box) return;
    if (!cached) { setRetryTick((n) => n + 1); return; }
    if (box.querySelector(".fs-live-thumb-stage")) return;
    box.prepend(cached.cloneNode(true));
  }, [role, cacheKey]);

  useEffect(() => {
    if (role !== "leader" || !mountLive) return;
    const host = hostRef.current;
    if (!host) return;
    let settleTimer = 0;
    let pollTimer = 0;
    let captured = false;

    const capture = () => {
      if (captured) return;
      const stage = host.querySelector(".fs-live-thumb-stage");
      if (!stage || !hasRenderedContent(stage)) return;
      captured = true;
      window.clearTimeout(settleTimer);
      window.clearInterval(pollTimer);
      observer.disconnect();
      publishThumb(cacheKey, stage);
      setMountLive(false);
      setRole("frozen");
    };

    const scheduleCapture = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(capture, 120);
    };

    const observer = new MutationObserver(scheduleCapture);
    observer.observe(host, { childList: true, subtree: true, characterData: true });
    scheduleCapture();
    pollTimer = window.setInterval(capture, 260);
    return () => {
      observer.disconnect();
      window.clearTimeout(settleTimer);
      window.clearInterval(pollTimer);
    };
  }, [role, mountLive, cacheKey]);

  if (role === "leader") {
    return (
      <div ref={hostRef} className="fm-bg-thumb">
        {mountLive ? (
          <LiveSurfaceThumb id={`${cacheKey}-leader`} code={code} state={state} eager />
        ) : (
          <div className="fs-live-thumb" aria-hidden="true"><span className="fs-live-thumb-veil" aria-hidden="true" /></div>
        )}
      </div>
    );
  }

  return (
    <div className="fm-bg-thumb">
      <div ref={boxRef} className="fs-live-thumb" data-testid="home-live-preview" aria-hidden="true">
        <span className="fs-live-thumb-veil" aria-hidden="true" />
      </div>
    </div>
  );
});

/**
 * Live CDP Chrome viewport: renders the streamed bitmap and overlaid `[data-link-block]` anchors
 * inside a shared aspect-preserved stage so text never squishes horizontally on narrow screens
 * (e.g. 420×844) or mid-resize morphs. Wheel listener mounts once via refs (zero thrash).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClipboardEvent as RClipboardEvent, CSSProperties, JSX, KeyboardEvent as RKeyboardEvent, PointerEvent as RPointerEvent } from "react";
import { CHROME_UI_COPY } from "./chromeSites";
import type { RealChromeBlock, RealChromeBridge, RealChromeViewport } from "./useRealChrome";
import { eventModifiers, keyText, mouseButton } from "./useRealChrome";

type Lang = "fr" | "en";

interface StageSize { readonly w: number; readonly h: number }

function fitStageStyle(wrap: StageSize, nat: RealChromeViewport | null): CSSProperties {
  if (!nat || wrap.w <= 0 || wrap.h <= 0 || nat.width <= 0 || nat.height <= 0) {
    return { position: "absolute", inset: 0 };
  }
  const wrapRatio = wrap.w / wrap.h, natRatio = nat.width / nat.height;
  if (Math.abs(wrapRatio - natRatio) / natRatio <= 0.02) {
    return { position: "absolute", inset: 0 };
  }
  const scale = Math.min(wrap.w / nat.width, wrap.h / nat.height);
  const w = Math.max(1, Math.round(nat.width * scale));
  const h = Math.max(1, Math.round(nat.height * scale));
  const left = Math.max(0, Math.round((wrap.w - w) / 2));
  return { position: "absolute", left, top: 0, width: w, height: h };
}

export function LiveChromeView({
  real, lang, tabId, blocks, scrollY = 0,
}: {
  real: RealChromeBridge; lang: Lang; tabId: string; blocks?: readonly RealChromeBlock[]; scrollY?: number;
}): JSX.Element {
  const wrapRef = useRef<HTMLDivElement | null>(null), canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastMoveRef = useRef(0), [wrapSize, setWrapSize] = useState<StageSize>({ w: 0, h: 0 });
  const [domCanvasSize, setDomCanvasSize] = useState<RealChromeViewport | null>(null);
  const { attachCanvas, viewport, hasFrame, frameSize, awaitingTabFrame, status, resize, mouse, wheel, key: sendKeyEvent, paste } = real;
  const copy = CHROME_UI_COPY[lang];

  const setCanvas = useCallback((el: HTMLCanvasElement | null) => {
    canvasRef.current = el;
    attachCanvas(el);
  }, [attachCanvas]);

  const toPoint = useCallback((clientX: number, clientY: number): { x: number; y: number } | null => {
    const rect = (canvasRef.current ?? wrapRef.current)?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.round(((clientX - rect.left) * viewport.width) / rect.width),
      y: Math.round(((clientY - rect.top) * viewport.height) / rect.height),
    };
  }, [viewport.height, viewport.width]);

  const toPointRef = useRef(toPoint); toPointRef.current = toPoint;
  const wheelRef = useRef(wheel); wheelRef.current = wheel;

  // Mount non-passive wheel listener once; refs keep latest viewport/bridge without listener thrash.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = toPointRef.current(event.clientX, event.clientY);
      if (point) wheelRef.current({ ...point, deltaX: event.deltaX, deltaY: event.deltaY });
    };
    wrap.addEventListener("wheel", onWheel, { passive: false });
    return () => wrap.removeEventListener("wheel", onWheel);
  }, []);

  // Track wrapper size + canvas bitmap mutations (covers direct mock canvases in E2E harnesses too).
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const w = Math.round(wrap.clientWidth), h = Math.round(wrap.clientHeight);
      setWrapSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    const canvas = canvasRef.current;
    const mo = canvas ? new MutationObserver(() => {
      if (canvas.width > 0 && canvas.height > 0 && (canvas.width !== 300 || canvas.height !== 150)) {
        setDomCanvasSize((prev) => (prev && prev.width === canvas.width && prev.height === canvas.height ? prev : { width: canvas.width, height: canvas.height }));
      }
    }) : null;
    if (canvas && mo) mo.observe(canvas, { attributes: true, attributeFilter: ["width", "height"] });
    return () => { ro.disconnect(); mo?.disconnect(); };
  }, []);

  // Sync CDP viewport metrics on resize, morph completion, and Retina<->1x monitor DPR moves.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || status === "offline") return;
    let timer = 0, settle = 0;
    const push = () => {
      const w = Math.round(wrap.clientWidth), h = Math.round(wrap.clientHeight);
      if (w > 0 && h > 0) resize(w, h);
    };
    const schedule = () => {
      window.clearTimeout(timer); window.clearTimeout(settle);
      const morphing = Boolean(wrap.closest('.wd-win[data-morphing="true"]'));
      timer = window.setTimeout(push, morphing ? 380 : 90);
      settle = window.setTimeout(push, morphing ? 460 : 380);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(wrap);
    const dprQuery = typeof window.matchMedia === "function" ? window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`) : null;
    const onDprChange = () => schedule();
    dprQuery?.addEventListener?.("change", onDprChange);
    if (status === "live") { push(); settle = window.setTimeout(push, 300); }
    return () => {
      window.clearTimeout(timer); window.clearTimeout(settle);
      observer.disconnect();
      dprQuery?.removeEventListener?.("change", onDprChange);
    };
  }, [resize, status]);

  const sendMouse = (action: "move" | "down" | "up", event: RPointerEvent<HTMLCanvasElement>): void => {
    const point = toPoint(event.clientX, event.clientY);
    if (!point) return;
    mouse({ action, ...point, button: mouseButton(event.button), buttons: event.buttons, clickCount: action === "down" ? Math.max(1, event.detail) : undefined });
  };
  const onPointerMove = (event: RPointerEvent<HTMLCanvasElement>): void => {
    const now = performance.now();
    if (now - lastMoveRef.current < 16) return;
    lastMoveRef.current = now; sendMouse("move", event);
  };
  const onPointerDown = (event: RPointerEvent<HTMLCanvasElement>): void => {
    event.currentTarget.focus({ preventScroll: true });
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic */ }
    sendMouse("down", event);
  };
  const onPointerUp = (event: RPointerEvent<HTMLCanvasElement>): void => {
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* noop */ }
    sendMouse("up", event);
  };
  const sendKey = (action: "down" | "up", event: RKeyboardEvent<HTMLCanvasElement>): void => {
    if (action === "down" && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v") return;
    event.preventDefault(); event.stopPropagation();
    sendKeyEvent({ action, key: event.key, code: event.code || event.key, keyCode: event.keyCode || 0, text: action === "down" ? keyText(event.nativeEvent) : undefined, modifiers: eventModifiers(event) });
  };
  const onPaste = (event: RClipboardEvent<HTMLCanvasElement>): void => {
    event.preventDefault(); const text = event.clipboardData.getData("text"); if (text) paste(text);
  };

  const activeNat = hasFrame ? (frameSize ?? domCanvasSize ?? viewport) : domCanvasSize;
  const stageStyle = useMemo(() => fitStageStyle(wrapSize, activeNat), [wrapSize, activeNat]);
  const bootLabel = status === "connecting" ? (lang === "fr" ? "Connexion à Google Chrome…" : "Connecting to Google Chrome…") : copy.loading;

  return (
    <div ref={wrapRef} className="wd-ch-live-wrap">
      <div className="wd-ch-live-stage" style={stageStyle}>
        <canvas ref={setCanvas} className="wd-ch-live-canvas" tabIndex={0} aria-label={lang === "fr" ? "Page Google Chrome en direct" : "Live Google Chrome page"}
          onMouseDown={(event) => { event.preventDefault(); event.currentTarget.focus({ preventScroll: true }); }}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onPaste={onPaste}
          onContextMenu={(event) => event.preventDefault()} onKeyDown={(event) => sendKey("down", event)} onKeyUp={(event) => sendKey("up", event)} />
        {!awaitingTabFrame && (
          <div key={tabId} className="wd-ch-live-blocks" data-scroll-y={scrollY} aria-hidden="true">
            {blocks?.map((b) => (
              <span key={b.id} className="wd-ch-live-block" data-link-block={b.id} data-link-kind={b.kind ?? "zone"} data-link-text={b.text}
                style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} />
            ))}
          </div>
        )}
      </div>
      <div className="wd-ch-live-boot" data-visible={hasFrame ? "false" : "true"} role="status" aria-live="polite">
        <span className="wd-ch-live-spinner" aria-hidden="true" /><span>{bootLabel}</span>
      </div>
    </div>
  );
}

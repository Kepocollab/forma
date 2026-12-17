/**
 * WindowsWindow — frame with pointer-capture drag & resize, top-edge snap and
 * a FLIP morph on maximise. Zero React renders per pointermove: the drag
 * writes translate3d straight to the frame node, then commits once on release.
 */
import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { DesktopWindowState } from "./desktopTypes";
import { WinCloseIcon, WinMaximizeIcon, WinMinimizeIcon, WinRestoreIcon } from "./WinIcons";

const TASKBAR_H = 48;
const MIN_W = 460;
const MIN_H = 340;
const KEEP_VISIBLE = 140;
const SNAP_EDGE = 6;
const MORPH = { duration: 360, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

export interface WindowsWindowProps {
  win: DesktopWindowState;
  active: boolean;
  appIcon: ReactNode;
  /** Optional custom titlebar content (e.g. Chrome tab strip or Explorer tab strip) rendered inside the drag handle strip */
  titlebarContent?: ReactNode;
  /** Hide default icon+title if titlebarContent supplies tabs */
  customTitlebar?: boolean;
  lang?: "fr" | "en";
  onFocus: () => void;
  onClose: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onMove: (x: number, y: number) => void;
  onResize: (width: number, height: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
  children: ReactNode;
}

interface DragState {
  px: number;
  py: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
}

interface ResizeState {
  px: number;
  py: number;
  w0: number;
  h0: number;
  w: number;
  h: number;
}

const clampX = (x: number, width: number) =>
  Math.max(KEEP_VISIBLE - width, Math.min(x, window.innerWidth - KEEP_VISIBLE));
const clampY = (y: number) => Math.max(0, Math.min(y, window.innerHeight - TASKBAR_H - 44));

export function WindowsWindow({
  win,
  active,
  appIcon,
  titlebarContent,
  customTitlebar = false,
  lang = "fr",
  onFocus,
  onClose,
  onMinimize,
  onToggleMaximize,
  onMove,
  onResize,
  onDragStateChange,
  children,
}: WindowsWindowProps) {
  const frameRef = useRef<HTMLElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  const lastRect = useRef<DOMRect | null>(null);
  const lastMax = useRef(win.maximized);
  const morphAnimRef = useRef<Animation | null>(null);
  const fr = lang === "fr";

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    morphAnimRef.current?.cancel();
    morphAnimRef.current = null;
    const rect = el.getBoundingClientRect();
    const before = lastRect.current;
    lastRect.current = rect;
    if (lastMax.current === win.maximized) return;
    lastMax.current = win.maximized;
    if (!before || rect.width < 1 || rect.height < 1 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.setAttribute("data-morphing", "true");
    let anim: Animation;
    if (win.maximized) {
      const top = Math.max(0, before.top - rect.top);
      const left = Math.max(0, before.left - rect.left);
      const right = Math.max(0, rect.right - before.right);
      const bottom = Math.max(0, rect.bottom - before.bottom);
      anim = el.animate(
        [
          { clipPath: `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round 14px)`, transform: "scale(0.988)", opacity: 0.96 },
          { clipPath: "inset(0px 0px 0px 0px round 0px)", transform: "scale(1)", opacity: 1 },
        ],
        MORPH,
      );
    } else {
      const cx0 = before.left + before.width / 2, cy0 = before.top + before.height / 2;
      const cx1 = rect.left + rect.width / 2, cy1 = rect.top + rect.height / 2;
      const s = Math.min(1.22, Math.max(1.06, Math.min(before.width / rect.width, before.height / rect.height)));
      anim = el.animate(
        [
          { transform: `translate3d(${(cx0 - cx1).toFixed(1)}px, ${(cy0 - cy1).toFixed(1)}px, 0) scale(${s.toFixed(3)})`, borderRadius: "0px", opacity: 0.92 },
          { transform: "translate3d(0, 0, 0) scale(1)", borderRadius: "14px", opacity: 1 },
        ],
        MORPH,
      );
    }
    morphAnimRef.current = anim;
    const done = () => {
      if (morphAnimRef.current === anim) morphAnimRef.current = null;
      el.removeAttribute("data-morphing");
      lastRect.current = el.getBoundingClientRect();
    };
    anim.onfinish = done;
    anim.oncancel = done;
  }, [win.maximized, win.x, win.y, win.width, win.height]);

  const setSnap = (on: boolean) => {
    const stage = frameRef.current?.closest<HTMLElement>(".wd-stage");
    if (stage && (stage.dataset.snap === "top") !== on) stage.dataset.snap = on ? "top" : "";
  };

  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (win.maximized || win.closing || e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest("button, input, textarea, select, a, [data-no-drag]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { px: e.clientX, py: e.clientY, x: win.x, y: win.y, dx: 0, dy: 0 };
    frameRef.current?.setAttribute("data-dragging", "true");
    onDragStateChange?.(true);
  };

  const moveDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const el = frameRef.current;
    if (!d || !el) return;
    const nx = clampX(d.x + e.clientX - d.px, win.width);
    const ny = clampY(d.y + e.clientY - d.py);
    d.dx = nx - d.x;
    d.dy = ny - d.y;
    el.style.transform = `translate3d(${d.dx}px, ${d.dy}px, 0)`;
    setSnap(e.clientY <= SNAP_EDGE);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const d = dragRef.current;
    const el = frameRef.current;
    if (!d || !el) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const snapped = !cancelled && e.clientY <= SNAP_EDGE;
    setSnap(false);
    if (snapped) lastRect.current = el.getBoundingClientRect();
    el.style.transform = "";
    onDragStateChange?.(false);
    if (snapped) onToggleMaximize();
    else if (d.dx !== 0 || d.dy !== 0) onMove(d.x + d.dx, d.y + d.dy);
    // Keep the no-transition flag until the committed position is painted.
    window.requestAnimationFrame(() => {
      if (!dragRef.current) el.removeAttribute("data-dragging");
    });
  };

  const toggleOnDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as Element | null;
    if (target?.closest("button, input, textarea, select, a, [data-no-drag]")) return;
    onToggleMaximize();
  };

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (win.maximized || win.closing || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { px: e.clientX, py: e.clientY, w0: win.width, h0: win.height, w: win.width, h: win.height };
    frameRef.current?.setAttribute("data-resizing", "true");
    onDragStateChange?.(true);
  };

  const moveResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current;
    const el = frameRef.current;
    if (!r || !el) return;
    r.w = Math.max(MIN_W, Math.round(r.w0 + e.clientX - r.px));
    r.h = Math.max(MIN_H, Math.round(r.h0 + e.clientY - r.py));
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
  };

  const endResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current;
    const el = frameRef.current;
    if (!r || !el) return;
    resizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    el.removeAttribute("data-resizing");
    onDragStateChange?.(false);
    onResize(r.w, r.h);
  };

  const motion = {
    "--wd-from-x": `${win.fromX ?? 0}px`,
    "--wd-from-y": `${win.fromY ?? 10}px`,
    "--wd-from-s": win.fromS ?? 0.96,
    "--wd-min-x": `${win.minX ?? 0}px`,
    "--wd-min-y": `${win.minY ?? 0}px`,
  } as CSSProperties;
  const frameStyle: CSSProperties = win.maximized
    ? { ...motion, zIndex: win.zIndex }
    : { ...motion, left: win.x, top: win.y, width: win.width, height: win.height, zIndex: win.zIndex };

  if (!win.open && !win.closing) return null;

  return (
    <article
      ref={frameRef}
      className="wd-win"
      role="group"
      aria-label={win.title}
      aria-hidden={win.minimized || undefined}
      inert={win.minimized || win.closing ? true : undefined}
      data-app={win.id} data-link-window={win.id} data-link-title={win.title}
      data-active={active ? "true" : "false"}
      data-minimized={win.minimized ? "true" : "false"}
      data-maximized={win.maximized ? "true" : "false"}
      data-closing={win.closing ? "true" : "false"}
      style={frameStyle}
      onPointerDown={onFocus}
      onFocusCapture={onFocus}
    >
      <div className="wd-win-bar" data-custom={customTitlebar ? "true" : "false"}>
        <div
          className="wd-win-drag"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={(e) => endDrag(e, true)}
          onDoubleClick={toggleOnDoubleClick}
        >
          {customTitlebar ? (
            titlebarContent
          ) : (
            <>
              <span className="wd-win-appicon">{appIcon}</span>
              <span className="wd-win-title">{win.title}</span>
              {titlebarContent}
            </>
          )}
        </div>
        <div className="wd-win-controls">
          <button type="button" className="wd-cap" onClick={onMinimize} aria-label={fr ? "Réduire" : "Minimize"} title={fr ? "Réduire" : "Minimize"}>
            <WinMinimizeIcon />
          </button>
          <button
            type="button"
            className="wd-cap"
            onClick={onToggleMaximize}
            aria-label={win.maximized ? (fr ? "Restaurer" : "Restore") : fr ? "Agrandir" : "Maximize"}
            title={win.maximized ? (fr ? "Restaurer" : "Restore") : fr ? "Agrandir" : "Maximize"}
          >
            {win.maximized ? <WinRestoreIcon /> : <WinMaximizeIcon />}
          </button>
          <button type="button" className="wd-cap wd-cap-close" onClick={onClose} aria-label={fr ? "Fermer" : "Close"} title={fr ? "Fermer" : "Close"}>
            <WinCloseIcon />
          </button>
        </div>
      </div>

      <div className="wd-win-body">{children}</div>

      {!win.maximized && (
        <div
          className="wd-win-resize"
          aria-hidden="true"
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
        />
      )}
    </article>
  );
}

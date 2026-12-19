/**
 * WindowsWindow — frame with pointer-capture drag & resize, top-edge snap and
 * a race-free FLIP morph on maximise. Zero React renders per pointermove.
 */
import { useRef, type CSSProperties, type ReactNode } from "react";
import type { DesktopWindowState } from "./desktopTypes";
import { WinCloseIcon, WinMaximizeIcon, WinMinimizeIcon, WinRestoreIcon } from "./WinIcons";
import { useWindowGestures } from "./useWindowGestures";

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

export function WindowsWindow({
  win, active, appIcon, titlebarContent, customTitlebar = false, lang = "fr",
  onFocus, onClose, onMinimize, onToggleMaximize, onMove, onResize, onDragStateChange, children,
}: WindowsWindowProps) {
  const frameRef = useRef<HTMLElement>(null);
  const fr = lang === "fr";
  const g = useWindowGestures(frameRef, win, onMove, onResize, onToggleMaximize, onDragStateChange);

  const motion = {
    "--wd-from-x": `${win.fromX ?? 0}px`,
    "--wd-from-y": `${win.fromY ?? 10}px`,
    "--wd-from-s": win.fromS ?? 0.96,
    "--wd-min-x": `${win.minX ?? 0}px`,
    "--wd-min-y": `${win.minY ?? 0}px`,
  } as CSSProperties;
  const frameStyle: CSSProperties = win.maximized
    ? { ...motion, zIndex: win.zIndex }
    : { ...motion, left: g.eff.x, top: g.eff.y, width: g.eff.width, height: g.eff.height, zIndex: win.zIndex };

  if (!win.open && !win.closing) return null;

  return (
    <article
      ref={frameRef}
      className="wd-win"
      role="group"
      aria-label={win.title}
      aria-hidden={win.minimized || undefined}
      inert={win.minimized || win.closing ? true : undefined}
      data-app={win.id}
      data-link-window={win.id}
      data-link-title={win.title}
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
          onPointerDown={g.startDrag}
          onPointerMove={g.moveDrag}
          onPointerUp={(e) => g.endDrag(e, false)}
          onPointerCancel={(e) => g.endDrag(e, true)}
          onLostPointerCapture={(e) => g.endDrag(e, true)}
          onDoubleClick={g.toggleOnDoubleClick}
        >
          {customTitlebar ? titlebarContent : (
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
          <button type="button" className="wd-cap" onClick={onToggleMaximize}
            aria-label={win.maximized ? (fr ? "Restaurer" : "Restore") : fr ? "Agrandir" : "Maximize"}
            title={win.maximized ? (fr ? "Restaurer" : "Restore") : fr ? "Agrandir" : "Maximize"}>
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
          onPointerDown={g.startResize}
          onPointerMove={g.moveResize}
          onPointerUp={(e) => g.endResize(e, false)}
          onPointerCancel={(e) => g.endResize(e, true)}
          onLostPointerCapture={(e) => g.endResize(e, true)}
        />
      )}
    </article>
  );
}

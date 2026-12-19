/**
 * Lazily mounted simulated desktop apps (Explorer, Chrome, Trash, Terminal) for the native
 * overlay. Kept out of overlay.html's initial bundle so real-desktop launches never pay for
 * windowsBoot JS/CSS until the user actually opens one from the native dock.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DesktopAppId, DesktopFileNode } from "../desktopTypes";
import { ChromeLogoIcon, WinExplorerIcon, WinTrashIcon } from "../WinIcons";
import { WindowsWindow } from "../WindowsWindow";
import { ChromeTabStrip, useChromeController, WindowsChromeApp } from "../WindowsChromeApp";
import { ExplorerTabStrip, useExplorerController, WindowsExplorerApp } from "../WindowsExplorerApp";
import { WindowsTrashApp } from "../WindowsTrashApp";
import { useDesktopTerminal } from "../terminal/DesktopTerminal";
import { currentTopWindowZ } from "../desktopLayout";
import { useDesktopWindows } from "../useDesktopWindows";
import type { SavedNotePayload } from "../savedNotes";
import type { FormaToastData } from "@/components/studio/FormaToast";
import type { NativeDockWindow } from "./NativeDock";
import "@/styles/windowsDesktop.css";
import "@/styles/windowsFrame.css";
import "@/styles/windowsTaskbar.css";
import "@/styles/windowsBoot.css";

export type SimAppCommand =
  | { readonly kind: "open"; readonly app: DesktopAppId }
  | { readonly kind: "explorer"; readonly folderId: string }
  | { readonly kind: "chromeSearch"; readonly query: string }
  | { readonly kind: "chromeUrl"; readonly url: string; readonly title?: string }
  | { readonly kind: "saveNote"; readonly payload: SavedNotePayload }
  | { readonly kind: "terminal" };

export interface NativeSimAppsProps {
  lang: "fr" | "en";
  pending: readonly SimAppCommand[];
  onDrainPending: (count: number) => void;
  onDockState: (windows: readonly NativeDockWindow[], terminalOpen: boolean) => void;
  onNodesChange: (nodes: readonly DesktopFileNode[]) => void;
  onToast: (toast: FormaToastData) => void;
}

const NO_WINDOWS: readonly NativeDockWindow[] = [];

export default function NativeSimApps({
  lang, pending, onDrainPending, onDockState, onNodesChange, onToast,
}: NativeSimAppsProps) {
  const fr = lang === "fr";
  const onActivate = useCallback(() => undefined, []);
  const wm = useDesktopWindows(fr, onActivate);
  const { open: openApp, close: closeApp } = wm;
  const closeChromeWindow = useCallback(() => closeApp("chrome"), [closeApp]);
  const closeExplorerWindow = useCallback(() => closeApp("explorer"), [closeApp]);
  const chrome = useChromeController(lang, closeChromeWindow);
  const explorer = useExplorerController(lang, "home", closeExplorerWindow);
  const terminal = useDesktopTerminal({
    lang,
    topZ: () => Math.max(...Object.values(wm.windows).map((w) => w.zIndex), currentTopWindowZ()),
  });

  const openChromeUrl = useCallback((url: string, title?: string) => {
    chrome.openUrl(url, title);
    openApp("chrome");
  }, [chrome, openApp]);

  const terminalRunRef = useRef(terminal.icon.run);
  terminalRunRef.current = terminal.icon.run;

  useEffect(() => {
    if (pending.length === 0) return;
    for (const cmd of pending) {
      if (cmd.kind === "open") openApp(cmd.app);
      else if (cmd.kind === "explorer") { explorer.navigateTo(cmd.folderId, "in"); openApp("explorer"); }
      else if (cmd.kind === "chromeSearch") { chrome.navigateActive(cmd.query); openApp("chrome"); }
      else if (cmd.kind === "chromeUrl") { chrome.openUrl(cmd.url, cmd.title); openApp("chrome"); }
      else if (cmd.kind === "saveNote") {
        explorer.saveNoteToDownloads(cmd.payload);
        onToast({ id: Date.now(), message: fr ? `« ${cmd.payload.title} » enregistré` : `“${cmd.payload.title}” saved`, durationMs: 4200 });
      } else if (cmd.kind === "terminal") {
        terminalRunRef.current(new DOMRect(0, 0, 1, 1));
      }
    }
    onDrainPending(pending.length);
  }, [pending, openApp, explorer, chrome, fr, onToast, onDrainPending]);

  const dockWindows = useMemo<readonly NativeDockWindow[]>(() => {
    const list: NativeDockWindow[] = [];
    for (const id of ["explorer", "chrome", "trash"] as const) {
      const win = wm.windows[id];
      if (win.open && !win.closing) list.push({ id, title: win.title, open: true, minimized: win.minimized, active: wm.activeApp === id });
    }
    return list.length ? list : NO_WINDOWS;
  }, [wm.windows, wm.activeApp]);

  const terminalOpen = Boolean(terminal.element);
  useEffect(() => {
    onDockState(dockWindows, terminalOpen);
  }, [dockWindows, terminalOpen, onDockState]);
  useEffect(() => () => onDockState(NO_WINDOWS, false), [onDockState]);
  useEffect(() => { onNodesChange(explorer.nodes); }, [explorer.nodes, onNodesChange]);

  const [draggingWin, setDraggingWin] = useState(false);
  const frame = (id: DesktopAppId) => ({
    win: wm.windows[id], active: wm.activeApp === id && !wm.windows[id].minimized, lang, customTitlebar: true,
    onFocus: () => wm.focus(id), onClose: () => wm.close(id), onMinimize: () => wm.minimize(id),
    onToggleMaximize: () => wm.toggleMaximize(id), onMove: (x: number, y: number) => wm.move(id, x, y),
    onResize: (w: number, h: number) => wm.resize(id, w, h), onDragStateChange: setDraggingWin,
  });

  return (
    <>
      {terminal.element}
      {wm.windows.explorer.open && (
        <WindowsWindow {...frame("explorer")} appIcon={<WinExplorerIcon size={16} />} titlebarContent={<ExplorerTabStrip controller={explorer} lang={lang} />}>
          <WindowsExplorerApp controller={explorer} lang={lang} onOpenUrl={openChromeUrl} />
        </WindowsWindow>
      )}
      {wm.windows.chrome.open && (
        <WindowsWindow {...frame("chrome")} appIcon={<ChromeLogoIcon size={16} />} titlebarContent={<ChromeTabStrip controller={chrome} lang={lang} />}>
          <WindowsChromeApp controller={chrome} lang={lang} draggingWindow={draggingWin} />
        </WindowsWindow>
      )}
      {wm.windows.trash.open && (
        <WindowsWindow {...frame("trash")} customTitlebar={false} appIcon={<WinTrashIcon size={16} />}>
          <WindowsTrashApp nodes={explorer.nodes} lang={lang} onRestore={explorer.restoreNode} onDeleteForever={explorer.deleteNodeById} onEmpty={explorer.emptyTrash} />
        </WindowsWindow>
      )}
    </>
  );
}

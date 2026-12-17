export type DesktopAppId = "chrome" | "explorer" | "trash";

export interface DesktopWindowState {
  id: DesktopAppId;
  title: string;
  open: boolean;
  minimized: boolean;
  maximized: boolean;
  zIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  closing?: boolean;
  /** Launch origin, from the window centre (px), and starting scale. */
  fromX?: number;
  fromY?: number;
  fromS?: number;
  /** Where the window flies when minimised: its taskbar button, from the window centre (px). */
  minX?: number;
  minY?: number;
}

export type DesktopFileExt = "md" | "txt" | "url" | "png" | "pdf" | "html" | "csv";
export type DesktopArtKey = "bloom-light" | "bloom-dark" | "wireframe";

export interface DesktopFileNode {
  id: string;
  name: string;
  kind: "folder" | "file";
  parentId: string | null;
  originalParentId?: string | null;
  ext?: DesktopFileExt;
  sizeLabel?: string;
  modified: string;
  content?: string;
  url?: string;
  accent?: string;
  art?: DesktopArtKey;
}

export type ChromeFaviconKind = "newtab" | "wiki" | "map" | "web" | "docs";

export interface ChromeTabState {
  id: string;
  title: string;
  url: string;
  history: string[];
  historyIndex: number;
  loading: boolean;
  faviconKind: ChromeFaviconKind;
}

export interface DesktopBridge {
  openChromeUrl: (url: string, title?: string) => void;
  openExplorerPath: (folderId: string) => void;
}

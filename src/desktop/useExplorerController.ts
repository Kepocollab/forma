import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createInitialFs, createNewNode, deleteFsNode, duplicateFsNode, emptyTrashNodes,
  getNodeById, localizeSystemNodes, moveFsNode, renameFsNode, restoreFsNode,
} from "./explorerFs";
import { addSavedNoteToFs, loadSavedDownloadNodes, syncSavedDownloadNodes, type SavedNotePayload } from "./savedNotes";
import { isPrivateFileName } from "./explorerLink";
import type { DesktopFileExt, DesktopFileNode } from "./desktopTypes";

export type ExplorerTab = { id: string; folderId: string; history: string[]; historyIndex: number };
export type NavDir = "forward" | "back" | "in";
export type ViewMode = "icons" | "details";

export interface ExplorerController {
  tabs: ExplorerTab[]; activeTabId: string; currentFolderId: string;
  navDirection: NavDir; navSeq: number; nodes: DesktopFileNode[];
  selectedId: string | null; viewMode: ViewMode; previewOpen: boolean; paneShown: boolean; search: string;
  setSearch: (q: string) => void; setViewMode: (m: ViewMode) => void;
  setPreviewOpen: (open: boolean) => void; setPaneShown: (open: boolean) => void;
  selectNode: (id: string | null) => void; openPreviewNode: (id: string) => void;
  navigateTo: (folderId: string, dir?: NavDir) => void;
  goBack: () => void; goForward: () => void; goUp: () => void;
  canBack: boolean; canForward: boolean; canUp: boolean;
  newTab: () => void; selectTab: (id: string) => void; closeTab: (id: string) => void;
  createItem: (kind: "folder" | "file", ext?: "txt" | "md") => void;
  renameNode: (id: string, nextName: string) => void; renameSelected: (nextName: string) => void;
  deleteSelected: () => void; copySelected: () => void; pasteHere: () => void; hasClipboard: boolean;
  updateContent?: (id: string, text: string) => void;
  moveNode: (id: string, targetParentId: string) => void; restoreNode: (id: string) => void;
  deleteNodeById: (id: string) => void; emptyTrash: () => void;
  addExternalFileToFolder: (file: File, folderId: string) => Promise<DesktopFileNode | null>;
  saveNoteToDownloads: (payload: SavedNotePayload) => DesktopFileNode;
}

const EXTS = ["md", "txt", "html", "csv", "pdf", "png", "url"];
const TEXT_EXTS = new Set(["md", "txt", "csv", "html", "json", "js", "ts", "css"]);
const PROTECTED_FOLDERS = new Set(["home", "thispc", "drive-c", "trash"]);
const nowStamp = (lang: "fr" | "en"): string => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  return lang === "fr" ? `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}` : `${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const makeTab = (id: string, folderId: string): ExplorerTab => ({ id, folderId, history: [folderId], historyIndex: 0 });
let tabSeed = 1;

export function useExplorerController(lang: "fr" | "en", initialFolderId = "home", onCloseWindow?: () => void): ExplorerController {
  const [nodes, setNodes] = useState<DesktopFileNode[]>(() => [...loadSavedDownloadNodes(), ...createInitialFs(lang)]);
  const [tabs, setTabs] = useState<ExplorerTab[]>(() => [makeTab("tab-1", initialFolderId)]);
  const [activeTabId, setActiveTabId] = useState("tab-1");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("icons");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [paneShown, setPaneShown] = useState(false);
  const [search, setSearch] = useState("");
  const [clipboardId, setClipboardId] = useState<string | null>(null);
  const [navDirection, setNavDirection] = useState<NavDir>("in");
  const [navSeq, setNavSeq] = useState(0);

  const nodesRef = useRef(nodes); nodesRef.current = nodes;
  const tabsRef = useRef(tabs); tabsRef.current = tabs;
  const activeTabRef = useRef(activeTabId); activeTabRef.current = activeTabId;
  const selectedRef = useRef(selectedId); selectedRef.current = selectedId;
  const clipRef = useRef(clipboardId); clipRef.current = clipboardId;
  const closeWinRef = useRef(onCloseWindow); closeWinRef.current = onCloseWindow;
  const langInitRef = useRef(lang);

  useEffect(() => { syncSavedDownloadNodes(nodes); }, [nodes]);
  useEffect(() => {
    if (langInitRef.current === lang) return;
    langInitRef.current = lang;
    setNodes((prev) => localizeSystemNodes(prev, lang));
  }, [lang]);

  const commitNodes = useCallback((next: DesktopFileNode[]) => {
    nodesRef.current = next;
    setNodes(next);
  }, []);

  const active = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0] ?? makeTab("tab-1", "home");
  const currentFolderId = active.folderId;
  const currentFolderRef = useRef(currentFolderId); currentFolderRef.current = currentFolderId;
  const parentId = getNodeById(nodes, currentFolderId)?.parentId ?? null;

  const bump = useCallback((dir: NavDir) => {
    setNavDirection(dir);
    setNavSeq((seq) => seq + 1);
    setSearch("");
    selectedRef.current = null;
    setSelectedId(null);
    setPaneShown(false);
  }, []);

  const selectNode = useCallback((id: string | null) => {
    selectedRef.current = id;
    setSelectedId(id);
  }, []);

  const openPreviewNode = useCallback((id: string) => {
    selectedRef.current = id;
    setSelectedId(id);
    setPaneShown(true);
  }, []);

  const navigateTo = useCallback((folderId: string, dir: NavDir = "in") => {
    bump(dir);
    const tabId = activeTabRef.current;
    setTabs((list) => list.map((tab) => {
      if (tab.id !== tabId || tab.folderId === folderId) return tab;
      const history = [...tab.history.slice(0, tab.historyIndex + 1), folderId];
      return { ...tab, folderId, history, historyIndex: history.length - 1 };
    }));
  }, [bump]);

  const shift = useCallback((delta: number, dir: "back" | "forward") => {
    bump(dir);
    const tabId = activeTabRef.current;
    setTabs((list) => list.map((tab) => {
      if (tab.id !== tabId) return tab;
      const index = tab.historyIndex + delta;
      const folderId = tab.history[index];
      return folderId ? { ...tab, folderId, historyIndex: index } : tab;
    }));
  }, [bump]);

  const goBack = useCallback(() => shift(-1, "back"), [shift]);
  const goForward = useCallback(() => shift(1, "forward"), [shift]);
  const goUp = useCallback(() => {
    const pid = getNodeById(nodesRef.current, currentFolderRef.current)?.parentId;
    if (pid) navigateTo(pid, "back");
  }, [navigateTo]);

  const newTab = useCallback(() => {
    tabSeed += 1;
    const id = `tab-${tabSeed}`;
    setTabs((list) => [...list, makeTab(id, "home")]);
    activeTabRef.current = id;
    setActiveTabId(id);
    bump("in");
  }, [bump]);

  const selectTab = useCallback((id: string) => {
    activeTabRef.current = id;
    setActiveTabId(id);
    bump("in");
  }, [bump]);

  const closeTab = useCallback((id: string) => {
    const curTabs = tabsRef.current;
    if (curTabs.length === 1) {
      if (closeWinRef.current) {
        closeWinRef.current();
        setTabs([makeTab("tab-1", "home")]);
        activeTabRef.current = "tab-1";
        setActiveTabId("tab-1");
        bump("back");
        return;
      }
      navigateTo("home", "back");
      return;
    }
    const index = curTabs.findIndex((tab) => tab.id === id);
    const rest = curTabs.filter((tab) => tab.id !== id);
    if (id === activeTabRef.current) {
      const nextId = rest[Math.max(0, index - 1)]?.id ?? rest[0]?.id ?? "tab-1";
      activeTabRef.current = nextId;
      setActiveTabId(nextId);
      bump("in");
    }
    setTabs(rest);
  }, [bump, navigateTo]);

  const createItem = useCallback((kind: "folder" | "file", ext: "txt" | "md" = "txt") => {
    const curFolder = currentFolderRef.current;
    const target = PROTECTED_FOLDERS.has(curFolder) ? "desktop" : curFolder;
    const result = createNewNode(nodesRef.current, target, kind, lang, ext);
    commitNodes(result.nodes);
    setSearch("");
    if (target !== curFolder) navigateTo(target, "in");
    selectNode(result.created.id);
  }, [commitNodes, lang, navigateTo, selectNode]);

  const renameNode = useCallback((id: string, nextName: string) => {
    commitNodes(renameFsNode(nodesRef.current, id, nextName));
  }, [commitNodes]);
  const renameSelected = useCallback((nextName: string) => {
    if (selectedRef.current) renameNode(selectedRef.current, nextName);
  }, [renameNode]);
  const deleteNodeById = useCallback((id: string) => {
    commitNodes(deleteFsNode(nodesRef.current, id));
    if (selectedRef.current === id) selectNode(null);
  }, [commitNodes, selectNode]);
  const deleteSelected = useCallback(() => {
    if (selectedRef.current) deleteNodeById(selectedRef.current);
  }, [deleteNodeById]);
  const moveNode = useCallback((id: string, targetParentId: string) => commitNodes(moveFsNode(nodesRef.current, id, targetParentId)), [commitNodes]);
  const restoreNode = useCallback((id: string) => commitNodes(restoreFsNode(nodesRef.current, id)), [commitNodes]);
  const emptyTrash = useCallback(() => {
    const next = emptyTrashNodes(nodesRef.current);
    commitNodes(next);
    if (selectedRef.current && !next.some((node) => node.id === selectedRef.current)) selectNode(null);
  }, [commitNodes, selectNode]);

  const addExternalFileToFolder = useCallback(async (file: File, folderId: string): Promise<DesktopFileNode | null> => {
    const folder = getNodeById(nodesRef.current, folderId);
    if (!folder || folder.kind !== "folder") return null;
    const rawExt = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase() : "";
    const ext = (EXTS.includes(rawExt) ? rawExt : "txt") as DesktopFileExt;
    const privateFile = isPrivateFileName(file.name);
    let content: string | undefined;
    if (!privateFile && TEXT_EXTS.has(rawExt)) {
      try { content = await file.text(); } catch { content = ""; }
    }
    if (!getNodeById(nodesRef.current, folderId)) return null;
    const bytes = content !== undefined ? new TextEncoder().encode(content).length : file.size, fr = lang === "fr";
    const sizeLabel = bytes < 1024 ? (fr ? `${bytes} octets` : `${bytes} bytes`) : fr ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
    // Private dropped files never use the `dl-note-` prefix so localStorage sync skips them.
    const prefix = privateFile ? "local-priv-" : "dl-note-";
    const node: DesktopFileNode = { id: `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: file.name, kind: "file", parentId: folderId, ext, sizeLabel, modified: nowStamp(lang), ...(content !== undefined ? { content } : {}) };
    commitNodes([node, ...nodesRef.current]);
    return node;
  }, [commitNodes, lang]);

  const copySelected = useCallback(() => { if (selectedRef.current) setClipboardId(selectedRef.current); }, []);
  const pasteHere = useCallback(() => {
    const clip = clipRef.current;
    if (!clip) return;
    const curFolder = currentFolderRef.current;
    const target = PROTECTED_FOLDERS.has(curFolder) ? undefined : curFolder;
    commitNodes(duplicateFsNode(nodesRef.current, clip, target, lang));
    bump("in");
  }, [bump, commitNodes, lang]);
  const updateContent = useCallback((id: string, text: string) => {
    commitNodes(nodesRef.current.map((node) => (node.id === id ? { ...node, content: text } : node)));
  }, [commitNodes]);
  const saveNoteToDownloads = useCallback((payload: SavedNotePayload): DesktopFileNode => {
    const res = addSavedNoteToFs(nodesRef.current, payload, lang);
    commitNodes(res.nodes);
    return res.created;
  }, [commitNodes, lang]);

  return useMemo<ExplorerController>(() => ({
    tabs, activeTabId, currentFolderId, navDirection, navSeq, nodes, selectedId, viewMode, previewOpen, paneShown, search,
    setSearch, setViewMode, setPreviewOpen, setPaneShown, selectNode, openPreviewNode, navigateTo, goBack, goForward, goUp,
    canBack: active.historyIndex > 0, canForward: active.historyIndex < active.history.length - 1, canUp: Boolean(parentId),
    newTab, selectTab, closeTab, createItem, renameNode, renameSelected, deleteSelected, copySelected, pasteHere,
    hasClipboard: Boolean(clipboardId), updateContent, moveNode, restoreNode, deleteNodeById, emptyTrash,
    addExternalFileToFolder, saveNoteToDownloads,
  }), [
    tabs, activeTabId, currentFolderId, navDirection, navSeq, nodes, selectedId, viewMode, previewOpen, paneShown, search,
    active.historyIndex, active.history.length, parentId, clipboardId, selectNode, openPreviewNode, navigateTo,
    goBack, goForward, goUp, newTab, selectTab, closeTab, createItem, renameNode, renameSelected, deleteSelected,
    copySelected, pasteHere, updateContent, moveNode, restoreNode, deleteNodeById, emptyTrash, addExternalFileToFolder, saveNoteToDownloads,
  ]);
}

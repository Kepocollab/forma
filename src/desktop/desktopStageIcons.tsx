import { FileText, Image, Link2 } from "lucide-react";
import type { DragEvent as ReactDragEvent } from "react";
import type { DesktopAppId, DesktopFileNode } from "./desktopTypes";
import type { DesktopIconItem } from "./DesktopIcons";
import type { ExplorerController } from "./useExplorerController";
import { ChromeLogoIcon, WinExplorerIcon, WinFolderIcon, WinPcIcon, WinTrashIcon } from "./WinIcons";
import { DESKTOP_FILE_MIME, desktopFileNodeToFile } from "./desktopTools";
import { isInsideStageZone, STAGE_INTERACTIVE_ZONES } from "./useMarquee";
import type { HomeSourceProps } from "@/components/HomeCanvas";
import { DesktopCreationsIcon } from "@/components/creations/SavedFolderIcon";
import { openCreationsFolder } from "@/storage/savedCreations";

function DesktopFileGlyph({ node }: { node: DesktopFileNode }) {
  if (node.kind === "folder") return <WinFolderIcon size={44} />;
  const Icon = node.ext === "url" ? Link2 : node.ext === "png" ? Image : FileText;
  return (
    <span className="wd-ex-page" data-ext={node.ext ?? "txt"} style={{ width: 42, height: 42 }}>
      <Icon size={22} strokeWidth={1.75} />
    </span>
  );
}

export function buildDesktopIcons(
  nodes: readonly DesktopFileNode[],
  fr: boolean,
  openExplorerFolder: (folderId: string, from?: DOMRect) => void,
  openApp: (id: DesktopAppId, from?: DOMRect | null) => void,
  openChromeUrl: (url: string, title?: string) => void,
  openDesktopFile: (node: DesktopFileNode, from?: DOMRect) => void,
): DesktopIconItem[] {
  const system: DesktopIconItem[] = [
    { id: "thispc", label: fr ? "Ce PC" : "This PC", icon: <WinPcIcon size={44} />, run: (from) => openExplorerFolder("thispc", from) },
    { id: "chrome", label: "Google Chrome", icon: <ChromeLogoIcon size={40} />, run: (from) => openApp("chrome", from) },
    { id: "explorer", label: fr ? "Explorateur" : "File Explorer", icon: <WinExplorerIcon size={44} />, run: (from) => openExplorerFolder("home", from) },
    { id: "documents", label: "Documents", icon: <WinFolderIcon size={44} badge="doc" />, run: (from) => openExplorerFolder("documents", from) },
    { id: "creations", label: fr ? "Créations" : "Saved", singleClick: true, icon: <DesktopCreationsIcon />, run: (from) => openCreationsFolder(from) },
    { id: "trash", label: fr ? "Corbeille" : "Recycle Bin", icon: <WinTrashIcon size={44} />, run: (from) => openApp("trash", from) },
  ];
  const userItems: DesktopIconItem[] = nodes
    .filter((node) => node.parentId === "desktop")
    .map((node) => ({
      id: `fs-${node.id}`,
      fileId: node.id,
      label: node.name,
      icon: <DesktopFileGlyph node={node} />,
      run: (from) => {
        if (node.kind === "folder") openExplorerFolder(node.id, from);
        else if (node.ext === "url" && node.url) openChromeUrl(node.url, node.name);
        else openDesktopFile(node, from);
      },
    }));
  return [...system, ...userItems];
}

export function hasDesktopStageDrag(data: DataTransfer | null): boolean {
  if (!data) return false;
  const types = Array.from(data.types ?? []);
  return types.includes(DESKTOP_FILE_MIME) || types.includes("Files");
}

export const STAGE_DROP_BLOCKERS = `${STAGE_INTERACTIVE_ZONES}, [data-testid="desktop-icon-trash"], [data-testid="desktop-companion-orb"]`;

export function handleDesktopStageDrop(event: ReactDragEvent<HTMLDivElement>, explorer: ExplorerController): void {
  if (isInsideStageZone(event.target, STAGE_DROP_BLOCKERS)) return;
  const data = event.dataTransfer;
  const nodeId = typeof data.getData === "function" ? data.getData(DESKTOP_FILE_MIME) : "";
  const files = Array.from(data.files ?? []);
  if (!nodeId && files.length === 0) return;
  event.preventDefault();
  if (nodeId) explorer.moveNode(nodeId, "desktop");
  else files.forEach((file) => { void explorer.addExternalFileToFolder(file, "desktop"); });
}

export function sendDesktopFileToAvatar(node: DesktopFileNode | undefined, sourceSlot?: HomeSourceProps): void {
  if (!node || !sourceSlot || typeof DataTransfer === "undefined") return;
  const transfer = new DataTransfer();
  transfer.items.add(desktopFileNodeToFile(node));
  sourceSlot.composer.onAddFiles(transfer.files);
}

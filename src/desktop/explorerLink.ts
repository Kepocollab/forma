/**
 * Read-only summary of what the Explorer window shows, for the link AI: breadcrumb path,
 * folder/file counts, up to 24 visible items (type, size, date), and an excerpt of the
 * selected text-like file (txt, md, csv, json), with secret strings redacted. Never mutates
 * the filesystem and exposes no write/delete action.
 */
import type { DesktopFileNode } from "./desktopTypes";
import { fileTypeLabel, getBreadcrumbs, getFolderChildren, getNodeById } from "./explorerFs";
import { redactSecrets } from "./link/windowBlocks";

export interface ExplorerLinkSummary { readonly place: string; readonly text: string }

const MAX_ITEMS = 24, MAX_EXCERPT = 1200;
const TEXT_EXTS = new Set(["txt", "md", "csv"]);
const PRIVATE_NAME = /(?:^\.env|private|secret|password|credential|token)/i;

function isTextFile(node: DesktopFileNode): boolean {
  const ext = (node.ext ?? "").toLowerCase(), name = node.name.toLowerCase();
  return TEXT_EXTS.has(ext) || name.endsWith(".json") || name.endsWith(".txt");
}

export function buildExplorerLinkSummary(
  nodes: DesktopFileNode[],
  currentFolderId: string,
  selectedId: string | null,
  lang: "fr" | "en",
): ExplorerLinkSummary {
  const fr = lang === "fr";
  const crumbs = getBreadcrumbs(nodes, currentFolderId);
  const place = crumbs.map((crumb) => crumb.name).join(" / ") || (fr ? "Explorateur" : "Explorer");
  const items = getFolderChildren(nodes, currentFolderId);
  const folders = items.filter((node) => node.kind === "folder"), files = items.filter((node) => node.kind === "file");
  const lines: string[] = [
    fr ? `Dossier : ${place}` : `Folder: ${place}`,
    fr ? `${folders.length} dossier(s), ${files.length} fichier(s)` : `${folders.length} folder(s), ${files.length} file(s)`,
  ];
  for (const node of items.slice(0, MAX_ITEMS)) {
    const meta = [fileTypeLabel(node, lang), node.sizeLabel, node.modified].filter((part) => Boolean(part && part.trim())).join(" · ");
    lines.push(`${node.kind === "folder" ? (fr ? "[Dossier]" : "[Folder]") : `[${node.ext?.toUpperCase() ?? (fr ? "FICHIER" : "FILE")}]`} ${node.name}${meta ? ` — ${meta}` : ""}`);
  }
  if (items.length > MAX_ITEMS) lines.push(fr ? `… et ${items.length - MAX_ITEMS} autre(s)` : `… and ${items.length - MAX_ITEMS} more`);
  const selected = selectedId ? getNodeById(nodes, selectedId) : undefined;
  if (selected && selected.kind === "file" && !PRIVATE_NAME.test(selected.name) && isTextFile(selected) && typeof selected.content === "string" && selected.content.trim()) {
    const excerpt = redactSecrets(selected.content.trim()).slice(0, MAX_EXCERPT);
    lines.push("", fr ? `Contenu de « ${selected.name} » :` : `Content of "${selected.name}":`, excerpt);
  }
  return { place, text: lines.join("\n") };
}

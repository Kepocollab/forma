/**
 * Read-only summary of what the Explorer window shows, for the link AI: breadcrumb path,
 * folder/file counts, up to 24 visible items (respecting active search), and an excerpt of
 * the selected text-like file (txt, md, csv, json, js, ts, css), with secret strings
 * redacted and private files excluded from both listing and excerpts. Never mutates the
 * filesystem and exposes no write/delete action.
 */
import type { DesktopFileNode } from "./desktopTypes";
import { fileTypeLabel, getBreadcrumbs, getFolderChildren, getNodeById } from "./explorerFs";
import { isPrivateLinkPath, redactSecrets } from "./link/windowPrivacy";

export interface ExplorerLinkSummary { readonly place: string; readonly text: string }

const MAX_ITEMS = 24, MAX_EXCERPT = 1200;
const TEXT_EXTS = new Set(["txt", "md", "csv"]);
const EXTRA_TEXT_SUFFIX = /\.(?:json|txt|md|csv|js|ts|css)$/i;
const PRIVATE_NAME_RE =
  /(?:^\.env(?:\.(?!example$|sample$|template$).+)?$|\.env$|private|prive|secret|password|passwd|credential|identifiant|mot[_ -]?de[_ -]?passe|\bmdp\b|token|api[_ -]?key|apikey|cle[_ -]?api|id_(?:rsa|dsa|ecdsa|ed25519)|^\.(?:npmrc|netrc|pypirc|pgpass)|\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$|^auth\.json$)/i;

function foldDiacritics(raw: string): string {
  return raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** True when a filename looks sensitive/private (EN/FR keywords, .env, keys, keystores). */
export function isPrivateFileName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (isPrivateLinkPath(trimmed)) return true;
  return PRIVATE_NAME_RE.test(foldDiacritics(trimmed));
}

function isTextFile(node: DesktopFileNode): boolean {
  const ext = (node.ext ?? "").toLowerCase();
  if (ext === "html" || ext === "pdf" || ext === "png" || ext === "url") return false;
  return TEXT_EXTS.has(ext) || EXTRA_TEXT_SUFFIX.test(node.name);
}

function displayTag(node: DesktopFileNode, fr: boolean): string {
  if (node.kind === "folder") return fr ? "[Dossier]" : "[Folder]";
  if (node.name.toLowerCase().endsWith(".json")) return "[JSON]";
  return `[${node.ext?.toUpperCase() ?? (fr ? "FICHIER" : "FILE")}]`;
}

export function buildExplorerLinkSummary(
  nodes: DesktopFileNode[],
  currentFolderId: string,
  selectedId: string | null,
  lang: "fr" | "en",
  search = "",
): ExplorerLinkSummary {
  const fr = lang === "fr";
  const query = search.trim();
  const crumbs = getBreadcrumbs(nodes, currentFolderId);
  const basePlace = crumbs.map((crumb) => crumb.name).join(" / ") || (fr ? "Explorateur" : "Explorer");
  const place = query ? `${basePlace} · "${query}"` : basePlace;
  const rawItems = getFolderChildren(nodes, currentFolderId, query);
  const visible = rawItems.filter((node) => node.id !== "drive-c" || Boolean(query));
  const safeItems = visible.filter((node) => node.kind === "folder" || !isPrivateFileName(node.name));
  const hiddenCount = visible.length - safeItems.length;
  const folders = safeItems.filter((node) => node.kind === "folder");
  const files = safeItems.filter((node) => node.kind === "file");
  const lines: string[] = [
    query
      ? (fr ? `Dossier : ${basePlace} (recherche : « ${query} »)` : `Folder: ${basePlace} (search: "${query}")`)
      : (fr ? `Dossier : ${basePlace}` : `Folder: ${basePlace}`),
    fr ? `${folders.length} dossier(s), ${files.length} fichier(s)` : `${folders.length} folder(s), ${files.length} file(s)`,
  ];
  for (const node of safeItems.slice(0, MAX_ITEMS)) {
    const meta = [fileTypeLabel(node, lang), node.sizeLabel, node.modified]
      .filter((part) => Boolean(part && part.trim()))
      .join(" · ");
    lines.push(`${displayTag(node, fr)} ${node.name}${meta ? ` — ${meta}` : ""}`);
  }
  if (safeItems.length > MAX_ITEMS) {
    lines.push(fr ? `… et ${safeItems.length - MAX_ITEMS} autre(s)` : `… and ${safeItems.length - MAX_ITEMS} more`);
  }
  if (hiddenCount > 0) {
    lines.push(fr ? `${hiddenCount} fichier(s) privé(s) masqué(s)` : `${hiddenCount} private file(s) hidden`);
  }
  const selected = selectedId ? getNodeById(nodes, selectedId) : undefined;
  const selectedVisible = selected && safeItems.some((node) => node.id === selected.id);
  if (
    selected && selectedVisible && selected.kind === "file"
    && !isPrivateFileName(selected.name) && isTextFile(selected)
    && typeof selected.content === "string" && selected.content.trim()
  ) {
    const excerpt = redactSecrets(selected.content.trim()).slice(0, MAX_EXCERPT);
    lines.push("", fr ? `Contenu de « ${selected.name} » :` : `Content of "${selected.name}":`, excerpt);
  }
  return { place, text: lines.join("\n") };
}

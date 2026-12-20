/**
 * Read-only summary of what the Explorer window shows, for the link AI: selected file excerpt
 * placed first (txt, md, csv, json, js, ts, css, readable pdf/html) so it is never truncated,
 * followed by breadcrumb path, folder/file counts, and up to 24 visible items, with secrets
 * redacted and private files excluded. Never mutates the filesystem or exposes write actions.
 */
import type { DesktopFileNode } from "./desktopTypes";
import { fileTypeLabel, getBreadcrumbs, getFolderChildren, getNodeById } from "./explorerFs";
import { isPrivateLinkPath, redactSecrets } from "./link/windowPrivacy";

export interface ExplorerLinkSummary { readonly place: string; readonly text: string }

const MAX_ITEMS = 24, MAX_EXCERPT = 1600;
const TEXT_EXTS = new Set(["txt", "md", "csv", "pdf", "html"]);
const EXTRA_TEXT_SUFFIX = /\.(?:json|txt|md|csv|js|ts|css|pdf|html?)$/i;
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
  if (ext === "png" || ext === "url") return false;
  return TEXT_EXTS.has(ext) || EXTRA_TEXT_SUFFIX.test(node.name);
}

function stripHtmlToText(raw: string): string {
  return raw
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<(?:br|\/(?:p|div|h[1-6]|li|article|section|header|tr|title))\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function readableContentOf(node: DesktopFileNode): string {
  if (typeof node.content !== "string") return "";
  const raw = node.content.trim();
  if (!raw || /^%PDF-|\u0000/.test(raw)) return "";
  const ext = (node.ext ?? "").toLowerCase();
  if (ext === "html" || /\.html?$/i.test(node.name)) return stripHtmlToText(raw);
  return raw;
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
  const lines: string[] = [];
  const selected = selectedId ? getNodeById(nodes, selectedId) : undefined;
  const selectedVisible = selected && safeItems.some((node) => node.id === selected.id);
  if (selected && selectedVisible && selected.kind === "file" && !isPrivateFileName(selected.name) && isTextFile(selected)) {
    const readable = readableContentOf(selected);
    if (readable) {
      const excerpt = redactSecrets(readable).slice(0, MAX_EXCERPT);
      lines.push(fr ? `Contenu de « ${selected.name} » :` : `Content of "${selected.name}":`, excerpt, "");
    }
  }
  lines.push(
    query
      ? (fr ? `Dossier : ${basePlace} (recherche : « ${query} »)` : `Folder: ${basePlace} (search: "${query}")`)
      : (fr ? `Dossier : ${basePlace}` : `Folder: ${basePlace}`),
    fr ? `${folders.length} dossier(s), ${files.length} fichier(s)` : `${folders.length} folder(s), ${files.length} file(s)`,
  );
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
  return { place, text: lines.join("\n") };
}

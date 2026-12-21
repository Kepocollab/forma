import type { DesktopFileExt, DesktopFileNode } from "./desktopTypes";
import { getSeedContent } from "./explorerSeedContent";

const stampFor = (lang: "fr" | "en", day: string, month: string, year: string, time: string): string =>
  lang === "fr" ? `${day}/${month}/${year} ${time}` : `${month}/${day}/${year} ${time}`;
const STAMP_FR = "14/12/2026 09:48";
const STAMP_EN = "12/14/2026 09:48";

const folder = (id: string, name: string, parentId: string | null, modified: string): DesktopFileNode =>
  ({ id, name, kind: "folder", parentId, modified });

const file = (
  id: string,
  name: string,
  parentId: string,
  ext: DesktopFileExt,
  sizeLabel: string,
  modified: string,
  extra: Partial<DesktopFileNode> = {},
): DesktopFileNode => ({ id, name, kind: "file", parentId, ext, sizeLabel, modified, ...extra });

export function getNodeById(nodes: DesktopFileNode[], id: string): DesktopFileNode | undefined {
  return nodes.find((node) => node.id === id);
}

export function createInitialFs(lang: "fr" | "en"): DesktopFileNode[] {
  const fr = lang === "fr";
  const stamp = fr ? STAMP_FR : STAMP_EN;
  const s = getSeedContent(lang);
  const sz = (n: string, unit: "KB" | "MB" | "GB") =>
    fr ? `${n.replace(".", ",")} ${unit === "KB" ? "Ko" : unit === "MB" ? "Mo" : "Go"}` : `${n} ${unit}`;
  return [
    folder("thispc", fr ? "Ce PC" : "This PC", null, stamp),
    folder("home", fr ? "Accueil" : "Home", null, stamp),
    { id: "drive-c", name: fr ? "Disque local (C:)" : "Local Disk (C:)", kind: "folder", parentId: "thispc", modified: "", sizeLabel: sz("476", "GB") },
    folder("desktop", fr ? "Bureau" : "Desktop", "thispc", stampFor(lang, "14", "12", "2026", "08:12")),
    folder("downloads", fr ? "Téléchargements" : "Downloads", "thispc", stampFor(lang, "13", "12", "2026", "18:04")),
    folder("documents", "Documents", "thispc", stampFor(lang, "14", "12", "2026", "09:42")),
    folder("pictures", fr ? "Images" : "Pictures", "thispc", stampFor(lang, "12", "12", "2026", "20:15")),
    folder("trash", fr ? "Corbeille" : "Recycle Bin", null, stamp),
    folder("doc-projets", fr ? "Projets" : "Projects", "documents", stampFor(lang, "14", "12", "2026", "09:10")),
    folder("doc-notes", "Notes", "documents", stampFor(lang, "13", "12", "2026", "22:48")),
    file("doc-daily-notes", fr ? "Carnet_Jour.html" : "Daily_Notes.html", "documents", "html", sz("3", "KB"), stampFor(lang, "14", "12", "2026", "09:44"), { content: s.dailyNotesHtml }),
    file("doc-roadmap", "Roadmap_TRAIT.md", "documents", "md", sz("2", "KB"), stampFor(lang, "14", "12", "2026", "09:42"), { content: s.roadmap }),
    file("doc-budget", "Budget_Q4.txt", "documents", "txt", sz("1", "KB"), stampFor(lang, "13", "12", "2026", "16:20"), { content: s.budget }),
    file("doc-wiki", fr ? "Wikipédia_Favori.url" : "Wikipedia.url", "documents", "url", sz("1", "KB"), stampFor(lang, "11", "12", "2026", "11:05"), { url: fr ? "https://fr.wikipedia.org/wiki/Wikip%C3%A9dia:Accueil_principal" : "https://en.wikipedia.org/wiki/Main_Page" }),
    file("doc-portfolio", "Portfolio_TRAIT.html", "documents", "html", sz("4", "KB"), stampFor(lang, "14", "12", "2026", "09:36"), { content: s.portfolioHtml }),
    file("doc-budget-csv", "Budget_Q4.csv", "documents", "csv", sz("1", "KB"), stampFor(lang, "14", "12", "2026", "09:38"), { content: s.budgetCsv }),
    file("doc-map", fr ? "Carte_Paris.url" : "Paris_Map.url", "documents", "url", sz("1", "KB"), stampFor(lang, "11", "12", "2026", "11:08"), { url: "https://www.openstreetmap.org/export/embed.html?bbox=2.26%2C48.815%2C2.415%2C48.902&layer=mapnik" }),
    file("proj-landing", "Landing_TRAIT.html", "doc-projets", "html", sz("5", "KB"), stampFor(lang, "14", "12", "2026", "09:10"), { content: s.landingHtml }),
    file("proj-architecture", "Architecture_Desktop.md", "doc-projets", "md", sz("3", "KB"), stampFor(lang, "14", "12", "2026", "08:55"), { content: s.architecture }),
    file("proj-checklist", fr ? "Checklist_Lancement.md" : "Launch_Checklist.md", "doc-projets", "md", sz("2", "KB"), stampFor(lang, "13", "12", "2026", "19:30"), { content: s.checklist }),
    file("proj-example", "Example_Site.url", "doc-projets", "url", sz("1", "KB"), stampFor(lang, "10", "12", "2026", "14:12"), { url: "https://example.com" }),
    file("note-ideas", fr ? "Idées_Matin.txt" : "Morning_Ideas.txt", "doc-notes", "txt", sz("1", "KB"), stampFor(lang, "13", "12", "2026", "07:41"), { content: s.ideas }),
    file("note-shortcuts", fr ? "Raccourcis_Windows.md" : "Windows_Shortcuts.md", "doc-notes", "md", sz("2", "KB"), stampFor(lang, "12", "12", "2026", "17:26"), { content: s.shortcuts }),
    file("pic-bloom-light", fr ? "TRAIT_Bloom_Clair.png" : "TRAIT_Bloom_Light.png", "pictures", "png", sz("248", "KB"), stampFor(lang, "12", "12", "2026", "20:15"), { accent: "#8CC7F2", art: "bloom-light" }),
    file("pic-bloom-dark", fr ? "TRAIT_Bloom_Sombre.png" : "TRAIT_Bloom_Dark.png", "pictures", "png", sz("232", "KB"), stampFor(lang, "12", "12", "2026", "20:16"), { accent: "#2C6E9B", art: "bloom-dark" }),
    file("pic-wireframe", fr ? "Wireframe_Bureau.png" : "Desktop_Wireframe.png", "pictures", "png", sz("186", "KB"), stampFor(lang, "12", "12", "2026", "20:18"), { accent: "#AFC0CE", art: "wireframe" }),
    file("dl-installer", fr ? "Installer_TRAIT_Win11.pdf" : "TRAIT_Installer_Win11.pdf", "downloads", "pdf", sz("1.8", "MB"), stampFor(lang, "13", "12", "2026", "18:04"), { content: s.installerPdf }),
    file("dl-archive", fr ? "Archive_Notes.txt" : "Notes_Archive.txt", "downloads", "txt", sz("4", "KB"), stampFor(lang, "11", "12", "2026", "09:32"), { content: s.archive }),
  ];
}

function descendants(nodes: DesktopFileNode[], rootId: string): DesktopFileNode[] {
  const found: DesktopFileNode[] = [];
  const queue: string[] = [rootId];
  for (let depth = 0; depth < 24 && queue.length > 0; depth += 1) {
    const current = queue.shift();
    if (!current) break;
    for (const node of nodes) {
      if (node.parentId === current) {
        found.push(node);
        if (node.kind === "folder") queue.push(node.id);
      }
    }
  }
  return found;
}

function isTrashed(nodes: DesktopFileNode[], node: DesktopFileNode): boolean {
  let current: DesktopFileNode | undefined = node;
  for (let depth = 0; current && depth < 24; depth += 1) {
    if (current.parentId === "trash") return true;
    current = current.parentId ? getNodeById(nodes, current.parentId) : undefined;
  }
  return false;
}

export function getFolderChildren(nodes: DesktopFileNode[], folderId: string, query = ""): DesktopFileNode[] {
  const q = query.trim().toLowerCase();
  let items: DesktopFileNode[];
  if (folderId === "home") {
    const pinned = ["desktop", "documents", "downloads", "pictures"]
      .map((id) => getNodeById(nodes, id))
      .filter((node): node is DesktopFileNode => Boolean(node));
    items = [...pinned, ...nodes.filter((node) => node.kind === "file" && !isTrashed(nodes, node)).slice(0, 5)];
  } else if (folderId === "thispc") {
    items = nodes.filter((node) => node.parentId === "thispc");
  } else if (folderId === "drive-c") {
    items = nodes.filter((node) => node.parentId === "thispc" && node.id !== "drive-c");
  } else {
    items = q ? descendants(nodes, folderId) : nodes.filter((node) => node.parentId === folderId);
  }
  const filtered = items.filter((node) => !q || node.name.toLowerCase().includes(q));
  if (folderId === "home" || folderId === "thispc" || folderId === "drive-c") return filtered;
  return [...filtered].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) : a.kind === "folder" ? -1 : 1));
}

export function getBreadcrumbs(nodes: DesktopFileNode[], folderId: string): { id: string; name: string }[] {
  const chain: DesktopFileNode[] = [];
  let current = getNodeById(nodes, folderId);
  for (let depth = 0; current && depth < 16; depth += 1) {
    chain.unshift(current);
    current = current.parentId ? getNodeById(nodes, current.parentId) : undefined;
  }
  return chain.map((node) => ({ id: node.id, name: node.name }));
}

function uniqueId(nodes: DesktopFileNode[], prefix: string): string {
  for (let index = 1; index < 1000; index += 1) {
    const id = `${prefix}-${index}`;
    if (!nodes.some((node) => node.id === id)) return id;
  }
  return `${prefix}-x`;
}

function uniqueName(nodes: DesktopFileNode[], parentId: string, base: string): string {
  if (!nodes.some((node) => node.parentId === parentId && node.name === base)) return base;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const tail = dot > 0 ? base.slice(dot) : "";
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${stem} (${index})${tail}`;
    if (!nodes.some((node) => node.parentId === parentId && node.name === candidate)) return candidate;
  }
  return base;
}

export function createNewNode(
  nodes: DesktopFileNode[],
  parentId: string,
  kind: "folder" | "file",
  lang: "fr" | "en",
  ext: "txt" | "md" = "txt",
): { nodes: DesktopFileNode[]; created: DesktopFileNode } {
  const fr = lang === "fr";
  const base = kind === "folder"
    ? (fr ? "Nouveau dossier" : "New folder")
    : ext === "md" ? (fr ? "Nouvelle note.md" : "New note.md") : `${fr ? "Nouveau document" : "New document"}.txt`;
  const stamp = fr ? STAMP_FR : STAMP_EN;
  const created: DesktopFileNode = kind === "folder"
    ? { id: uniqueId(nodes, "folder"), name: uniqueName(nodes, parentId, base), kind, parentId, modified: stamp }
    : { id: uniqueId(nodes, "file"), name: uniqueName(nodes, parentId, base), kind, parentId, ext, modified: stamp, sizeLabel: fr ? "0 octet" : "0 bytes", content: "" };
  return { nodes: [...nodes, created], created };
}

export function renameFsNode(nodes: DesktopFileNode[], id: string, nextName: string): DesktopFileNode[] {
  const name = nextName.trim();
  const target = getNodeById(nodes, id);
  if (!name || !target) return nodes;
  const others = nodes.filter((node) => node.id !== id);
  const finalName = target.parentId
    ? (others.some((node) => node.parentId === target.parentId && node.name.toLowerCase() === name.toLowerCase())
      ? uniqueName(others, target.parentId, name)
      : name)
    : name;
  return nodes.map((node) => (node.id === id ? { ...node, name: finalName } : node));
}

export function deleteFsNode(nodes: DesktopFileNode[], id: string): DesktopFileNode[] {
  const target = getNodeById(nodes, id);
  if (!target || !target.parentId || target.parentId === "thispc" || target.id === "trash") return nodes;
  if (target.parentId !== "trash") {
    const originalParentId = target.parentId;
    return nodes.map((node) => (node.id === id ? { ...node, parentId: "trash", originalParentId } : node));
  }
  const doomed = new Set([id]);
  for (let pass = 0; pass < 24; pass += 1) {
    for (const node of nodes) if (node.parentId && doomed.has(node.parentId)) doomed.add(node.id);
  }
  return nodes.filter((node) => !doomed.has(node.id));
}

export function restoreFsNode(nodes: DesktopFileNode[], id: string): DesktopFileNode[] {
  const target = getNodeById(nodes, id);
  if (!target || target.parentId !== "trash") return nodes;
  const parent = target.originalParentId ? getNodeById(nodes, target.originalParentId) : undefined;
  const valid = parent && parent.kind === "folder" && parent.id !== "trash" && parent.id !== "thispc" &&
    parent.id !== "drive-c" && parent.id !== "home" && !isTrashed(nodes, parent);
  const destination = valid && parent ? parent.id : "desktop";
  const name = uniqueName(nodes, destination, target.name);
  return nodes.map((node) => {
    if (node.id !== id) return node;
    const restored: DesktopFileNode = { ...node, parentId: destination, name };
    delete restored.originalParentId;
    return restored;
  });
}

export function emptyTrashNodes(nodes: DesktopFileNode[]): DesktopFileNode[] {
  const doomed = new Set(descendants(nodes, "trash").map((node) => node.id));
  return doomed.size === 0 ? nodes : nodes.filter((node) => !doomed.has(node.id));
}

export function moveFsNode(nodes: DesktopFileNode[], id: string, targetParentId: string): DesktopFileNode[] {
  const node = getNodeById(nodes, id);
  const target = getNodeById(nodes, targetParentId);
  if (!node || !node.parentId || !target || target.kind !== "folder") return nodes;
  if (node.parentId === targetParentId || node.id === "thispc" || node.id === "trash" || node.id === "drive-c") return nodes;
  if (targetParentId === "thispc" || targetParentId === "drive-c" || targetParentId === "home") return nodes;
  if (targetParentId !== "trash" && isTrashed(nodes, target)) return nodes;
  if (isSameOrInside(nodes, targetParentId, node.id)) return nodes;
  const originalParentId = node.parentId;
  const name = uniqueName(nodes, targetParentId, node.name);
  return nodes.map((item) => {
    if (item.id !== id) return item;
    const moved: DesktopFileNode = { ...item, parentId: targetParentId, name };
    if (targetParentId === "trash") moved.originalParentId = originalParentId;
    else delete moved.originalParentId;
    return moved;
  });
}

function copyLabel(name: string, lang: "fr" | "en" = "en"): string {
  const tag = lang === "fr" ? " - copie" : " - copy";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)}${tag}${name.slice(dot)}` : `${name}${tag}`;
}

function isSameOrInside(nodes: DesktopFileNode[], candidateId: string, ancestorId: string): boolean {
  for (let node = getNodeById(nodes, candidateId), depth = 0; node && depth < 24; depth += 1) {
    if (node.id === ancestorId) return true;
    node = node.parentId ? getNodeById(nodes, node.parentId) : undefined;
  }
  return false;
}

export function duplicateFsNode(nodes: DesktopFileNode[], id: string, targetParentId?: string, lang: "fr" | "en" = "en"): DesktopFileNode[] {
  const source = getNodeById(nodes, id);
  if (!source || !source.parentId || isTrashed(nodes, source)) return nodes;
  const parentId = targetParentId ?? source.parentId;
  if (isSameOrInside(nodes, parentId, source.id)) return nodes;
  const copies: DesktopFileNode[] = [];
  const clone = (node: DesktopFileNode, nextParentId: string): void => {
    const nextId = uniqueId([...nodes, ...copies], "copy");
    copies.push({ ...node, id: nextId, parentId: nextParentId, name: uniqueName([...nodes, ...copies], nextParentId, copyLabel(node.name, lang)) });
    nodes.filter((child) => child.parentId === node.id).forEach((child) => clone(child, nextId));
  };
  clone(source, parentId);
  return [...nodes, ...copies];
}

export function localizeSystemNodes(nodes: DesktopFileNode[], lang: "fr" | "en"): DesktopFileNode[] {
  const prev = new Map(createInitialFs(lang === "fr" ? "en" : "fr").map((n) => [n.id, n]));
  const next = new Map(createInitialFs(lang).map((n) => [n.id, n]));
  return nodes.map((node) => {
    const oldSeed = prev.get(node.id), newSeed = next.get(node.id);
    if (!oldSeed || !newSeed) return node;
    const patch: Partial<DesktopFileNode> = {};
    if (node.name === oldSeed.name) patch.name = newSeed.name;
    if (node.sizeLabel === oldSeed.sizeLabel) patch.sizeLabel = newSeed.sizeLabel;
    if (node.modified === oldSeed.modified) patch.modified = newSeed.modified;
    if (node.url === oldSeed.url && newSeed.url) patch.url = newSeed.url;
    if (node.content === oldSeed.content && newSeed.content !== undefined) patch.content = newSeed.content;
    return Object.keys(patch).length > 0 ? { ...node, ...patch } : node;
  });
}

export function fileTypeLabel(node: DesktopFileNode, lang: "fr" | "en"): string {
  const fr = lang === "fr";
  if (node.id === "drive-c") return fr ? "Disque local" : "Local disk";
  if (node.kind === "folder") return fr ? "Dossier de fichiers" : "File folder";
  switch (node.ext) {
    case "md": return fr ? "Document Markdown" : "Markdown document";
    case "txt": return node.name.endsWith(".json") ? (fr ? "Document JSON" : "JSON document") : (fr ? "Document texte" : "Text document");
    case "url": return fr ? "Raccourci Internet" : "Internet shortcut";
    case "png": return fr ? "Image PNG" : "PNG image";
    case "pdf": return fr ? "Document PDF" : "PDF document";
    case "html": return fr ? "Page HTML" : "HTML page";
    case "csv": return fr ? "Tableur CSV" : "CSV spreadsheet";
    default: return fr ? "Fichier" : "File";
  }
}

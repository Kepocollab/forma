import type { DesktopFileNode } from "./desktopTypes";
import type { NotebookState } from "@/openui/components/notebook/notebookModel";

export const SAVE_NOTE_EVENT = "forma:save-note-download";
const STORAGE_KEY = "forma-desktop-saved-notes-v1";
const NOTE_ID_PREFIX = "dl-note-";

export interface SavedNotePayload {
  title: string;
  filename: string;
  content: string;
}

function nowStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sizeLabelFor(text: string, lang: "fr" | "en"): string {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes < 1024) return lang === "fr" ? `${bytes} octets` : `${bytes} bytes`;
  return lang === "fr" ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function slugifyNoteFilename(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 44);
  return `${cleaned || "Note"}.md`;
}

export function formatNotebookMarkdown(state: NotebookState): SavedNotePayload | null {
  const sections: string[] = [];
  let primaryTitle = "";

  for (const page of state.pages) {
    const lines: string[] = [];
    const pageTitle = page.title.trim();
    if (!primaryTitle && pageTitle) primaryTitle = pageTitle;

    for (const row of page.rows) {
      const text = row.text.trim();
      if (!text) continue;
      if (row.kind === "section") lines.push("", `## ${text}`);
      else if (row.kind === "task") {
        const suffix = row.time ? ` · ${row.time}` : "";
        lines.push(`- [${row.done ? "x" : " "}] ${text}${suffix}`);
      } else lines.push(`- ${text}`);
    }

    const free = page.freeText.trim();
    if (free) lines.push("", free);

    if (lines.length > 0) {
      const heading = pageTitle ? `# ${pageTitle}\n\n` : "";
      sections.push(`${heading}${lines.join("\n").replace(/^\n+/, "")}`.trim());
    }
  }

  if (sections.length === 0) return null;
  const title = primaryTitle || "Note";
  return { title, filename: slugifyNoteFilename(title), content: `${sections.join("\n\n---\n\n")}\n` };
}

export function formatLooseSheetMarkdown(title: string, previewLines: readonly string[]): SavedNotePayload | null {
  const cleaned = previewLines.map((line) => line.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;
  const safeTitle = title.trim() || "Note";
  const body = cleaned.map((line) => (line.startsWith("• ") ? `- ${line.slice(2)}` : line)).join("\n");
  return { title: safeTitle, filename: slugifyNoteFilename(safeTitle), content: `# ${safeTitle}\n\n${body}\n` };
}

function uniqueDownloadName(nodes: DesktopFileNode[], base: string): string {
  if (!nodes.some((n) => n.parentId === "downloads" && n.name === base)) return base;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const tail = dot > 0 ? base.slice(dot) : "";
  for (let i = 2; i < 200; i += 1) {
    const candidate = `${stem} (${i})${tail}`;
    if (!nodes.some((n) => n.parentId === "downloads" && n.name === candidate)) return candidate;
  }
  return base;
}

export function addSavedNoteToFs(
  nodes: DesktopFileNode[],
  payload: SavedNotePayload,
  lang: "fr" | "en",
): { nodes: DesktopFileNode[]; created: DesktopFileNode } {
  const name = uniqueDownloadName(nodes, payload.filename);
  const created: DesktopFileNode = {
    id: `${NOTE_ID_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    kind: "file",
    parentId: "downloads",
    ext: "md",
    sizeLabel: sizeLabelFor(payload.content, lang),
    modified: nowStamp(),
    content: payload.content,
  };
  return { nodes: [created, ...nodes], created };
}

export function loadSavedDownloadNodes(): DesktopFileNode[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DesktopFileNode =>
        Boolean(item) && typeof item === "object" && typeof (item as DesktopFileNode).id === "string" && typeof (item as DesktopFileNode).name === "string",
    );
  } catch {
    return [];
  }
}

export function syncSavedDownloadNodes(nodes: DesktopFileNode[]): void {
  try {
    const saved = nodes.filter((n) => n.id.startsWith(NOTE_ID_PREFIX));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    /* Private browsing / storage quota */
  }
}

const explorerOrDockTarget = (): HTMLElement | null =>
  typeof document === "undefined"
    ? null
    : document.querySelector<HTMLElement>('[data-tb-app="explorer"] .wd-tb-icon')
      ?? document.querySelector<HTMLElement>('[data-testid="native-dock-handle"]');

export function pulseExplorerTaskbarIcon(): void {
  if (typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const icon = explorerOrDockTarget();
  if (!icon) return;
  icon.classList.add("is-receiving");
  window.setTimeout(() => icon.classList.remove("is-receiving"), 440);
  icon.animate(
    [
      { transform: "translate3d(0, 0, 0) scale(1)" },
      { transform: "translate3d(0, -5px, 0) scale(1.14)", offset: 0.35 },
      { transform: "translate3d(0, 1px, 0) scale(0.96)", offset: 0.72 },
      { transform: "translate3d(0, 0, 0) scale(1)" },
    ],
    { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
}

/** Flies a closing notebook or torn sheet smoothly into the taskbar Explorer icon (or native Forma dock). */
export function animateFlyToExplorer(el: HTMLElement | null, reduced: boolean): number {
  if (!el || reduced || typeof el.animate !== "function") {
    pulseExplorerTaskbarIcon();
    return 0;
  }
  const rect = el.getBoundingClientRect();
  const target = explorerOrDockTarget()?.getBoundingClientRect();
  const tx = target ? target.left + target.width / 2 : window.innerWidth * 0.5;
  const ty = target ? target.top + target.height / 2 : window.innerHeight - 24;
  const dx = tx - (rect.left + rect.width / 2);
  const dy = ty - (rect.top + rect.height / 2);
  const base = el.style.transform || "translate3d(0, 0, 0)";
  const midX = dx * 0.42;
  const midY = Math.min(dy * 0.32, dy * 0.32 - 22);

  el.style.pointerEvents = "none";
  el.animate(
    [
      { transform: `${base} scale(1)`, opacity: 1 },
      { transform: `${base} translate3d(${midX.toFixed(1)}px, ${midY.toFixed(1)}px, 0) scale(0.56) rotate(-3deg)`, opacity: 0.92, offset: 0.45 },
      { transform: `${base} translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(0.08) rotate(-6deg)`, opacity: 0 },
    ],
    { duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "forwards" },
  );
  window.setTimeout(pulseExplorerTaskbarIcon, 240);
  return 320;
}

export function emitSaveNoteToDownloads(payload: SavedNotePayload): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<SavedNotePayload>(SAVE_NOTE_EVENT, { detail: payload }));
}

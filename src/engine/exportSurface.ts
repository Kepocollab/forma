import type { SavedWorkspace } from "./workspaceStore";

const CHECK_ITEM = /CheckItem\("((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)",\s*(\$[A-Za-z_]\w*)/g;
const ACTION_LABEL = /ActionButton\("((?:[^"\\]|\\.)*)"/g;
const TABLE_PIPE = /\|/g;

function cleanText(value: string): string {
  return value.replace(/\\"/g, '"');
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return value.replace(TABLE_PIPE, "\\|");
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === null) return "—";
  try {
    return JSON.stringify(value).replace(TABLE_PIPE, "\\|");
  } catch {
    return "—";
  }
}

interface ChecklistLine {
  label: string;
  checked: boolean;
}

function extractChecklist(workspace: SavedWorkspace): ChecklistLine[] {
  const items: ChecklistLine[] = [];
  for (const match of workspace.code.matchAll(CHECK_ITEM)) {
    const label = match[2];
    const variable = match[3];
    if (!label || !variable) continue;
    items.push({ label: cleanText(label), checked: workspace.state[variable] === true });
  }
  return items;
}

function extractActions(code: string): string[] {
  const labels: string[] = [];
  for (const match of code.matchAll(ACTION_LABEL)) {
    const label = match[1];
    if (!label) continue;
    const cleaned = cleanText(label);
    if (!labels.includes(cleaned)) labels.push(cleaned);
  }
  return labels;
}

/** Crisp shareable Markdown: title, timestamp, live state, checklist, actions. */
export function buildMarkdownExport(workspace: SavedWorkspace): string {
  const lines: string[] = [];
  lines.push(`# ${workspace.title}`, "");
  const patches = workspace.patchCount === 1 ? "1 live patch" : `${workspace.patchCount} live patches`;
  lines.push(`_Exported ${new Date(workspace.updatedAt).toISOString()} · ${patches}_`, "");

  const entries = Object.entries(workspace.state);
  if (entries.length > 0) {
    lines.push("## Live parameters", "", "| Parameter | Value |", "| :--- | :--- |");
    for (const [key, value] of entries) lines.push(`| \`${key}\` | ${formatValue(value)} |`);
    lines.push("");
  }

  const checklist = extractChecklist(workspace);
  if (checklist.length > 0) {
    lines.push("## Checklist", "");
    for (const item of checklist) lines.push(`- [${item.checked ? "x" : " "}] ${item.label}`);
    lines.push("");
  }

  const actions = extractActions(workspace.code);
  if (actions.length > 0) {
    lines.push("## Next steps", "");
    for (const action of actions) lines.push(`- ${action}`);
    lines.push("");
  }

  lines.push("---", "", "Built with Forma · OpenUI Lang");
  return lines.join("\n");
}

/** Creates a Blob download without leaking the temporary object URL. */
export function downloadTextFile(filename: string, content: string, mime = "text/markdown;charset=utf-8"): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

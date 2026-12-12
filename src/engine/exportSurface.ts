import { utilityDetails } from "./utilitySummary";
import { sanitizeDecisionNote, type SavedWorkspace } from "./workspaceStore";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";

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

function codeBoolDefault(code: string, variable: string): boolean | null {
  const bare = variable.replace(/^\$/, "");
  const match = new RegExp(`\\$${bare}\\s*=(?!=)\\s*(true|false)`).exec(code);
  return match?.[1] === "true" ? true : match?.[1] === "false" ? false : null;
}

function humanizeKey(key: string): string {
  const bare = key.startsWith("$") ? key.slice(1) : key;
  const spaced = bare.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim();
  if (spaced.length === 0) return bare;
  return `${spaced.charAt(0).toUpperCase()}${spaced.slice(1)}`;
}

function isInternalKey(key: string): boolean {
  return key.startsWith("__") || key.includes("customCandidates");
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
    const fromState = workspace.state[variable];
    const checked = typeof fromState === "boolean" ? fromState : codeBoolDefault(workspace.code, variable) ?? false;
    items.push({ label: cleanText(label), checked });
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

/** Notion/Slack-ready Decision Brief: status, live verdict, assumptions and checklist. */
export function buildMarkdownExport(workspace: SavedWorkspace): string {
  const lines: string[] = [];
  lines.push(`# ${workspace.title}`, "");
  const facts = utilityDetails(workspace);
  if (facts) {
    const verdict = deriveWorkspaceVerdict(workspace);
    const fr = /\b(?:fr)\b/.test(workspace.code);
    const cell = (s: string) => formatValue(s.replace(/[\r\n]/g, " "));
    if (verdict.headline) lines.push(`> ${cell(verdict.headline)}`, "");
    if (facts.size) {
      lines.push(fr ? "| Détail | Valeur |" : "| Detail | Value |", "| :--- | :--- |");
      for (const [label, value] of facts) lines.push(`| ${cell(label)} | ${cell(value)} |`);
    }
    return lines.join("\n") + "\n";
  }
  const patches = workspace.patchCount === 1 ? "1 live patch" : `${workspace.patchCount} live patches`;
  const status = workspace.status === "locked" ? "Locked" : "Exploring";
  lines.push(`_Status: ${status} · Exported ${new Date(workspace.updatedAt).toISOString()} · ${patches}_`, "");

  const verdict = deriveWorkspaceVerdict(workspace);
  if (verdict.headline.length > 0 && verdict.headline !== workspace.title) {
    lines.push(`> **Verdict:** ${verdict.headline}`, "");
  }

  const note = sanitizeDecisionNote(workspace.note);
  if (note) lines.push("## Decision note", "", note, "");

  const entries = Object.entries(workspace.state).filter(([key]) => !isInternalKey(key));
  if (entries.length > 0) {
    lines.push("## Live assumptions", "", "| Assumption | Value |", "| :--- | :--- |");
    for (const [key, value] of entries) lines.push(`| ${humanizeKey(key)} | ${formatValue(value)} |`);
    lines.push("");
  }

  const checklist = extractChecklist(workspace);
  const done = checklist.filter((item) => item.checked).length;
  if (checklist.length > 0) {
    lines.push(`## Checklist (${done}/${checklist.length})`, "");
    for (const item of checklist) lines.push(`- [${item.checked ? "x" : " "}] ${item.label}`);
    lines.push("");
  }

  lines.push("## Next steps", "");
  const actions = extractActions(workspace.code);
  if (actions.length > 0) {
    for (const action of actions) lines.push(`- ${action}`);
  } else {
    const openItems = checklist.filter((item) => !item.checked);
    if (openItems.length > 0) {
      for (const item of openItems) lines.push(`- ${item.label}`);
    } else {
      lines.push("- Revisit the live assumptions above");
    }
  }
  lines.push("", "---", "", "Built with Forma · The Living Decision Studio (OpenUI Lang)");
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

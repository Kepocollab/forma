import { isElementNode } from "@openuidev/lang-core";
import { progressBoards } from "./boardProgress";
import { parseFormaProgram } from "./openuiParser";
import { readRefineProgram } from "./refineLists";
import { extractInstrumentFacts } from "./instrumentFacts";
import { utilityDetails } from "./utilitySummary";
import { sanitizeDecisionNote, type SavedWorkspace } from "./workspaceStore";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";

/** Keep the text recognizable to the export veto without making markup active. */
function literal(value: string): string {
  const line = value.replace(/[\r\n\u2028\u2029]+/gu, " ").trim();
  if (!/[_*\x60\[\]<>\\~@]|(?:https?:\/\/|www\.|mailto:)/iu.test(line)) return line;
  const width = (line.match(/\x60+/gu) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = String.fromCharCode(96).repeat(width + 1);
  const pad = line.startsWith("\x60") || line.endsWith("\x60") ? " " : "";
  return fence + pad + line + pad + fence;
}

function checklistWorkspace(workspace: SavedWorkspace) {
  const boards = progressBoards(workspace);
  if (boards.length || workspace.scenarioId !== "subscriptions") return boards;
  // Older subscriptions files predate Surface. Restore only the one named
  // board, not loose CheckItem declarations or names mentioned in text.
  const tree = readRefineProgram(workspace.code);
  if (tree.has("root")) return boards;
  const old = [...tree].filter(([, entry]) => entry.node.k === "Comp" && entry.node.name === "ChecklistBoard");
  const id = old.length === 1 ? old[0]?.[0] : undefined;
  if (!id || !/^[A-Za-z_]\w*$/u.test(id)) return boards;
  const missing = Object.entries(workspace.state).flatMap(([key, value]) =>
    /^\$[A-Za-z_]\w*$/u.test(key) && typeof value === "boolean" && !tree.has(key) ? [key + " = " + String(value)] : []);
  return progressBoards({ ...workspace, code: ["root = Surface([" + id + "])", ...missing, workspace.code].join("\n") });
}

function extractActions(code: string): string[] {
  const labels = new Set<string>();
  function visit(node: unknown) {
    if (!isElementNode(node)) return;
    if (node.typeName === "ActionButton") {
      if (typeof node.props.label === "string" && node.props.label.trim()) labels.add(node.props.label);
      return;
    }
    const children = node.typeName === "Surface" || node.typeName === "SectionGrid" ? node.props.children
      : node.typeName === "ControlPanel" || node.typeName === "ActionStrip" ? node.props.items : undefined;
    if (Array.isArray(children)) children.forEach(visit);
  }
  visit(parseFormaProgram(code).root);
  return [...labels];
}

function appendProgress(lines: string[], boards: ReturnType<typeof progressBoards>, fr: boolean) {
  for (const { title, tool, rows } of boards) {
    const done = rows.filter(row => row.checked).length;
    const kind = tool === "checklist" ? fr ? "Liste" : "Checklist" : fr ? "Frise" : "Timeline";
    const name = literal(title);
    lines.push("## " + kind + " (" + done + "/" + rows.length + ")" + (name ? " · " + name : ""), "");
    for (const row of rows) lines.push("- [" + (row.checked ? "x" : " ") + "] " + literal(row.label));
    lines.push("");
  }
}

function briefCell(value: string) {
  return value.replace(/[\r\n]+/gu, " ").replace(/\|/gu, "\\|");
}

/** One disclosure rule for the menu and the bytes copied or downloaded. */
export function briefContent(space: Pick<SavedWorkspace, "code" | "state" | "note">) {
  const facts = utilityDetails(space);
  return { facts, note: facts ? "" : sanitizeDecisionNote(space.note) };
}

/** Notion/Slack-ready Decision Brief: status, live verdict, assumptions and checklist. */
export function buildMarkdownExport(workspace: SavedWorkspace): string {
  const lines: string[] = [];
  lines.push(`# ${workspace.title}`, "");
  const { facts, note } = briefContent(workspace);
  const boards = checklistWorkspace(workspace);
  const fr = /\bfr\b/u.test(workspace.code);
  const hasInstruments = /\b(?:SpatialBoard|EnvelopeBoard|DayMeasure|ReviewDeck|AssignmentBoard|MarkupBoard|PlaceBoard)\s*\(/u.test(workspace.code);
  if (boards.length || /\b(?:ChecklistBoard|TimelineBoard)\s*\(/u.test(workspace.code)) {
    lines[0] = "# " + literal(workspace.title);
    if (note) lines.push("> " + literal(note), "");
    if (facts) for (const [label, value] of facts) lines.push("- " + literal(label) + ": " + literal(value));
    const tools = hasInstruments ? extractInstrumentFacts(workspace, fr).facts : undefined;
    if (tools) for (const { label, value } of tools.values()) lines.push("- " + literal(label) + ": " + literal(value));
    if (facts?.size || tools?.size) lines.push("");
    if (boards.length) appendProgress(lines, boards, fr);
    else lines.push(fr ? "Aucune tâche vérifiable." : "No verifiable tasks.");
    return lines.join("\n") + "\n";
  }
  // Instrument state is serialized UI data, not a user-facing brief. Never export its raw JSON.
  if (/\b(SpatialBoard|EnvelopeBoard|DayMeasure|ReviewDeck|AssignmentBoard|MarkupBoard|PlaceBoard)\s*\(/.test(workspace.code)) {
    const tools = extractInstrumentFacts(workspace, fr).facts;
    const cell = (s:string) => s.replace(/[\r\n]/g," ").replace(/([\\|\x60\[\]<>*_])/g,"\\$1");
    lines[0] = "# " + cell(workspace.title);
    if (note) lines.push("> " + cell(note),"");
    if (tools.size || facts?.size) {
      lines.push(fr ? "| Détail | Valeur |" : "| Detail | Value |", "| :--- | :--- |");
      if (facts) for (const [label,value] of facts) lines.push("| " + cell(label) + " | " + cell(value) + " |");
      for (const {label,value} of tools.values()) lines.push("| " + cell(label) + " | " + cell(value) + " |");
    } else lines.push(fr ? "Aucune valeur vérifiable." : "No verifiable values.");
    return lines.join("\n") + "\n";
  }
  if (facts) {
    const verdict = deriveWorkspaceVerdict(workspace);
    const cell = briefCell;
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

  if (note) lines.push("## Decision note", "", note, "");

  const entries = Object.entries(workspace.state).filter(([key,value]) =>
    /^\$[A-Za-z_]\w*$/u.test(key) && (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) ||
      (typeof value === "string" && !/^\s*[\[{]/u.test(value))));
  if (entries.length > 0) {
    lines.push("## Live assumptions", "", "| Assumption | Value |", "| :--- | :--- |");
    for (const [key, value] of entries) {
      const label = key.slice(1).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_+/g, " ").trim();
      if (label) lines.push("| " + label.charAt(0).toUpperCase() + label.slice(1) + " | " + briefCell(literal(String(value))) + " |");
    }
    lines.push("");
  }

  lines.push("## Next steps", "");
  const actions = extractActions(workspace.code);
  if (actions.length) for (const action of actions) lines.push("- " + literal(action));
  else lines.push("- Revisit the live assumptions above");
  lines.push("", "---", "", "Built with Forma · The Living Decision Studio (OpenUI Lang)");
  return lines.join("\n");
}

/** Creates a Blob download without leaking the temporary object URL. */
export function downloadTextFile(filename: string, content: string, mime = "text/markdown;charset=utf-8"): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = filename; anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Write plain text with a hidden-textarea fallback for insecure or older contexts. */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof document === "undefined") return false;
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* use the legacy path below */ }
  try {
    const area = document.createElement("textarea");
    area.value = text; area.setAttribute("readonly", ""); area.style.position = "fixed"; area.style.opacity = "0";
    document.body.appendChild(area); area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  } catch { return false; }
}

/** One paste-ready project line, derived only from the live schedule: no invented figures. */
export function planStatusUpdate(input: { title: string; finish: string; deltaDays: number | null; done: number; total: number; lang: "en" | "fr" }): string {
  const { title, finish, deltaDays, done, total, lang } = input;
  const fr = lang === "fr";
  const tasks = Math.max(0, total);
  const complete = Math.min(Math.max(0, done), tasks);
  const pct = tasks > 0 ? Math.round((complete / tasks) * 100) : 0;
  const parts = [title, `${fr ? "fin" : "finish"} ${finish}`];
  if (deltaDays !== null) parts.push(deltaDays === 0 ? (fr ? "à la cible" : "on target")
    : `${deltaDays > 0 ? "+" : "−"}${Math.abs(deltaDays)} ${fr ? "j" : "d"} ${fr ? "vs cible" : "vs target"}`);
  parts.push(fr ? `${complete}/${tasks} tâches terminées (${pct} %)` : `${complete}/${tasks} tasks done (${pct}%)`);
  return parts.join(" · ");
}

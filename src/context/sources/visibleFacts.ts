import type { SavedWorkspace } from "@/engine/workspaceStore";
import { computeFingerprint } from "./limits";

export type WorkspaceFact = {
  key: string;
  label: string;
  value: string;
  /** Local explanation only; never part of the excerpt accepted for use. */
  hint?: string;
  preferred?: boolean;
  /** Narrower than the editing key: closes a draft if the subject of a row changes. */
  reviewKey?: string;
};

type Lang = "fr" | "en";

const PRIVATE_TOOL_PATTERN = /\b(?:DayPlanner|MonthlyLedger|QuoteDecision|EvidenceGrid)\s*\(/u;

function displayText(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 480 ||
    /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value)
  ) {
    return false;
  }
  if (!/^\s*[[{]/u.test(value)) return true;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed !== "object";
  } catch {
    return true;
  }
}

function cleanNote(note: unknown): string | undefined {
  if (typeof note !== "string") return undefined;
  const trimmed = note.replace(/[\u0000-\u001f\u007f-\u009f]/gu, " ").trim().slice(0, 480);
  return trimmed || undefined;
}

function makeFact(ws: SavedWorkspace, path: string[], label: unknown, value: unknown): WorkspaceFact | null {
  if (!displayText(label) || !displayText(value)) return null;
  return {
    key: computeFingerprint(JSON.stringify(["visible-fact:v1", ws.id, ...path])),
    label,
    value,
  };
}

/** Legacy edited-cell review is retired with the old DataTable workspace boards. */
export function reviewEditedCells(_ws: SavedWorkspace, _requested: ReadonlySet<string>): WorkspaceFact[] {
  return [];
}

/** Legacy local table-cell pickup is retired with the old DataTable workspace boards. */
export function localTablePoint(_ws: SavedWorkspace): WorkspaceFact | undefined {
  return undefined;
}

/** Safe generic fallback returning only non-private top-level workspace facts. */
export function listWorkspaceFacts(ws: SavedWorkspace, lang: Lang): WorkspaceFact[] {
  const fr = lang === "fr";
  const items: WorkspaceFact[] = [];
  const titleFact = makeFact(ws, ["title"], fr ? "Titre" : "Title", ws.title);
  if (titleFact) items.push(titleFact);
  const isProtected = Boolean(ws.localOnly) || PRIVATE_TOOL_PATTERN.test(ws.code ?? "");
  if (!isProtected) {
    const note = cleanNote(ws.note);
    const noteFact = note ? makeFact(ws, ["note"], fr ? "Note de décision" : "Decision note", note) : null;
    if (noteFact) items.push(noteFact);
  }
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.key, (counts.get(item.key) ?? 0) + 1);
  return items.filter((item) => counts.get(item.key) === 1);
}

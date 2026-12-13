import type { ContextLang } from "@/context/types";
import { readCall, readStateDecls } from "@/plan/planCode";
import { slugId } from "@/plan/planNames";
import { foldKey } from "@/plan/planTokens";
import { parseChecklistStored } from "@/openui/components/interactive/checklistContext";
import { parseDurationMinutes, type ParsedActivity } from "./activityEngine";
import { boardIndex, chooseBoardField, provenLegacy, unwrapBoardField } from "@/engine/instrumentOwnership";

export const activityIdentity = (name: string) => foldKey(name.normalize("NFC").trim()).replace(/\s+/g, " ");

function stringLiteral(raw?: string): string {
  if (!raw?.startsWith('"')) return "";
  try { const value: unknown = JSON.parse(raw); return typeof value === "string" ? value : ""; }
  catch { return ""; }
}

function unique(activities: ParsedActivity[]) {
  const map = new Map<string, ParsedActivity>();
  for (const item of activities) {
    const key = activityIdentity(item.name);
    if (!key || map.has(key)) return null;
    map.set(key, item);
  }
  return map;
}

/** Read the actual board that users last saw, not a possibly stale/absent attachment. */
function readBoard(code: string, state: Readonly<Record<string, unknown>>) {
  const lines = code.split("\n");
  const index = boardIndex(code), boards = index.visible.filter(board => board.type === "ChecklistBoard");
  // Reconciliation rebuilds its own declaration. An unrelated or ambiguous list must not receive this data.
  const board = boards.length === 1 && boards[0]?.id === "board" ? boards[0] : undefined;
  if (!board) return null;
  const title = board.node.props.title;
  const lang: ContextLang | undefined = title === "Séances" ? "fr" : title === "Sessions" ? "en" : undefined;
  if (!lang) return null;
  const initials = readStateDecls(code);
  const rows: ParsedActivity[] = [];
  const ids = new Set<string>();
  for (const line of lines) {
    const item = readCall(line, "CheckItem");
    if (!item) continue;
    const [idArg, nameArg, stateKey, meta] = item.args;
    const id = stringLiteral(idArg);
    const name = stringLiteral(nameArg);
    const minutes = parseDurationMinutes(stringLiteral(meta));
    if (!id || !name || ids.has(id) || !stateKey || !/^\$a\d+$/.test(stateKey)) return null;
    const checked = state[stateKey] ?? initials.get(stateKey);
    if (typeof checked !== "boolean") return null;
    ids.add(id);
    rows.push({ id, name, minutes: minutes ?? 0, durationKnown: minutes !== null, done: checked, rowIndex: rows.length });
  }
  const rowsByName = unique(rows);
  if (!rows.length || !rowsByName) return null;
  const legacy = board.legacy && provenLegacy(index, board.legacy)?.key === board.key ? board.legacy : undefined;
  const [key, field] = chooseBoardField({ key: board.key, legacy }, name => state[name]);
  const personal = parseChecklistStored(unwrapBoardField(field));
  const goal = state.$goalMin ?? initials.get("$goalMin");
  const goalMinutes = typeof goal === "number" && Number.isFinite(goal) && goal >= 10 ? goal : undefined;
  return { lang, rowsByName, personal, goalMinutes, fields: field === undefined ? {} : { [key]: field } };
}

/** Only a unique name can carry a check. Refuse a match or removal we cannot safely explain. */
export function reconcileActivityRefresh(input: {
  code: string;
  state?: Readonly<Record<string, unknown>>;
  rows: ParsedActivity[];
  earlier?: ParsedActivity[];
}) {
  const board = readBoard(input.code, input.state ?? {});
  const incoming = unique(input.rows);
  if (!board || !incoming || !input.rows.length) return null;
  const previousSource = input.earlier ? unique(input.earlier) : null;
  const alreadyUsed = new Set([
    ...[...board.rowsByName.values()].map(row => row.id),
    ...board.personal.customItems.map(row => row.id),
    ...Object.keys(board.personal.renamed),
  ]);
  for (const [identity, previous] of board.rowsByName) {
    if (incoming.has(identity)) continue;
    const observed = previousSource?.get(identity);
    const renamed = Object.hasOwn(board.personal.renamed, previous.id);
    if (renamed || !observed || previous.done !== observed.done) return null;
  }

  let keptStatuses = 0;
  const activities = input.rows.map((row) => {
    const previous = board.rowsByName.get(activityIdentity(row.name));
    if (previous) {
      if (previous.done !== row.done) keptStatuses += 1;
      return { ...row, id: previous.id, done: previous.done };
    }
    const id = slugId(row.name, alreadyUsed);
    alreadyUsed.add(id);
    return { ...row, id };
  });
  return { ...board, activities, keptStatuses };
}

import { evaluateElementProps, isElementNode, isReactiveAssign, type ElementNode } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { boardIndex, chooseBoardField, provenLegacy, unwrapBoardField } from "./instrumentOwnership";
import { parseFormaProgram } from "./openuiParser";
import type { WorkspaceVerdict } from "./workspaceVerdict";
import type { SavedWorkspace } from "./workspaceStore";

interface Candidate { id: string; name: string; scores: number[] }
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
function numeric(value: unknown) {
  const amount = unwrapBoardField(value);
  if (typeof amount === "number" && Number.isFinite(amount)) return amount;
  if (typeof amount === "string" && amount.trim() && Number.isFinite(Number(amount.replace(/,/g, "")))) return Number(amount.replace(/,/g, ""));
  return null;
}
function scores(values: unknown[]) {
  const parsed = values.map(numeric);
  return parsed.every((score): score is number => score !== null && score >= 0 && score <= 100) ? parsed : [];
}
function candidate(entry: unknown, order: number): Candidate | null {
  const data = record(entry);
  const name = unwrapBoardField(data.name ?? data.label ?? data.title);
  if (typeof name !== "string" || !name.trim()) return null;
  const id = unwrapBoardField(data.id ?? data.candidateId);
  const raw = unwrapBoardField(data.scores ?? data.values ?? data.scoreValues ?? data.score);
  return { id: typeof id === "string" && id ? id : `custom-${order}`, name: name.trim(), scores: scores(Array.isArray(raw) ? raw : [raw]) };
}
const aliases = [["$w1", "$wBattery"], ["$w2", "$wValue"], ["$w3", "$wPortability"]];
const CANDIDATE = /MatrixCandidate\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,.*?\[([^\]]*)\]/g;

function matrixData(workspace: SavedWorkspace) {
  const index = boardIndex(workspace.code);
  const matrices = index.visible.filter(board => board.type === "WeightedMatrix");
  const declarations = parseFormaProgram(workspace.code).stateDeclarations;
  const state = workspace.state;
  const fromState = (field: string) => unwrapBoardField(state[field] ?? state[field.slice(1)]);
  const read = (field: string) => fromState(field) ?? declarations[field];
  const weightOf = (value: unknown, position: number) => {
    const key = isReactiveAssign(value) ? value.target : undefined;
    const fixed = key ? null : numeric(value);
    if (fixed !== null) return fixed;
    const keys = [...(key ? [key] : []), ...(workspace.scenarioId === "laptop" ? aliases[position] ?? [] : [])];
    return keys.map(field => numeric(fromState(field))).find(weight => weight !== null)
      ?? keys.map(field => numeric(declarations[field])).find(weight => weight !== null) ?? 0;
  };
  const board = matrices.length === 1 ? matrices[0] : undefined;
  if (!board) {
    // Historical flat laptop summaries have no root or matrix declaration. Never combine actual visible matrices.
    if (matrices.length || /\b(?:root\s*=|WeightedMatrix\s*\()/.test(workspace.code) || workspace.scenarioId !== "laptop") return null;
    const candidates = [...workspace.code.matchAll(CANDIDATE)].map(match => ({
      id: match[1] ?? "", name: match[2] ?? "", scores: scores((match[3] ?? "").split(",")
        .map(token => token.trim().startsWith("$") ? read(token.trim()) : token.trim())),
    }));
    return { candidates, authoredOrder: candidates, rawWeights: aliases.map((_, position) => weightOf(undefined, position)) };
  }
  const evalCtx = { ctx: { getState: read, resolveRef: () => undefined }, library: formaLibrary, store: null };
  const resolved = (node: ElementNode) => evaluateElementProps(node, evalCtx).props;
  const built = array(board.node.props.items).filter(isElementNode);
  const byNamePosition = new Map([...workspace.code.matchAll(/^\s*([\w]+)\s*=/gm)].map(part => [part[1], part.index ?? 0]));
  const position = (node: ElementNode) => byNamePosition.get(node.statementId) ?? Number.MAX_SAFE_INTEGER;
  const readCandidates = (nodes: ElementNode[]) => nodes.flatMap((node, order) => {
    const item = candidate(resolved(node), order);
    return item ? [item] : [];
  });
  const legacy = board.legacy && provenLegacy(index, board.legacy)?.key === board.key ? board.legacy : undefined;
  const [, raw] = chooseBoardField({ key: board.key, legacy }, field => state[field] ?? (field === legacy ? record(state.WeightedMatrix)[field] : undefined));
  const personal = array(unwrapBoardField(raw)).flatMap((entry, order) => {
    const item = candidate(entry, order);
    return item ? [item] : [];
  });
  const combined = (items: Candidate[]) => [...new Map([...items, ...personal].map(item => [item.id, item])).values()];
  const rawWeights = array(board.node.props.criteria).filter(isElementNode).map((node, order) => weightOf(resolved(node).weight, order));
  return { candidates: combined(readCandidates(built)), authoredOrder: combined(readCandidates([...built].sort((a, b) => position(a) - position(b)))), rawWeights };
}

export function parseCandidates(workspace: SavedWorkspace): Candidate[] {
  return matrixData(workspace)?.authoredOrder ?? [];
}

function shortName(name: string) {
  const parts = name.split("(")[0]?.trim().split(/\s+/).filter(Boolean) ?? [];
  const first = parts[0]?.replace(/[^A-Za-z0-9-]+$/, "") ?? name;
  return /^(?:the|my|a|an)$/i.test(first) && parts[1] ? parts[1].replace(/[^A-Za-z0-9-]+$/, "") : first;
}

export function laptopVerdict(workspace: SavedWorkspace): WorkspaceVerdict | null {
  const matrix = matrixData(workspace);
  if (!matrix?.rawWeights.length) return null;
  const raw = matrix.rawWeights.map(weight => Math.max(0, weight));
  const sum = raw.reduce((total, weight) => total + weight, 0);
  const weights = raw.map(weight => sum ? weight / sum : 1 / raw.length);
  let top: Candidate | null = null, highest = -1;
  for (const item of matrix.candidates) {
    if (item.scores.length !== weights.length) continue;
    const score = Math.round(item.scores.reduce((total, value, order) => total + value * (weights[order] ?? 0), 0));
    if (score > highest) { top = item; highest = score; }
  }
  if (!top) return null;
  const numericValue = Math.round(highest);
  return { pill: `${shortName(top.name)} #1`, headline: `${top.name} leads (${numericValue}/100)`, numericValue, unit: "pts" };
}


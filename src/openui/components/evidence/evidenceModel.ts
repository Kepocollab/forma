import { evaluateElementProps, isElementNode, isReactiveAssign } from "@openuidev/lang-core";
import { parseFormaProgram } from "@/engine/openuiParser";
import type { WorkspaceVerdict } from "@/engine/workspaceVerdict";
import { formaLibrary } from "@/openui/library";
import { compareGrid, readGrid, type EvidenceLanguage } from "./evidenceMath";
import { evidenceFacts, evidenceText } from "./evidenceText";
import { evidenceUpdate } from "./evidenceChange";

function snapshot(code: string, state: Record<string, unknown>) {
  if (!code.includes("EvidenceGrid(")) return null;
  const { root, stateDeclarations } = parseFormaProgram(code);
  const blocks = root?.props.children;
  if (!Array.isArray(blocks)) return null;
  const board = blocks.filter(isElementNode).find(item => item.typeName === "EvidenceGrid");
  if (!board) return null;
  const getState = (key: string) => state[key] ?? stateDeclarations[key];
  const { names, purpose, lang, evidence } = evaluateElementProps(board, {
    ctx: { getState, resolveRef: () => undefined }, library: formaLibrary, store: null,
  }).props;
  if (!Array.isArray(names) || names.length < 2 || !names.every(name => typeof name === "string")) return null;
  const language: EvidenceLanguage = lang === "fr" ? "fr" : "en";
  const binding = isReactiveAssign(evidence) ? evidence.target : null;
  const raw = binding ? getState(binding) : evidence;
  const grid = readGrid(names, typeof purpose === "string" ? purpose : "", language, raw);
  return { grid, decision: compareGrid(grid, language), language, binding };
}

export function evidenceVerdict(code: string, state: Record<string, unknown>): WorkspaceVerdict | null {
  const view = snapshot(code, state);
  if (!view) return null;
  const { grid, decision, language } = view;
  const { title, detail } = evidenceText(grid, decision, language);
  const pending = language === "fr" ? "À compléter" : "Incomplete";
  return {
    pill: decision.status === "missing" ? pending : title,
    headline: `${title} · ${detail}`,
    numericValue: null,
    unit: "",
  };
}

export function evidenceDetails(code: string, state: Record<string, unknown>): Map<string, string> | null {
  const view = snapshot(code, state);
  return view ? evidenceFacts(view.grid, view.decision, view.language) : null;
}

export function parseEvidenceChange(prompt: string, state: Record<string, unknown>, code: string): {
  changes: Record<string, unknown>; summary: string;
} | null {
  const view = snapshot(code, state);
  if (!view?.binding || !prompt.trim()) return null;
  const proposal = evidenceUpdate(prompt, view.grid, view.language);
  if (!proposal) return null;
  return { changes: { [view.binding]: JSON.stringify(proposal.next) }, summary: proposal.summary };
}

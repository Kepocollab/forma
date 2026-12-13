import { split, tokenize } from "@openuidev/lang-core";
import { extractOpenUiProgram } from "./liveShared";
import { parseFormaProgram } from "./openuiParser";
import { extractVisibleToolTitle } from "./toolTitle";

export type OpenUiImportResult =
  | { ok: true; title: string; code: string; scenarioId: string }
  | { ok: false; error: string };

const MAX_IMPORT_CHARS = 180_000;

function titleFromFilename(filename?: string): string {
  if (!filename) return "";
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const stem = base.includes(".") ? base.slice(0, base.lastIndexOf(".")) : base;
  return stem.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
}

function titleFromCode(code: string): string {
  return extractVisibleToolTitle(code) ?? "";
}

function inferScenarioId(code: string): string {
  if (code.includes("$rent") && code.includes("$price") && code.includes("$downPct")) return "rent-vs-buy";
  if (code.includes("$income") && code.includes("$rate") && code.includes("$months")) return "savings";
  if (code.includes("WeightedMatrix(")) return "laptop";
  if (code.includes("$focus") && code.includes("TimelineBoard(")) return "sprint";
  if (code.includes("$budget") && code.includes("$days")) return "travel";
  if (code.includes("BudgetSplit(") && /\$monthly(?![A-Za-z])/.test(code)) return "allocation";
  const audit = code.includes("BudgetSplit(") && code.includes("$cutScope") && code.includes("$cutPct");
  if (code.includes("$monthlyBurn") && (audit || code.includes("CheckItem("))) return "subscriptions";
  return "imported";
}

/**
 * Generated tools can render despite unused blocks. Exclude only the names
 * OpenUI proves unreachable, never a state declaration or a referenced child.
 * Check the final text with the unchanged strict reader before offering it.
 */
export function prepareOpenUiExport(source: string): string | null {
  if (source.length > MAX_IMPORT_CHARS) return null;
  const code = source.replace(/\r\n/g, "\n").trimEnd();
  const { meta, root } = parseFormaProgram(code);
  if (!root || meta.incomplete || meta.errors.length || meta.unresolved.length) return null;
  const unused = new Set(meta.orphaned);
  const candidate = unused.size
    ? split(tokenize(code)).filter(stmt => !unused.has(stmt.id))
      .map(stmt => code.slice(stmt.start, stmt.end).trimEnd()).join("\n")
    : code;
  const reopened = parseImportedOpenUiSnapshot(candidate);
  return reopened.ok && reopened.code === candidate ? candidate : null;
}

/** Validates an imported `.openui` snapshot strictly against the Forma Surface schema. */
export function parseImportedOpenUiSnapshot(rawText: string, filename?: string): OpenUiImportResult {
  if (rawText.trim().length === 0) return { ok: false, error: "File is empty." };
  if (rawText.length > MAX_IMPORT_CHARS) return { ok: false, error: "File exceeds 180 KB limit." };
  const code = extractOpenUiProgram(rawText);
  if (code.length === 0) return { ok: false, error: "Not a valid Forma Surface program." };
  const parsed = parseFormaProgram(code);
  if (parsed.meta.errors.length > 0 || parsed.meta.unresolved.length > 0 || parsed.meta.orphaned.length > 0 || parsed.meta.incomplete || !parsed.root) {
    return { ok: false, error: parsed.meta.errors[0]?.message || "Not a valid Forma Surface program." };
  }
  const title = titleFromCode(code) || titleFromFilename(filename) || "Imported Decision";
  return { ok: true, title, code, scenarioId: inferScenarioId(code) };
}

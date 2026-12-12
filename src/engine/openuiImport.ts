import { extractOpenUiProgram } from "./liveShared";
import { parseFormaProgram } from "./openuiParser";

export type OpenUiImportResult =
  | { ok: true; title: string; code: string; scenarioId: string }
  | { ok: false; error: string };

const MAX_IMPORT_CHARS = 180_000;
const HEADER_TITLE = /SurfaceHeader\(\s*"((?:[^"\\]|\\.)*)"/;

function cleanText(value: string): string {
  return value.replace(/\\"/g, '"').replace(/\\\\/g, "\\").trim();
}

function titleFromFilename(filename?: string): string {
  if (!filename) return "";
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const stem = base.includes(".") ? base.slice(0, base.lastIndexOf(".")) : base;
  return stem.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
}

function titleFromCode(code: string): string {
  const match = HEADER_TITLE.exec(code);
  if (!match?.[1]) return "";
  return cleanText(match[1]);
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

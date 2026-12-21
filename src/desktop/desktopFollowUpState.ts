import { parseCriterionLabels, parseCustomCriteria, parseScoreOverrides, parseStoredCandidates } from "../openui/components/interactive/weightedContext";

/**
 * Reconciles live `$state` with a follow-up OpenUI program so stale `$state` JSON never shadows
 * updated component props (e.g. adding Disney+ 10€ to an open SubDial) while untouched widgets
 * keep their exact live state.
 */
const STATE_DECL_RE = /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^\n]+)$/gm;
const COMP_STMT_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Z][A-Za-z0-9_]*\s*\([^\n]*)$/gm;
const VAR_REF_RE = /\$[A-Za-z_][A-Za-z0-9_]*/g;
const MATRIX_SUFFIXES = ["customCriteria", "customCandidates", "scoreOverrides", "criterionLabels"] as const;
const CANVAS_COMP_RE = /\b(?:InkScene|ScatterPlot|StepFlow|AnnotatedExcerpt|AxisCompare|LiveFormula)\s*\(/;
const CANVAS_STATE_VAR_RE = /^\$(?:focus|selected|active|values)$/;
const JSON_BLOB_RE = /^\s*\{[\s\S]*\}\s*$/;
type MatrixSuffix = (typeof MATRIX_SUFFIXES)[number];

function parseStateDecls(code: string): Map<string, string> {
  const out = new Map<string, string>();
  STATE_DECL_RE.lastIndex = 0;
  for (let m = STATE_DECL_RE.exec(code); m; m = STATE_DECL_RE.exec(code)) {
    if (m[1] && m[2]) out.set(m[1], m[2].trim());
  }
  return out;
}

function parseCompBindings(code: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  COMP_STMT_RE.lastIndex = 0;
  for (let m = COMP_STMT_RE.exec(code); m; m = COMP_STMT_RE.exec(code)) {
    const id = m[1], rhs = m[2];
    if (!id || !rhs || id === "root") continue;
    const line = `${id} = ${rhs.trim()}`;
    const refs = new Set(rhs.match(VAR_REF_RE) ?? []);
    for (const ref of refs) {
      const list = out.get(ref);
      if (list) list.push(line);
      else out.set(ref, [line]);
    }
  }
  return out;
}

function isBlankLiteral(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  return trimmed === '""' || trimmed === "''" || trimmed === "null" || trimmed === '"{}"';
}

function parseLiteral(raw: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed === "true") return { ok: true, value: true };
  if (trimmed === "false") return { ok: true, value: false };
  if (trimmed === "null") return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

function unwrapStateValue(value: unknown): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "value" in value
    ? (value as { value: unknown }).value
    : value;
}

function hasLiveValue(value: unknown): boolean {
  const inner = unwrapStateValue(value);
  if (inner === undefined || inner === null) return false;
  if (typeof inner === "string") return inner.trim().length > 0 && inner.trim() !== "{}";
  return true;
}

function isJsonBlobState(value: unknown, decl: string | undefined): boolean {
  const inner = unwrapStateValue(value);
  if (typeof inner === "string" && JSON_BLOB_RE.test(inner)) return true;
  if (!decl) return false;
  const parsed = parseLiteral(decl);
  return parsed.ok && typeof parsed.value === "string" && JSON_BLOB_RE.test(parsed.value);
}

function replaceStateDecl(code: string, dollarKey: string, literal: string): string {
  const escaped = dollarKey.replace("$", "\\$");
  const rx = new RegExp(`^(\\s*)${escaped}\\s*=\\s*[^\\n]+$`, "m");
  return rx.test(code) ? code.replace(rx, (_all, indent: string) => `${indent}${dollarKey} = ${literal}`) : code;
}

function matchMatrixSuffix(key: string, raw: unknown): MatrixSuffix | null {
  for (const suffix of MATRIX_SUFFIXES) {
    if (key === `weightedMatrix.${suffix}`) return suffix;
    if (!key.endsWith(`.${suffix}`)) continue;
    const isMatrix = typeof raw === "object" && raw !== null && !Array.isArray(raw) && (raw as { componentType?: unknown }).componentType === "WeightedMatrix";
    if (key.includes("weightedMatrix") || isMatrix) return suffix;
  }
  return null;
}

function extractCalls(code: string, fnName: string): string[] {
  const out: string[] = [];
  const rx = new RegExp(`\\b${fnName}\\s*\\(`, "g");
  for (let m = rx.exec(code); m; m = rx.exec(code)) {
    let depth = 0, quote: string | null = null;
    for (let i = m.index + m[0].length - 1; i < code.length; i += 1) {
      const ch = code[i];
      if (quote) { if (ch === "\\") i += 1; else if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "(") depth += 1;
      else if (ch === ")" && (depth -= 1) === 0) { out.push(code.slice(m.index, i + 1)); break; }
    }
  }
  return out;
}

function scoresEmbedded(call: string, scores: readonly number[]): boolean {
  return scores.length === 0 || new RegExp(`\\[\\s*${scores.join("\\s*,\\s*")}(?:\\s*,|\\s*\\])`).test(call);
}

function isMatrixEntryEmbedded(
  suffix: MatrixSuffix, raw: unknown, nextCode: string,
  criterionCalls: readonly string[], candidateCalls: readonly string[],
): boolean {
  const val = unwrapStateValue(raw);
  if (suffix === "customCriteria") {
    const items = parseCustomCriteria(val);
    return items.length === 0 || items.every((c) =>
      nextCode.includes(`MatrixCriterion(${JSON.stringify(c.id)}`) ||
      criterionCalls.some((call) => call.includes(JSON.stringify(c.id)) || call.includes(JSON.stringify(c.label))));
  }
  if (suffix === "customCandidates") {
    const items = parseStoredCandidates(val);
    return items.length === 0 || items.every((c) =>
      nextCode.includes(`MatrixCandidate(${JSON.stringify(c.id)}`) ||
      candidateCalls.some((call) => call.includes(JSON.stringify(c.id)) || call.includes(JSON.stringify(c.name))));
  }
  if (suffix === "criterionLabels") {
    const labels = Object.values(parseCriterionLabels(val));
    return labels.length === 0 || labels.every((label) => criterionCalls.some((call) => call.includes(JSON.stringify(label))));
  }
  const overrides = Object.entries(parseScoreOverrides(val));
  return overrides.length === 0 || overrides.every(([id, scores]) => {
    const idTok = JSON.stringify(id);
    const call = candidateCalls.find((c) => c.includes(idTok));
    return call !== undefined && scoresEmbedded(call, scores);
  });
}

export interface PurgedMatrixState {
  readonly state: Record<string, unknown>;
  readonly purged: boolean;
}

export function purgeSerializedMatrixState(
  nextCode: string,
  currentState: Readonly<Record<string, unknown>>,
): PurgedMatrixState {
  const nextState: Record<string, unknown> = { ...currentState };
  if (!nextCode.includes("WeightedMatrix")) return { state: nextState, purged: false };
  const criterionCalls = extractCalls(nextCode, "MatrixCriterion");
  const candidateCalls = extractCalls(nextCode, "MatrixCandidate");
  let purged = false;
  for (const [key, raw] of Object.entries(nextState)) {
    const suffix = matchMatrixSuffix(key, raw);
    if (suffix && isMatrixEntryEmbedded(suffix, raw, nextCode, criterionCalls, candidateCalls)) {
      delete nextState[key];
      purged = true;
    }
  }
  return { state: nextState, purged };
}

export interface ReconciledFollowUpState {
  readonly code: string;
  readonly state: Record<string, unknown>;
  readonly rehydrate: boolean;
}

export function reconcileFollowUpState(
  baseCode: string,
  nextCode: string,
  currentState: Readonly<Record<string, unknown>>,
): ReconciledFollowUpState {
  if (!baseCode.trim() || !nextCode.trim()) return { code: nextCode, state: { ...currentState }, rehydrate: false };
  const baseDecls = parseStateDecls(baseCode);
  const nextDecls = parseStateDecls(nextCode);
  const baseBindings = parseCompBindings(baseCode);
  const nextBindings = parseCompBindings(nextCode);
  const nextState: Record<string, unknown> = { ...currentState };
  let code = nextCode;
  let rehydrate = false;

  const vars = new Set<string>([...baseDecls.keys(), ...nextDecls.keys(), ...baseBindings.keys(), ...nextBindings.keys()]);
  for (const dollarKey of vars) {
    const bareKey = dollarKey.slice(1);
    const hasDollar = Object.prototype.hasOwnProperty.call(nextState, dollarKey);
    const hasBare = Object.prototype.hasOwnProperty.call(nextState, bareKey);
    const liveVal = hasDollar ? nextState[dollarKey] : hasBare ? nextState[bareKey] : undefined;
    const baseDecl = baseDecls.get(dollarKey);
    const nextDecl = nextDecls.get(dollarKey);
    const baseLines = (baseBindings.get(dollarKey) ?? []).join("\n");
    const nextLines = (nextBindings.get(dollarKey) ?? []).join("\n");
    const compChanged = Boolean(baseLines && nextLines && baseLines !== nextLines);
    const isCanvasState = CANVAS_STATE_VAR_RE.test(dollarKey) || CANVAS_COMP_RE.test(baseLines) || CANVAS_COMP_RE.test(nextLines);

    if (nextDecl !== undefined && nextDecl !== baseDecl) {
      if (isBlankLiteral(nextDecl)) {
        if (isCanvasState && hasLiveValue(liveVal) && baseDecl && !isBlankLiteral(baseDecl) && nextLines) {
          code = replaceStateDecl(code, dollarKey, baseDecl);
        } else if (hasDollar || hasBare) {
          delete nextState[dollarKey];
          delete nextState[bareKey];
          rehydrate = true;
        }
      } else {
        const parsed = parseLiteral(nextDecl);
        if (parsed.ok) {
          nextState[dollarKey] = parsed.value;
          delete nextState[bareKey];
          rehydrate = true;
        } else if (hasDollar || hasBare) {
          delete nextState[dollarKey];
          delete nextState[bareKey];
          rehydrate = true;
        }
      }
      continue;
    }

    if (compChanged && !isCanvasState && isJsonBlobState(liveVal, nextDecl) && (hasLiveValue(liveVal) || !isBlankLiteral(nextDecl))) {
      delete nextState[dollarKey];
      delete nextState[bareKey];
      code = replaceStateDecl(code, dollarKey, '""');
      rehydrate = true;
    }
  }

  const purgedMatrix = purgeSerializedMatrixState(code, nextState);
  return { code, state: purgedMatrix.purged ? purgedMatrix.state : nextState, rehydrate: rehydrate || purgedMatrix.purged };
}

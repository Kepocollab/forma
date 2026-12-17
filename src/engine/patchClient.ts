import { mergeStatements } from "@openuidev/react-lang";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { adaptCurrency, CURRENCY_CLARIFY, currencyRefine, needsCurrencyClarification } from "./codeRewrite";
import { streamLivePatch } from "./liveClient";
import { sanitizeOpenUiOutput, validateOpenUiProgram } from "./liveRepair";
import { streamCodeLines } from "./localStream";
import { numericRefine } from "./numericRefine";
import { simulationPatch } from "./programs/patches";
import { rentCurrency } from "./rentProgram";
import { LOCAL_PATCHES } from "./scenarios";
import { isDoneFrame, parseSseFrame, readFrameError, readSseStream } from "./sse";
import { abortError, backendProbeKnownUnavailable, fetchWithTimeout, hasUsableProgram, markBackendProbe, now } from "./transport";
import type { EngineSource, StreamMode } from "./types";
import { planRefine } from "@/plan/planRefine";
import { assignmentRefine } from "@/composition/program";
import { spatialRefine } from "@/composition/spatialRefine";
import { instantMeasurementChange } from "./instantMeasurement";

const DEFAULT_PATCH_DELAY_MS = 0;
const LIVE_CONNECT_HINT = "Connect a Live API key to refine any screen in natural language.";
export interface StreamPatchOptions {
  currentCode: string;
  patchId: string;
  delayMs?: number;
  signal: AbortSignal;
  onPatchLine?: (patchSoFar: string, engine: EngineSource) => void; onRepair?: () => void;
  label?: string;
  instruction?: string;
  liveState?: Record<string, unknown>;
  mode?: StreamMode; onDeviceOnly?: boolean; model?: string;
}

export interface StreamedPatch {
  stateChanges?: Record<string, unknown>;
  mergedCode: string;
  patchCode: string;
  engine: EngineSource;
  durationMs: number;
}

async function tryRemotePatch(options: StreamPatchOptions): Promise<string | null> {
  if (options.onDeviceOnly || backendProbeKnownUnavailable()) return null;
  try {
    const response = await fetchWithTimeout(
      "/api/patch",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patchId: options.patchId, code: options.currentCode }),
      },
      options.signal,
    );
    if (!response.ok || !response.body) return null;

    let patchCode = "";
    await readSseStream(
      response.body,
      (frame) => {
        const frameError = readFrameError(frame);
        if (frameError) throw new Error(frameError);
        if (isDoneFrame(frame)) return false;
        const payload = parseSseFrame(frame);
        if (payload.full !== null) patchCode = payload.full;
        else if (payload.delta.length > 0) {
          const needsBreak = payload.lineMode && patchCode.length > 0 && !patchCode.endsWith("\n");
          patchCode = needsBreak ? `${patchCode}\n${payload.delta}` : patchCode + payload.delta;
        }
        if (hasUsableProgram(patchCode)) options.onPatchLine?.(sanitizeOpenUiOutput(patchCode), "rust-sse");
      },
      options.signal, 4_000,
    );

    if (options.signal.aborted) throw abortError();
    if (!hasUsableProgram(patchCode)) return null;
    markBackendProbe(true);
    return sanitizeOpenUiOutput(patchCode).trimEnd();
  } catch {
    if (options.signal.aborted) throw abortError();
    return null;
  }
}
async function streamBundledPatch(options: StreamPatchOptions, localPatch: string, startedAt: number): Promise<StreamedPatch> {
  // These are reversible local what-ifs, not requests to change a real account.
  const simulation = simulationPatch(options.patchId, options.currentCode);
  const remotePatch = simulation ? null : await tryRemotePatch(options);
  const engine: EngineSource = remotePatch ? "rust-sse" : "local-fallback";
  const raw = sanitizeOpenUiOutput(simulation?.patchCode ?? remotePatch ?? localPatch).trimEnd();
  const patchCode = options.patchId === "rent-stress" ? adaptCurrency(raw, rentCurrency(options.currentCode)) : raw;
  if (!remotePatch) {
    await streamCodeLines({
      code: patchCode,
      delayMs: options.delayMs ?? DEFAULT_PATCH_DELAY_MS,
      signal: options.signal,
      engine,
      startedAt,
      onLine: (patchSoFar) => options.onPatchLine?.(patchSoFar, engine),
    });
  }
  return {
    ...(simulation && { stateChanges: simulation.stateChanges }),
    mergedCode: mergeStatements(sanitizeOpenUiOutput(options.currentCode), patchCode, "root"),
    patchCode,
    engine,
    durationMs: Math.max(0, Math.round(now() - startedAt)),
  };
}

/** Statement lines of `after` that are new or changed versus `before`. */
function changedPatchLines(before: string, after: string): string {
  const previous = new Map<string, string>();
  for (const line of before.split("\n")) {
    const symbol = /^\s*(\$?[A-Za-z_][\w]*)\s*=/.exec(line)?.[1] ?? null;
    if (symbol) previous.set(symbol, line);
  }
  return after.split("\n").filter((line) => {
    const symbol = /^\s*(\$?[A-Za-z_][\w]*)\s*=/.exec(line)?.[1] ?? null;
    return symbol !== null && previous.get(symbol) !== line;
  }).join("\n");
}
function uniqueSymbol(code: string, base: string): string {
  let candidate = base, counter = 2;
  const pattern = (name: string): RegExp => new RegExp(`^${name.replace(/\$/g, "\\$")}\\s*=`, "m");
  while (pattern(candidate).test(code)) { candidate = `${base}${counter}`; counter += 1; }
  return candidate;
}

function extractAddedLabel(instruction: string): string | null {
  const quoted = instruction.match(/["“]([^"”]{2,60})["”]/);
  if (quoted?.[1]?.trim()) return quoted[1].trim();
  const match = instruction.match(/(?:add|include|new)\s+(?:a\s+|an\s+)?(?:check\s*item|task|item|candidate|option)?\s*[:\-]?\s*(.+)$/i);
  const text = match?.[1]?.trim().replace(/\.$/, "");
  return text !== undefined && text.length >= 3 && text.length <= 60 ? text : null;
}

function addCheckItemRefine(code: string, instruction: string): string | null {
  if (!/check|checklist|task|item/i.test(instruction)) return null;
  const label = extractAddedLabel(instruction);
  const board = /^(\w+)\s*=\s*ChecklistBoard\("([^"]*)",\s*\[([^\]]*)\]\)/m.exec(code);
  if (label === null || board?.[0] === undefined || board[3] === undefined) return null;
  const itemSymbol = uniqueSymbol(code, "chkAdded");
  const flag = uniqueSymbol(code, "$addedFlag").replace("$", "");
  const existing = board[3].split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  const nextBoard = board[0].replace(/\[([^\]]*)\]/, `[${[...existing, itemSymbol].join(", ")}]`);
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "added";
  const itemLine = `${itemSymbol} = CheckItem("${slug}", ${JSON.stringify(label)}, $${flag}, "added")`;
  return code.replace(board[0], `${nextBoard}\n${itemLine}`).replace(/^/m, `$${flag} = false\n`);
}

function addCandidateRefine(code: string, instruction: string): string | null {
  if (!/candidate|option|add|include/i.test(instruction)) return null;
  const name = extractAddedLabel(instruction);
  const board = /^(\w+)\s*=\s*WeightedMatrix\("([^"]*)",\s*(\$?[\w]+),\s*\[([^\]]*)\],\s*\[([^\]]*)\]\)/m.exec(code);
  if (name === null || board?.[0] === undefined || board[4] === undefined || board[5] === undefined) return null;
  const criteria = board[4].split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  const items = board[5].split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  if (criteria.length === 0) return null;
  const symbol = uniqueSymbol(code, "rowAdded");
  const baseId = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "added";
  const ids = new Set([...code.matchAll(/\bMatrixCandidate\(\s*"([^"]+)"/g)].map(match => match[1]));
  let slug = baseId;
  for (let suffix = 2; ids.has(slug); suffix += 1) slug = `${baseId}-${suffix}`;
  const candidateLine = `${symbol} = MatrixCandidate("${slug}", ${JSON.stringify(name)}, "", [], "", "")`;
  const nextBoard = board[0].replace(/,(\s*)\[([^\]]*)\]\)$/, (tail) => `${tail.slice(0, tail.lastIndexOf("[") + 1)}${[...items, symbol].join(", ")}])`);
  return code.replace(board[0], `${nextBoard}\n${candidateLine}`);
}
/**
 * Best-effort instant refine for natural-language instructions when no live
 * engine is connected: currency switches, numeric parameters and simple
 * checklist/candidate additions. Returns null when nothing clearly matches.
 */
export function applyInstantRefine(currentCode: string, instruction: string, liveState?: Record<string, unknown>) {
  const result = prepareInstantRefine(currentCode, instruction, liveState);
  return typeof result === "string" ? null : result;
}

function prepareInstantRefine(
  currentCode: string,
  instruction: string,
  liveState?: Record<string, unknown>,
): Pick<StreamedPatch, "mergedCode" | "patchCode" | "stateChanges"> | string | null {
  const assignment = assignmentRefine(currentCode, instruction, liveState);
  if (assignment) return { mergedCode: assignment, patchCode: changedPatchLines(currentCode, assignment) };
  const planned = /\bProjectPlan\(/.test(currentCode) ? planRefine(currentCode, instruction, liveState) : null;
  if (planned?.kind === "error") return planned.message;
  if (planned) {
    // Same shared model: a view, duration or status change is a state change; a new task is a code change.
    const base = planned.kind === "code" ? planned.code : currentCode;
    const displayed = applyStateOverridesToCode(currentCode, liveState);
    const mergedCode = applyStateOverridesToCode(applyStateOverridesToCode(base, liveState), planned.changes);
    return { mergedCode, patchCode: changedPatchLines(displayed, mergedCode), stateChanges: planned.changes };
  }
  const move = /^(?:move|shift|reschedule|switch|set) (?:my |the )?long runs? (?:to|on) (monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?[.!]?$/i.exec(instruction.trim());
  if (move?.[1] && /^\$longDay = "/m.test(currentCode)) {
    const day = move[1][0]!.toUpperCase() + move[1].slice(1).toLowerCase();
    const mergedCode = applyStateOverridesToCode(currentCode, { ...liveState, $longDay: day });
    return { mergedCode, patchCode: changedPatchLines(currentCode, mergedCode), stateChanges: { $longDay: day } };
  }
  const measurement = instantMeasurementChange(currentCode, instruction, liveState);
  if (measurement) return measurement;
  const spatial = spatialRefine(currentCode, instruction, liveState);
  if (spatial?.kind === "error") return spatial.message;
  if (spatial?.kind === "state") {
    const displayed = applyStateOverridesToCode(currentCode, liveState);
    const mergedCode = applyStateOverridesToCode(displayed, spatial.changes);
    if (mergedCode === displayed) return null;
    return { mergedCode, patchCode: changedPatchLines(displayed, mergedCode), stateChanges: spatial.changes };
  }
  const transformed = addCheckItemRefine(currentCode, instruction) ??
    addCandidateRefine(currentCode, instruction) ??
    (/\d/.test(instruction) ? null : currencyRefine(currentCode, instruction));
  if (transformed === null) {
    if (needsCurrencyClarification(instruction)) return CURRENCY_CLARIFY;
    const stateChanges = numericRefine(currentCode, instruction);
    if (!stateChanges || typeof stateChanges === "string") return stateChanges;
    // Diff against what the user sees, including when restoring a default after a drag.
    const displayed = applyStateOverridesToCode(currentCode, liveState);
    const mergedCode = applyStateOverridesToCode(displayed, stateChanges);
    if (mergedCode === displayed) return null;
    return { mergedCode, patchCode: changedPatchLines(displayed, mergedCode), stateChanges };
  }
  const mergedCode = liveState ? applyStateOverridesToCode(transformed, liveState) : transformed;
  if (mergedCode === currentCode) return null;
  return { mergedCode, patchCode: changedPatchLines(currentCode, mergedCode) };
}

async function streamInstantRefineLines(options: StreamPatchOptions, patchCode: string, startedAt: number): Promise<void> {
  if (patchCode.trim().length === 0) return;
  await streamCodeLines({
    code: patchCode, delayMs: options.delayMs ?? DEFAULT_PATCH_DELAY_MS,
    signal: options.signal, engine: "local-fallback", startedAt,
    onLine: (patchSoFar) => options.onPatchLine?.(patchSoFar, "local-fallback"),
  });
}
/** Apply a verified local or Live delta to the existing tool. */
export async function streamOpenUiPatch(options: StreamPatchOptions): Promise<StreamedPatch> {
  const startedAt = now();
  const localPatch = LOCAL_PATCHES[options.patchId];
  const instruction = options.instruction?.trim() || options.label?.trim() || "";
  const wantLive = options.mode === "live";

  if (!options.instruction && localPatch !== undefined && options.mode !== "live") return streamBundledPatch(options, localPatch, startedAt);

  if (instruction.length > 0 && !wantLive) {
    const refined = prepareInstantRefine(options.currentCode, instruction, options.liveState);
    if (typeof refined === "string") throw new Error(refined);
    if (refined !== null && validateOpenUiProgram(refined.mergedCode).ok) {
      await streamInstantRefineLines(options, refined.patchCode, startedAt);
      if (options.signal.aborted) throw abortError();
      return { ...refined, engine: "local-fallback", durationMs: Math.max(0, Math.round(now() - startedAt)) };
    }
    throw new Error(LIVE_CONNECT_HINT);
  }

  if (wantLive) {
    try {
      const live = await streamLivePatch({
        patchId: options.patchId, label: options.label, instruction: options.instruction,
        prompt: options.label, currentCode: options.currentCode, liveState: options.liveState, model: options.model,
        signal: options.signal, onRepair: options.onRepair, onChunk: (patchCode) => options.onPatchLine?.(patchCode, "live-gateway"),
      });
      const validation = validateOpenUiProgram(sanitizeOpenUiOutput(live.mergedCode));
      if (!validation.ok) throw new Error(`Live patch returned invalid OpenUI (${validation.errors[0] ?? "validation failed"}). Try again.`);
      return { mergedCode: live.mergedCode, patchCode: live.patchCode, engine: "live-gateway", durationMs: Math.max(0, Math.round(now() - startedAt)) };
    } catch (error) {
      if (options.signal.aborted) throw abortError();
      if (localPatch !== undefined && !options.instruction) return streamBundledPatch(options, localPatch, startedAt);
      throw error;
    }
  }

  if (localPatch !== undefined) return streamBundledPatch(options, localPatch, startedAt);
  throw new Error(`Unknown patch: ${options.patchId}`);
}

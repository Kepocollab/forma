import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { isElementNode } from "@openuidev/lang-core";
import { prepareOpenUiExport } from "./openuiImport";
import { boardIndex, isBoardStateKey, provenLegacy, type StoredBoard } from "./instrumentOwnership";
import { validateOpenUiProgram } from "./liveRepair";
import { sanitizeDecisionNote, sanitizeStateSnapshot } from "./workspaceStore";

/** Minimal workspace shape needed to mint a share link. */
export interface ShareWorkspaceInput {
  title: string;
  scenarioId: string;
  code: string;
  state?: Record<string, unknown>;
  note?: string;
}

export type ShareDecodeResult =
  | { ok: true; title: string; scenarioId: string; code: string; note?: string; state?: Record<string, unknown> }
  | { ok: false; error: string };

interface SharePayload {
  v: 1;
  t: string;
  s: string;
  c: string;
  n?: string;
  /** Custom non-$ form entries code-baking cannot carry (optional; older links omit it). */
  st?: Record<string, unknown>;
}

const MAX_RAW_BYTES = 16 * 1024;
const MAX_TOKEN_CHARS = 24_000;
const MAX_TITLE_CHARS = 96;
const MAX_SCENARIO_CHARS = 48;

export class ShareLinkSizeError extends Error {
  constructor() {
    super("A complete share link would exceed the 16 KB limit.");
    this.name = "ShareLinkSizeError";
  }
}

export class ShareLinkOwnershipError extends Error {
  constructor() {
    super("Cannot prove the visible owner of these edits.");
    this.name = "ShareLinkOwnershipError";
  }
}

type ByteTransformCtor = new (format: string) => TransformStream<Uint8Array, Uint8Array>;

function byteTransformCtor(name: "CompressionStream" | "DecompressionStream"): ByteTransformCtor | null {
  const ctor = (globalThis as Record<string, unknown>)[name];
  return typeof ctor === "function" ? (ctor as ByteTransformCtor) : null;
}

async function pumpThrough(bytes: Uint8Array, stream: TransformStream<Uint8Array, Uint8Array>, maxBytes = MAX_RAW_BYTES): Promise<Uint8Array> {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const reader = new Blob([buffer]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("Share link decompresses beyond the 16 KB limit.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(token: string): Uint8Array {
  const normalized = token.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function clipTitle(title: string): string {
  const clean = title.trim().replace(/\s+/g, " ") || "Shared workspace";
  return clean.length <= MAX_TITLE_CHARS ? clean : `${clean.slice(0, MAX_TITLE_CHARS - 1)}…`;
}

function clipScenario(scenarioId: string): string {
  const clean = scenarioId.trim() || "live";
  return clean.length <= MAX_SCENARIO_CHARS ? clean : clean.slice(0, MAX_SCENARIO_CHARS);
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const only = (entry: Record<string, unknown>, keys: readonly string[]) => Object.keys(entry).every(key => keys.includes(key));
const fields = (entry: Record<string, unknown>, keys: readonly string[], accepts: (value: unknown) => boolean) =>
  keys.every(key => entry[key] === undefined || accepts(entry[key]));
const text = (value: unknown) => typeof value === "string";
const flag = (value: unknown) => typeof value === "boolean";

function validBoardState(owner: StoredBoard, value: unknown) {
  const { type, node } = owner;
  const holder = record(value);
  if (holder && Object.hasOwn(holder, "value") &&
    (!only(holder, ["value", "componentType"]) || holder.componentType !== undefined && holder.componentType !== type)) return false;
  const inner = holder && Object.hasOwn(holder, "value") ? holder.value : value;
  if (type === "WeightedMatrix") {
    const strings = ["id", "name", "meta", "highlight", "tradeoff", "tag"];
    return Array.isArray(inner) && inner.every((value: unknown) => {
      const item = record(value);
      return item && only(item, [...strings, "scores", "isCustom"]) && text(item.id) && text(item.name) &&
        fields(item, strings, text) && fields(item, ["isCustom"], flag) &&
        Array.isArray(item.scores) && item.scores.every(score => typeof score === "number");
    });
  }
  const content = record(inner);
  if (!content || !only(content, ["customItems", "renamed"])) return false;
  const renamed = record(content.renamed);
  if (content.renamed !== undefined && (!renamed || !Object.values(renamed).every(text))) return false;
  const timeline = type === "TimelineBoard";
  const strings = timeline ? ["id", "title", "phase", "window", "note"] : ["id", "label", "meta"];
  const status = timeline ? "done" : "checked";
  const rowType = timeline ? "TimelineItem" : "CheckItem";
  const rowIds = new Set<unknown>();
  if (Array.isArray(node.props.items)) for (const row of node.props.items) {
    if (isElementNode(row) && row.typeName === rowType && typeof row.props.id === "string") rowIds.add(row.props.id);
  }
  if (content.customItems !== undefined) {
    if (!Array.isArray(content.customItems)) return false;
    for (const value of content.customItems) {
      const item = record(value);
      if (!item || !only(item, [...strings, status]) || !text(item.id) || !text(item[timeline ? "title" : "label"]) ||
        !fields(item, strings, text) || !fields(item, [status], flag)) return false;
      rowIds.add(item.id);
    }
  }
  return Object.keys(renamed ?? {}).every(id => rowIds.has(id));
}

/** Exact known fields only. In particular a nested key merely ending in ".customCandidates" is not shareable. */
function extractShareState(state: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!state) return {};
  const picked = Object.fromEntries(Object.entries(sanitizeStateSnapshot(state)).filter(([key]) => isBoardStateKey(key)));
  const legacy = "weightedMatrix.customCandidates";
  const historicalMatrix = record(state.WeightedMatrix)?.[legacy];
  if (!(legacy in picked) && historicalMatrix !== undefined) {
    const value = sanitizeStateSnapshot({ [legacy]: historicalMatrix })[legacy];
    if (value !== undefined) picked[legacy] = value;
  }
  return picked;
}

function verifySharesBelong(code: string, state: Record<string, unknown>) {
  const entries = Object.entries(state);
  if (!entries.length) return;
  const index = boardIndex(code);
  for (const [key, value] of entries) {
    const owner = index.byKey.get(key) ?? provenLegacy(index, key);
    if (!owner || !validBoardState(owner, value)) throw new ShareLinkOwnershipError();
  }
}

/**
 * Encodes the live workspace (with current $state baked in) as a compact
 * `d.` deflate-raw base64url token, falling back to raw `u.` UTF-8 when the
 * CompressionStream API is unavailable.
 */
export async function encodeSharePayload(input: ShareWorkspaceInput): Promise<string> {
  return encodeProgram(input, applyStateOverridesToCode(input.code, input.state));
}

async function encodeProgram(input: ShareWorkspaceInput, bakedCode: string): Promise<string> {
  const note = sanitizeDecisionNote(input.note);
  const basePayload: SharePayload = { v: 1, t: clipTitle(input.title), s: clipScenario(input.scenarioId), c: bakedCode, ...(note ? { n: note } : {}) };
  const customState = extractShareState(input.state);
  const withCustomState: SharePayload = Object.keys(customState).length > 0 ? { ...basePayload, st: customState } : basePayload;
  const bytes = new TextEncoder().encode(JSON.stringify(withCustomState));
  if (bytes.length > MAX_RAW_BYTES) throw new ShareLinkSizeError();
  verifySharesBelong(bakedCode, customState);
  const ctor = byteTransformCtor("CompressionStream");
  if (ctor !== null) {
    try {
      return `d.${bytesToBase64Url(await pumpThrough(bytes, new ctor("deflate-raw")))}`;
    } catch {
      // Fall through to the raw encoding below.
    }
  }
  return `u.${bytesToBase64Url(bytes)}`;
}

function extractToken(input: string): string {
  const trimmed = input.trim();
  const marker = trimmed.indexOf("forma=");
  if (marker >= 0) {
    const rest = trimmed.slice(marker + "forma=".length);
    const end = rest.search(/[#&\s]/);
    return end >= 0 ? rest.slice(0, end) : rest;
  }
  return trimmed.replace(/^#/, "");
}

function toSharePayload(value: unknown): SharePayload | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== 1 || typeof record.t !== "string" || typeof record.s !== "string" || typeof record.c !== "string") return null;
  if (record.c.trim().length === 0) return null;
  const note = sanitizeDecisionNote(record.n);
  const customState = typeof record.st === "object" && record.st !== null && !Array.isArray(record.st) ? extractShareState(record.st as Record<string, unknown>) : undefined;
  return { v: 1, t: record.t, s: record.s, c: record.c, ...(note ? { n: note } : {}), ...(customState && Object.keys(customState).length > 0 ? { st: customState } : {}) };
}

/**
 * Decodes a `#forma=...` hash (or bare token), decompresses when needed and
 * validates the baked program with the real parser before trusting it.
 */
export async function decodeShareHash(hash: string): Promise<ShareDecodeResult> {
  const token = extractToken(hash);
  if (token.length === 0) return { ok: false, error: "No share payload found in this link." };
  if (token.length > MAX_TOKEN_CHARS) return { ok: false, error: "Share link is too large." };
  try {
    const compressed = token.startsWith("d.");
    const body = token.startsWith("d.") || token.startsWith("u.") ? token.slice(2) : token;
    const rawBytes = base64UrlToBytes(body);
    let jsonBytes = rawBytes;
    if (compressed) {
      const ctor = byteTransformCtor("DecompressionStream");
      if (ctor === null) return { ok: false, error: "This browser cannot open compressed share links." };
      jsonBytes = await pumpThrough(rawBytes, new ctor("deflate-raw"), MAX_RAW_BYTES);
    }
    if (jsonBytes.length > MAX_RAW_BYTES) return { ok: false, error: "Share link is too large." };
    const payload = toSharePayload(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(jsonBytes)));
    if (payload === null) return { ok: false, error: "This share link does not hold a Forma workspace." };
    const validation = validateOpenUiProgram(payload.c);
    if (!validation.ok) return { ok: false, error: `Shared workspace failed validation: ${validation.errors[0] ?? "invalid OpenUI"}` };
    if (payload.st) verifySharesBelong(payload.c, payload.st);
    return { ok: true, title: clipTitle(payload.t), scenarioId: clipScenario(payload.s), code: payload.c, ...(payload.n ? { note: payload.n } : {}), ...(payload.st ? { state: payload.st } : {}) };
  } catch (error) {
    if (error instanceof ShareLinkOwnershipError) return { ok: false, error: "This link contains edits without a visible owner. Ask for a fresh link." };
    if (error instanceof Error && error.message.includes("16 KB limit")) return { ok: false, error: "Share link is too large." };
    return { ok: false, error: "This share link is damaged. Ask for a fresh one." };
  }
}

/** Absolute shareable URL for the current page plus the encoded payload. */
export async function buildShareUrl(workspace: ShareWorkspaceInput): Promise<string> {
  const code = prepareOpenUiExport(applyStateOverridesToCode(workspace.code, workspace.state));
  if (!code) throw new Error("Cannot reopen this workspace.");
  const encoded = await encodeProgram(workspace, code);
  if (typeof window === "undefined") return `#forma=${encoded}`;
  return `${window.location.origin}${window.location.pathname}#forma=${encoded}`;
}

/** Removes `#forma=...` from the address bar without touching history. */
export function clearShareHashFromUrl(): void {
  if (typeof window === "undefined") return;
  try {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  } catch {
    // History may be unavailable in sandboxed frames; the link is already consumed.
  }
}

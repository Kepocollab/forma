import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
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

function isShareStateKey(key: string): boolean {
  return key === "weightedMatrix.customCandidates" || key.endsWith(".customCandidates") || key.startsWith("checklist:") || key.startsWith("timeline:");
}

function collectShareState(value: Record<string, unknown>, picked: Record<string, unknown>, depth: number): void {
  if (depth > 4) return;
  for (const [key, entry] of Object.entries(value)) {
    if (isShareStateKey(key)) picked[key] = entry;
    else if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) collectShareState(entry as Record<string, unknown>, picked, depth + 1);
  }
}

/**
 * Custom non-$ form entries (matrix/checklist/timeline storage keys) that
 * code-baking cannot carry, collected flat so a shared link rehydrates them.
 */
function extractShareState(state: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!state) return {};
  const picked: Record<string, unknown> = {};
  collectShareState(sanitizeStateSnapshot(state), picked, 0);
  return picked;
}

/**
 * Encodes the live workspace (with current $state baked in) as a compact
 * `d.` deflate-raw base64url token, falling back to raw `u.` UTF-8 when the
 * CompressionStream API is unavailable.
 */
export async function encodeSharePayload(input: ShareWorkspaceInput): Promise<string> {
  const bakedCode = applyStateOverridesToCode(input.code, input.state);
  const note = sanitizeDecisionNote(input.note);
  const basePayload: SharePayload = { v: 1, t: clipTitle(input.title), s: clipScenario(input.scenarioId), c: bakedCode, ...(note ? { n: note } : {}) };
  const customState = extractShareState(input.state);
  const withCustomState: SharePayload = Object.keys(customState).length > 0 ? { ...basePayload, st: customState } : basePayload;
  let bytes = new TextEncoder().encode(JSON.stringify(withCustomState));
  if (bytes.length > MAX_RAW_BYTES && withCustomState !== basePayload) bytes = new TextEncoder().encode(JSON.stringify(basePayload));
  if (bytes.length > MAX_RAW_BYTES) {
    throw new Error("This workspace is too large for a share link (16 KB limit). Simplify it and try again.");
  }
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
    return { ok: true, title: clipTitle(payload.t), scenarioId: clipScenario(payload.s), code: payload.c, ...(payload.n ? { note: payload.n } : {}), ...(payload.st ? { state: payload.st } : {}) };
  } catch (error) {
    if (error instanceof Error && error.message.includes("16 KB limit")) return { ok: false, error: "Share link is too large." };
    return { ok: false, error: "This share link is damaged. Ask for a fresh one." };
  }
}

/** Absolute shareable URL for the current page plus the encoded payload. */
export async function buildShareUrl(workspace: ShareWorkspaceInput): Promise<string> {
  const encoded = await encodeSharePayload(workspace);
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

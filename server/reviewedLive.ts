import { createHmac } from "node:crypto";
import { PROVIDER_PRESETS, presetForBaseUrl } from "../src/engine/providerCatalog.js";

type Provider = "openui-gateway" | "openai-compatible";
export type ReviewedRoute = { origin: string; provider: Provider; model: string; source: "env" | "session"; revision: string };
type ResolvedTarget = { provider: Provider; baseUrl: string; defaultModel: string; apiKey: string; byok?: boolean };
type ReviewedRequest = { route: ReviewedRoute; input: string };
const CURATED_ENDPOINTS = new Set(PROVIDER_PRESETS.flatMap((preset) => preset.baseUrl ? [preset.baseUrl.replace(/\/+$/u, "")] : []));
const CURATED_ORIGINS = new Set(PROVIDER_PRESETS.flatMap((preset) => preset.baseUrl ? [new URL(preset.baseUrl).origin] : []));
const RESERVED_HOST = [".localhost", ".local", ".internal", ".test", ".example", ".invalid"];
const privateIpv4 = (host: string): boolean => {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0);
};
/** Only a real public HTTPS endpoint is reviewed; reserved demo hosts and private IPs never are. */
function publicHttpsEndpoint(value: string): URL | undefined {
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== "https:" || url.username.length > 0 || url.password.length > 0 || url.search.length > 0 || url.hash.length > 0) return;
  const host = url.hostname.toLowerCase().replace(/\.$/u, "");
  if (host.length === 0 || host === "localhost" || host.includes(":") || RESERVED_HOST.some((suffix) => host.endsWith(suffix))) return;
  if (/^\d+\.\d+\.\d+\.\d+$/u.test(host)) return privateIpv4(host) ? undefined : url;
  return host.includes(".") && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u.test(host) ? url : undefined;
}
const APPROVED_FIELD_KEYS = new Set(["approvedField", "currentCode", "model"]);
const ROUTE_KEYS = ["origin", "provider", "model", "source", "revision"] as const;
const UNSAFE_VALUE = /[\u0000-\u001f\u007f-\u009f\uD800-\uDFFF]/u;
const UNSAFE_INSTRUCTION = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u;
const VISIBLE_TEXT = /[^\s\p{Default_Ignorable_Code_Point}]/u;

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

export function describeReviewedRoute(
  target: ResolvedTarget,
  serverDefaultModel: string = target.defaultModel,
): ReviewedRoute | undefined {
  const { provider, defaultModel: model, apiKey } = target;
  const endpoint = target.baseUrl.replace(/\/+$/u, "");
  if (target.byok || !model || model.length > 128) return;
  // Every curated official provider is reviewable, as is an explicitly
  // configured public HTTPS endpoint. A curated host keeps its exact path.
  const preset = presetForBaseUrl(endpoint);
  if (preset.wireProvider !== provider) return;
  const url = publicHttpsEndpoint(endpoint);
  if (!url) return;
  const origin = url.origin;
  if (provider === "openui-gateway" && !CURATED_ENDPOINTS.has(endpoint)) return;
  if (CURATED_ORIGINS.has(origin) && !CURATED_ENDPOINTS.has(endpoint)) return;
  // Only substantial server credentials qualify. A weak setup key never
  // becomes the key for this public, opaque tag.
  if (apiKey.length < 12 || apiKey.length > 512 || new Set(apiKey).size < 8) return;
  const source = "env";
  const revision = createHmac("sha256", apiKey)
    .update(JSON.stringify(["forma-reviewed-route:v1", source, provider, endpoint, model, serverDefaultModel]))
    .digest("hex");
  return { origin, provider, model, source, revision };
}

export function describeReviewedRoutes(
  target: ResolvedTarget,
  models: readonly string[],
): Record<string, ReviewedRoute> | undefined {
  const routes: Record<string, ReviewedRoute> = {};
  for (const model of models) {
    const route = describeReviewedRoute({ ...target, defaultModel: model }, target.defaultModel);
    if (route) routes[model] = route;
  }
  return Object.keys(routes).length > 0 ? routes : undefined;
}

function validText(value: unknown, limit: number, unsafe: RegExp): value is string {
  return typeof value === "string" && value.length <= limit && VISIBLE_TEXT.test(value) && !unsafe.test(value);
}

function parseRoute(value: unknown): ReviewedRoute | undefined {
  if (!record(value) || Object.keys(value).length !== ROUTE_KEYS.length) return;
  const { origin, provider, model, source, revision } = value;
  if ((provider !== "openui-gateway" && provider !== "openai-compatible") || (source !== "env" && source !== "session") ||
      typeof origin !== "string" || origin.length > 128 || typeof model !== "string" || model.length === 0 || model.length > 128 ||
      typeof revision !== "string" || !/^[A-Za-z0-9_-]{20,128}$/u.test(revision)) return;
  return { origin, provider, model, source, revision };
}

function isFieldPayload(raw: string): boolean {
  const prompt = raw.trim();
  if (prompt.startsWith("Rewrite exactly one selected plain-text field.")) return true;
  if (!prompt.startsWith("{")) return false;
  let parsed: unknown;
  try { parsed = JSON.parse(prompt); } catch { return false; }
  return record(parsed) && Object.hasOwn(parsed, "value") && Object.hasOwn(parsed, "instruction");
}

/** A legacy root route is never relayed; only the nested field has meaning. */
export function parseReviewedRequest(body: Record<string, unknown>): ReviewedRequest | null | undefined {
  if (Object.hasOwn(body, "reviewedRoute")) return null;
  if (!Object.hasOwn(body, "approvedField")) {
    return typeof body.prompt === "string" && isFieldPayload(body.prompt) ? null : undefined;
  }
  const field = body.approvedField;
  if (Object.keys(body).some(key => !APPROVED_FIELD_KEYS.has(key)) || (body.currentCode !== undefined && body.currentCode !== null) ||
      (body.model !== undefined && body.model !== null) || !record(field) || Object.keys(field).length !== 3 ||
      !validText(field.value, 480, UNSAFE_VALUE) || !validText(field.instruction, 1600, UNSAFE_INSTRUCTION)) return null;
  const route = parseRoute(field.route);
  if (!route) return null;
  return { route, input: JSON.stringify({ value: field.value, instruction: field.instruction }) };
}

export function sameReviewedRoute(approved: ReviewedRoute, selected: ReviewedRoute | undefined): boolean {
  return selected !== undefined && ROUTE_KEYS.every(key => approved[key] === selected[key]);
}

const APPROVED_VARIANT_KEYS = new Set(["approvedVariant", "currentCode", "model"]);

/** A variant's prompt stays nested: older proxies cannot interpret it as ordinary live. */
export function parseApprovedVariant(body: Record<string, unknown>): ReviewedRequest | null | undefined {
  if (!Object.hasOwn(body, "approvedVariant")) return undefined;
  const variant = body.approvedVariant;
  if (Object.keys(body).some(key => !APPROVED_VARIANT_KEYS.has(key)) ||
      (body.currentCode !== undefined && body.currentCode !== null) ||
      (body.model !== undefined && body.model !== null) || !record(variant) ||
      Object.keys(variant).length !== 2 || !validText(variant.prompt, 16000, UNSAFE_INSTRUCTION)) return null;
  const route = parseRoute(variant.route);
  return route ? { route, input: variant.prompt } : null;
}

type ApprovedEdit = ReviewedRequest & { program: string };
const APPROVED_EDIT_KEYS = new Set(["approvedEdit", "currentCode", "model"]);

/**
 * Called only after JSON.parse succeeds. Follow object and string boundaries;
 * JSON.parse decodes actual key tokens, so escaped aliases cannot evade checks.
 */
export function hasDuplicateKeys(raw: string): boolean {
  const containers: Array<Set<string> | null> = [];
  for (let offset = 0; offset < raw.length; offset++) {
    const unit = raw[offset];
    if (unit === "{") containers.push(new Set());
    else if (unit === "[") containers.push(null);
    else if (unit === "}" || unit === "]") containers.pop();
    else if (unit === '"') {
      const first = offset++;
      while (offset < raw.length && raw[offset] !== '"') offset += raw[offset] === "\\" ? 2 : 1;
      let after = offset + 1;
      while (after < raw.length && (raw[after] === " " || raw[after] === "\t" || raw[after] === "\n" || raw[after] === "\r")) after++;
      if (raw[after] !== ":") continue;
      const names = containers.at(-1);
      if (!names) return true;
      const name = JSON.parse(raw.slice(first, offset + 1)) as string;
      if (names.has(name)) return true;
      names.add(name);
    }
  }
  return false;
}

/** Keep everything the person reviewed nested under a single capability. */
export function parseApprovedEdit(body: Record<string, unknown>, raw: string): ApprovedEdit | null | undefined {
  if (!Object.hasOwn(body, "approvedEdit")) return undefined;
  const edit = body.approvedEdit;
  if (Object.keys(body).some(key => !APPROVED_EDIT_KEYS.has(key)) ||
      (body.currentCode !== undefined && body.currentCode !== null) ||
      (body.model !== undefined && body.model !== null) || !record(edit) ||
      Object.keys(edit).length !== 3 || !validText(edit.instruction, 4000, UNSAFE_INSTRUCTION) ||
      !validText(edit.program, 8000, UNSAFE_INSTRUCTION)) return null;
  const route = parseRoute(edit.route);
  if (!route || hasDuplicateKeys(raw)) return null;
  return { route, input: edit.instruction, program: edit.program };
}


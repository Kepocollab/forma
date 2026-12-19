import { createHmac } from "node:crypto";

type Provider = "openui-gateway" | "openai-compatible";
export type ReviewedRoute = { origin: string; provider: Provider; model: string; source: "env" | "session"; revision: string };
type ResolvedTarget = { provider: Provider; baseUrl: string; defaultModel: string; apiKey: string; byok?: boolean };
type ReviewedRequest = { route: ReviewedRoute; input: string };
const REVIEWED_ENDPOINTS = new Map<string, { readonly provider: Provider; readonly origin: string }>([
  ["https://api.openai.com/v1", { provider: "openai-compatible", origin: "https://api.openai.com" }],
  ["https://api.thesys.dev/v1", { provider: "openui-gateway", origin: "https://api.thesys.dev" }],
]);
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
  // Match engine-rs/src/live/reviewed.rs: only official reviewed endpoints publish a route tag,
  // so custom hosts (e.g. OpenCode) are never leaked in GET /api/live/status.
  const reviewed = REVIEWED_ENDPOINTS.get(endpoint);
  if (!reviewed || reviewed.provider !== provider) return;
  const origin = reviewed.origin;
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


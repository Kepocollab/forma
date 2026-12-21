import type { LiveErrorInfo, LiveKeyConfig, LiveKeySource, LiveStatus, ReviewedRoute, BrowserRoute, ApprovedDestination } from "./types";
import { extractVisibleToolTitle } from "./toolTitle";
import { DEFAULT_GATEWAY_MODELS, GATEWAY_BASE_URL, GATEWAY_DEFAULT_MODEL, OPENAI_BASE_URL, OPENAI_DEFAULT_MODEL, PROVIDER_PRESETS, isTrustedProviderOrigin, presetForBaseUrl } from "./providerCatalog";
export { DEFAULT_GATEWAY_MODELS, GATEWAY_BASE_URL, GATEWAY_DEFAULT_MODEL, OPENAI_BASE_URL, OPENAI_DEFAULT_MODEL };

export const DEFAULT_LIVE_STATUS: LiveStatus = { available: false, provider: "none", model: "google/gemini-4-hydrogen-free", models: [], source: "none" };

/** Every curated HTTPS origin, derived from the read-only provider catalog. */
const CURATED_ORIGINS = new Set(PROVIDER_PRESETS.flatMap((preset) => preset.baseUrl ? [new URL(preset.baseUrl).origin] : []));
const privateIpv4 = (host: string): boolean => {
  const parts = host.split(".").map(Number); if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0);
};
/** A signed origin is exactly an HTTPS origin on a public host, never a path. */
export function isPublicHttpsOrigin(value: string): boolean {
  let url: URL; try { url = new URL(value); } catch { return false; }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/u, "");
  if (url.protocol !== "https:" || url.username.length > 0 || url.password.length > 0 || url.origin !== value) return false;
  if (host.length === 0 || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.includes(":")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/u.test(host)) return !privateIpv4(host);
  return host.includes(".") && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u.test(host);
}
/** An explicit provider base: a curated official endpoint or a public HTTPS host. */
export function isVerifiedHttpsEndpoint(value: string): boolean {
  if (isTrustedProviderOrigin(value)) return true;
  try { const url = new URL(value); return url.protocol === "https:" && url.username.length === 0 && url.password.length === 0 && url.search.length === 0 && url.hash.length === 0 && isPublicHttpsOrigin(url.origin); } catch { return false; }
}
/** The gateway keeps its exact official host; every direct provider may be curated or public. */
export function isReviewedOrigin(origin: string, provider: LiveKeyConfig["provider"]): boolean {
  return provider === "openui-gateway" ? origin === new URL(GATEWAY_BASE_URL).origin : CURATED_ORIGINS.has(origin) || isPublicHttpsOrigin(origin);
}

/** `LiveStatus` plus the stateless-proxy marker and per-model signed routes served by `api/live.ts`. */
export type LiveStatusInfo = LiveStatus & {
  statelessProxy?: boolean;
  reviewedRoutes?: Readonly<Record<string, ReviewedRoute>>;
};

/** Visible SurfaceHeader or single mounted instrument title, else a trimmed slice of the prompt. */
export function extractTitleFromOpenUi(code: string, fallbackPrompt: string): string {
  const title = extractVisibleToolTitle(code);
  if (title) return title;
  const fallback = fallbackPrompt.trim().replace(/\s+/g, " ");
  if (fallback.length === 0) return "Live surface";
  return fallback.length <= 48 ? fallback : `${fallback.slice(0, 47).trimEnd()}…`;
}
/** A live gateway failure that keeps its machine-readable shape. */
export class LiveStreamError extends Error {
  readonly info: LiveErrorInfo;

  constructor(info: LiveErrorInfo) {
    super(info.message);
    this.name = "LiveStreamError";
    this.info = info;
  }
}

/** Reads `{ error: { type, message, code?, status? } }` preserving strings and numeric HTTP codes. */
export function parseErrorPayload(raw: string): LiveErrorInfo | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null) return null;
    const error = (parsed as Record<string, unknown>).error;
    if (typeof error === "object" && error !== null) {
      const { type, message, code, status: rawStatus } = error as Record<string, unknown>;
      if (typeof message === "string" && message.length > 0) {
        const num = typeof rawStatus === "number" ? rawStatus : typeof code === "number" ? code : typeof code === "string" && /^\d{3}$/.test(code.trim()) ? Number(code.trim()) : undefined;
        const status = num !== undefined && num >= 400 && num < 600 ? num : undefined;
        return status !== undefined ? { type: typeof type === "string" ? type : "live_error", message, status } : { type: typeof type === "string" ? type : "live_error", message };
      }
    }
    if (typeof error === "string" && error.length > 0) return { type: "live_error", message: error };
  } catch { return null; }
  return null;
}

function isSource(value: unknown): value is LiveKeySource {
  return value === "env" || value === "session" || value === "browser" || value === "none";
}

const routeKeys = ["origin","provider","model","source","revision"] as const;
export function readReviewedRoute(raw:unknown, status?:LiveStatus):ReviewedRoute|undefined {
  if (!raw || typeof raw!=="object" || Array.isArray(raw) || Object.keys(raw).length!==routeKeys.length ||
      routeKeys.some(key=>!Object.hasOwn(raw,key))) return;
  const {origin,provider,model,source,revision}=raw as Record<string, unknown>;
  if ((provider!=="openui-gateway" && provider!=="openai-compatible") || (source!=="env" && source!=="session") ||
      typeof model!=="string" || !model.trim() || model.length>128 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(model) ||
      typeof revision!=="string" || !/^[A-Za-z0-9_-]{20,128}$/u.test(revision)) return;
  if (typeof origin!=="string" || !isReviewedOrigin(origin,provider)) return;
  if (status && (!status.available || status.source!==source || status.model!==model || status.provider!==provider)) return;
  return Object.freeze({origin,provider,model,source,revision});
}

const routesByStatus = new WeakMap<LiveStatus, Readonly<Record<string, ReviewedRoute>>>();

export function reviewedRouteForModel(status: LiveStatus, model: string): ReviewedRoute | undefined {
  const routes = routesByStatus.get(status) ?? (status as LiveStatusInfo).reviewedRoutes;
  const candidate = routes?.[model] ?? (status.reviewedRoute?.model === model ? status.reviewedRoute : undefined);
  return candidate ? readReviewedRoute(candidate, { ...status, model }) : undefined;
}

export function withSelectedLiveModel(status: LiveStatusInfo, nextModel: string): LiveStatusInfo {
  const clean = nextModel.trim();
  if (!clean) return status;
  if (status.source === "browser") {
    const nextStatus: LiveStatusInfo = { ...status, model: clean };
    const prev = byStatus.get(status);
    if (prev) {
      const nextRoute = Object.freeze({ ...prev, model: clean });
      byStatus.set(nextStatus, nextRoute);
    }
    return nextStatus;
  }
  const route = reviewedRouteForModel(status, clean);
  const routes = routesByStatus.get(status) ?? status.reviewedRoutes;
  const nextStatus: LiveStatusInfo = {
    ...status,
    model: clean,
    ...(route ? { reviewedRoute: route } : { reviewedRoute: undefined }),
    ...(routes ? { reviewedRoutes: routes } : {}),
  };
  if (routes) routesByStatus.set(nextStatus, routes);
  return nextStatus;
}

export function toLiveStatus(value: unknown): LiveStatusInfo | null {
  if (typeof value !== "object" || value === null) return null;
  const { available, provider, model, models, source, statelessProxy, reviewedRoute, reviewedRoutes, supportsApprovedVariant, supportsApprovedField, supportsApprovedEdit, supportsCreationRevision } = value as Record<string, unknown>;
  if (typeof available !== "boolean" || typeof model !== "string") return null;
  if (provider !== "openui-gateway" && provider !== "openai-compatible" && provider !== "none") return null;
  if (!Array.isArray(models) || !models.every((item) => typeof item === "string")) return null;
  const resolved: LiveKeySource = isSource(source)
    ? source
    : available && provider !== "none"
      ? "env"
      : "none";
  const status: LiveStatusInfo = { available, provider, model, models, source: resolved };
  const approved = isSource(source) && readReviewedRoute(reviewedRoute,status);
  if (approved) status.reviewedRoute=approved;
  if (isSource(source) && reviewedRoutes && typeof reviewedRoutes === "object" && !Array.isArray(reviewedRoutes)) {
    const map: Record<string, ReviewedRoute> = {};
    for (const [m, raw] of Object.entries(reviewedRoutes as Record<string, unknown>)) {
      const valid = readReviewedRoute(raw, { ...status, model: m });
      if (valid) map[m] = valid;
    }
    if (Object.keys(map).length > 0) {
      const frozen = Object.freeze(map);
      routesByStatus.set(status, frozen);
      status.reviewedRoutes = frozen;
    }
  }
  if (supportsApprovedVariant===true) status.supportsApprovedVariant=true;
  if (supportsApprovedField===true) status.supportsApprovedField=true;
  if (supportsApprovedEdit===true) status.supportsApprovedEdit=true;
  if (supportsCreationRevision===true) status.supportsCreationRevision=true;
  if (statelessProxy === true) status.statelessProxy = true;
  return status;
}

export function defaultModelFor(provider: LiveKeyConfig["provider"]): string {
  return provider === "openui-gateway" ? GATEWAY_DEFAULT_MODEL : OPENAI_DEFAULT_MODEL;
}

const byKey=new WeakMap<LiveKeyConfig,BrowserRoute>();
const byStatus=new WeakMap<LiveStatus,BrowserRoute>();
/** Only a verified HTTPS endpoint is eligible for sending a private selection.
 * Its identity changes even on reconnecting to the very same service. */
export function browserRoute(config:LiveKeyConfig) {
  const prior=byKey.get(config);
  if (prior) return prior;
  const {provider}=config;
  const preset=presetForBaseUrl(config.baseUrl,provider);
  const fallback=provider==="openui-gateway" ? GATEWAY_BASE_URL : OPENAI_BASE_URL;
  const endpoint=(config.baseUrl?.trim() || preset.baseUrl || fallback).replace(/\/+$/u,"");
  const model=config.model?.trim() || preset.defaultModel || defaultModelFor(provider);
  if (preset.wireProvider!==provider || !isVerifiedHttpsEndpoint(endpoint) ||
      provider==="openui-gateway" && !isTrustedProviderOrigin(endpoint) ||
      model.length>128 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(model)) return;
  const route=Object.freeze({source:"browser" as const,provider,model,origin:new URL(endpoint).origin});
  byKey.set(config,route);
  return route;
}
export function variantDestination(status:LiveStatus):ApprovedDestination|undefined {
  if (!status.available) return;
  if (status.source==="browser") {
    const verified=byStatus.get(status);
    return verified && verified.provider===status.provider && verified.model===status.model ? verified : undefined;
  }
  if (status.supportsApprovedVariant===true) return readReviewedRoute(status.reviewedRoute,status);
}

export function destinationLabel(route:ApprovedDestination,fr:boolean) {
  const scope=route.source==="browser" ? fr ? "Clé personnelle, envoi direct" : "Personal key, sent directly"
    : route.source==="session" ? fr ? "Clé de la session" : "Session key" : fr ? "Connexion du site" : "Site connection";
  return scope+" · "+route.origin.replace(/^https:\/\//u,"")+" · "+route.model;
}

/** Public status for a RAM-only browser key (never includes the key itself). */
export function browserLiveStatus(config: LiveKeyConfig, source: LiveKeySource): LiveStatus {
  const preset = presetForBaseUrl(config.baseUrl, config.provider);
  const model = config.model?.trim() || preset.defaultModel || defaultModelFor(config.provider);
  const models = [model, ...preset.models.filter((entry) => entry !== model)];
  const status:LiveStatus={ available: true, provider: config.provider, model, models, source };
  const route=source==="browser" && browserRoute(config);
  if (route) byStatus.set(status,route);
  return status;
}

export async function readHttpError(response: Response): Promise<LiveStreamError> {
  const raw = await response.text().catch(() => "");
  const parsed = parseErrorPayload(raw);
  if (parsed) return new LiveStreamError({ ...parsed, status: response.status });
  const message = raw.trim().length > 0 ? raw.trim() : `Live gateway rejected the request (HTTP ${response.status}).`;
  return new LiveStreamError({ type: "http_error", message, status: response.status });
}

const STATEMENT_LINE = /^\s*(?:\$[A-Za-z_][\w]*|[A-Za-z_][\w]*)\s*=/;

/**
 * Strips OpenUI Gateway (`cloud: true`) envelope markers from a streamed
 * program. The gateway wraps output in `]]>openui:content?...` /
 * `]]>openui:end` markers (optionally inside `<![CDATA[...]]>`), sometimes
 * glued to a statement with no newline — on its own line, at the end of a
 * statement line, or prefixed to the next statement (`]]>openui:endhead = …`).
 * Only the marker token is removed; every following statement is preserved.
 */
export function stripOpenUiEnvelope(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/<!\[CDATA\[/g, "")
    .replace(/\]\]>openui:(?:content|config|context|end)(?:\?[^\s\]]*)?/g, "")
    .replace(/\]\]>openui:[A-Za-z]+(?:\?[^\s\]]*)/g, "")
    .replace(/\]\]>/g, "")
    .replace(/^\s*"(?=\$?[A-Za-z_][\w]*\s*=)/gm, "");
}

function updateScanState(text: string, state: { paren: number; bracket: number; brace: number; inString: boolean; escaped: boolean }): void {
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (state.inString) {
      if (state.escaped) { state.escaped = false; continue; }
      if (ch === "\\") { state.escaped = true; continue; }
      if (ch === '"') state.inString = false;
      continue;
    }
    if (ch === '"') state.inString = true;
    else if (ch === "(") state.paren += 1;
    else if (ch === ")" && state.paren > 0) state.paren -= 1;
    else if (ch === "[") state.bracket += 1;
    else if (ch === "]" && state.bracket > 0) state.bracket -= 1;
    else if (ch === "{") state.brace += 1;
    else if (ch === "}" && state.brace > 0) state.brace -= 1;
  }
}

const OPEN_FENCE_RE = /^[ \t]*`{3,}[^\n]*(?:\n|$)/m, CLOSE_FENCE_RE = /^[ \t]*`{3,}[ \t]*$/m;
const STATEMENT_LINE_M = /^[ \t]*(?:\$[A-Za-z_][\w]*|[A-Za-z_][\w]*)\s*=/m;

/** Extracts pure OpenUI Lang statements, stripping line-start Markdown fences & stray prose. */
export function extractOpenUiProgram(raw: string): string {
  const normalized = stripOpenUiEnvelope(raw);
  const openFence = OPEN_FENCE_RE.exec(normalized);
  let body = normalized;
  if (openFence) {
    if (STATEMENT_LINE_M.test(normalized.slice(0, openFence.index))) body = normalized.slice(0, openFence.index);
    else if (!openFence[0].endsWith("\n")) return "";
    else { const after = normalized.slice(openFence.index + openFence[0].length), close = CLOSE_FENCE_RE.exec(after); body = close ? after.slice(0, close.index) : after; }
  }
  const lines = body.split("\n");
  const start = lines.findIndex((line) => STATEMENT_LINE.test(line));
  if (start < 0) return "";
  const kept: string[] = [];
  const state = { paren: 0, bracket: 0, brace: 0, inString: false, escaped: false };
  const isOpen = () => state.inString || state.paren > 0 || state.bracket > 0 || state.brace > 0;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith("```")) break;
    if (!state.inString && STATEMENT_LINE.test(line)) {
      state.paren = 0; state.bracket = 0; state.brace = 0; state.escaped = false;
      kept.push(line);
      updateScanState(line, state);
    } else if (kept.length > 0 && isOpen()) {
      const joiner = state.inString ? "\\n" : " ";
      kept[kept.length - 1] = `${kept[kept.length - 1]}${joiner}${trimmed}`;
      updateScanState(trimmed, state);
    } else if (i === lines.length - 1 && /^\$?[A-Za-z_][\w]*$/.test(trimmed)) {
      // Partial identifier still streaming on the final line.
      kept.push(line);
    }
  }
  return kept.join("\n");
}

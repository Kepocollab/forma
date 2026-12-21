/**
 * Curated latest flash/fast models per official provider base URL (max 5, zero older duplicates).
 * Mirrored in `src/engine/providerCatalog.ts` and `engine-rs/src/provider_models.rs`.
 */
import { createHmac } from "node:crypto";

export const GATEWAY_BASE_URL = "https://api.thesys.dev/v1";
export const OPENAI_BASE_URL = "https://api.openai.com/v1";
export const GATEWAY_DEFAULT_MODEL = "google/gemini-4-hydrogen-free";
export const OPENAI_DEFAULT_MODEL = "gpt-6-luna";
export const OPENCODE_DEFAULT_MODEL = "deepseek-v4.1-flash";

export const DEFAULT_MODELS: readonly string[] = [
  "google/gemini-4-hydrogen-free",
  "google/gemini-4-neon-free",
  "nvidia/nemotron-3.5-lightning:free",
  "z-ai/glm-5.3:free",
  "liquid/lfm-3-1.7b:free",
];

export const ENV_FALLBACKS = [
  ["OPENROUTER_API_KEY", "https://openrouter.ai/api/v1", "openai/gpt-6-luna"],
  ["DEEPSEEK_API_KEY", "https://api.deepseek.com/v1", "deepseek-flash"],
  ["GEMINI_API_KEY", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-4-hydrogen"],
  ["ANTHROPIC_API_KEY", "https://api.anthropic.com/v1", "claude-haiku-5-5"],
  ["GROQ_API_KEY", "https://api.groq.com/openai/v1", "openai/gpt-oss-20b"],
  ["MISTRAL_API_KEY", "https://api.mistral.ai/v1", "mistral-5-nano"],
] as const;

const PROVIDER_MODELS: ReadonlyArray<readonly [string, readonly string[]]> = [
  [GATEWAY_BASE_URL, DEFAULT_MODELS],
  [OPENAI_BASE_URL, ["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol"]],
  ["https://api.anthropic.com/v1", ["claude-haiku-5-5", "claude-sonnet-5-5"]],
  ["https://generativelanguage.googleapis.com/v1beta/openai", ["gemini-4-hydrogen", "gemini-4-neon", "gemini-3.5-flash-lite"]],
  ["https://api.deepseek.com/v1", ["deepseek-flash"]],
  ["https://openrouter.ai/api/v1", ["openai/gpt-6-luna", "mistralai/mistral-5-flash", "deepseek/deepseek-v4.1-flash-1214", "anthropic/claude-haiku-5.5", "google/gemini-4-hydrogen"]],
  ["https://api.groq.com/openai/v1", ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"]],
  ["https://api.mistral.ai/v1", ["mistral-5-nano", "mistral-5-flash", "ministral-8b-latest", "ministral-3b-latest"]],
];

export function isThesysGatewayBase(value: string): boolean {
  try { const hostname = new URL(value).hostname.toLowerCase(); return hostname === "thesys.dev" || hostname.endsWith(".thesys.dev"); } catch { return false; }
}

export function isOpenCodeBase(value: string): boolean {
  try { const hostname = new URL(value).hostname.toLowerCase(); return hostname === "opencode.ai" || hostname.endsWith(".opencode.ai"); } catch { return false; }
}

const SESSION_HEADER_RE = /^[A-Za-z0-9-]{1,64}$/;

/** Stable, privacy-preserving session header (`OPENUI_SESSION_HEADER` override or `x-opencode-session` for OpenCode Go). */
export function openCodeSessionHeaders(
  baseUrl: string,
  apiKey: string,
  clientIp: string,
  sessionHeader = process.env.OPENUI_SESSION_HEADER,
): Record<string, string> {
  const custom = typeof sessionHeader === "string" ? sessionHeader.trim() : "";
  const headerName = SESSION_HEADER_RE.test(custom) ? custom : isOpenCodeBase(baseUrl) ? "x-opencode-session" : "";
  if (!headerName) return {};
  const tag = createHmac("sha256", apiKey).update(`forma-opencode-session:${clientIp || "default"}`).digest("hex").slice(0, 16);
  return { [headerName]: `ses_forma_${tag}` };
}

export function curatedModelsForBase(baseUrl: string): string[] {
  if (isOpenCodeBase(baseUrl)) return [OPENCODE_DEFAULT_MODEL];
  const clean = baseUrl.trim().replace(/\/+$/, "").toLowerCase();
  const hit = PROVIDER_MODELS.find(([base]) => base === clean);
  return hit ? [...hit[1]] : [];
}

export function wantsLowReasoning(model: string): boolean {
  return model.endsWith("-free") || model.endsWith(":free") || model === "deepseek-flash" || model.includes("/deepseek-v4.1-flash");
}

/** DeepSeek V4.1 Flash 1214 on OpenCode always runs at `"high"` reasoning (never fast/ultra-fast or low). */
export function reasoningEffortFor(model: string, baseUrl = ""): "low" | "high" | undefined {
  if (isOpenCodeBase(baseUrl) || model === OPENCODE_DEFAULT_MODEL) return "high";
  return wantsLowReasoning(model) ? "low" : undefined;
}

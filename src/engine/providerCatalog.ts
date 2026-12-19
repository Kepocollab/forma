import type { LiveKeyConfig } from "./types";

export type WireProvider = LiveKeyConfig["provider"];

export const GATEWAY_BASE_URL = "https://api.thesys.dev/v1";
export const OPENAI_BASE_URL = "https://api.openai.com/v1";
export const GATEWAY_DEFAULT_MODEL = "google/gemini-4-hydrogen-free";
export const OPENAI_DEFAULT_MODEL = "gpt-6-luna";
export const MAX_PROVIDER_FLASH_MODELS = 5;
export const DEFAULT_GATEWAY_MODELS: readonly string[] = [
  "google/gemini-4-hydrogen-free",
  "google/gemini-4-neon-free",
  "nvidia/nemotron-3.5-lightning:free",
  "z-ai/glm-5.3:free",
  "liquid/lfm-3-1.7b:free",
] as const;

export interface ProviderPreset {
  id: string;
  label: string;
  labelFr: string;
  baseUrl: string;
  defaultModel: string;
  models: readonly string[];
  keyPlaceholder: string;
  wireProvider: WireProvider;
}

/** Official OpenAI-compatible Chat Completions endpoints — latest flash/fast models only (max 5, zero older duplicates). */
export const PROVIDER_PRESETS = [
  { id: "openui-gateway", label: "OpenUI Gateway", labelFr: "OpenUI Gateway", baseUrl: GATEWAY_BASE_URL, defaultModel: GATEWAY_DEFAULT_MODEL, models: DEFAULT_GATEWAY_MODELS, keyPlaceholder: "th-...", wireProvider: "openui-gateway" },
  { id: "openai", label: "OpenAI", labelFr: "OpenAI", baseUrl: OPENAI_BASE_URL, defaultModel: OPENAI_DEFAULT_MODEL, models: ["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol"], keyPlaceholder: "sk-...", wireProvider: "openai-compatible" },
  { id: "anthropic", label: "Claude", labelFr: "Claude", baseUrl: "https://api.anthropic.com/v1", defaultModel: "claude-haiku-5-5", models: ["claude-haiku-5-5", "claude-sonnet-5-5"], keyPlaceholder: "sk-ant-...", wireProvider: "openai-compatible" },
  { id: "gemini", label: "Gemini", labelFr: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", defaultModel: "gemini-4-hydrogen", models: ["gemini-4-hydrogen", "gemini-4-neon", "gemini-3.5-flash-lite"], keyPlaceholder: "AIza...", wireProvider: "openai-compatible" },
  { id: "deepseek", label: "DeepSeek", labelFr: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", defaultModel: "deepseek-flash", models: ["deepseek-flash"], keyPlaceholder: "sk-...", wireProvider: "openai-compatible" },
  { id: "openrouter", label: "OpenRouter", labelFr: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "openai/gpt-6-luna", models: ["openai/gpt-6-luna", "mistralai/mistral-5-flash", "deepseek/deepseek-v4.1-flash-1214", "anthropic/claude-haiku-5.5", "google/gemini-4-hydrogen"], keyPlaceholder: "sk-or-...", wireProvider: "openai-compatible" },
  { id: "groq", label: "Groq", labelFr: "Groq", baseUrl: "https://api.groq.com/openai/v1", defaultModel: "openai/gpt-oss-20b", models: ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"], keyPlaceholder: "gsk_...", wireProvider: "openai-compatible" },
  { id: "mistral", label: "Mistral", labelFr: "Mistral", baseUrl: "https://api.mistral.ai/v1", defaultModel: "mistral-5-nano", models: ["mistral-5-nano", "mistral-5-flash", "ministral-8b-latest", "ministral-3b-latest"], keyPlaceholder: "...", wireProvider: "openai-compatible" },
  { id: "custom", label: "Custom (HTTPS)", labelFr: "Autre (HTTPS)", baseUrl: "", defaultModel: OPENAI_DEFAULT_MODEL, models: [], keyPlaceholder: "Paste API key", wireProvider: "openai-compatible" },
] as const satisfies readonly ProviderPreset[];

export type ProviderId = (typeof PROVIDER_PRESETS)[number]["id"];

const normalize = (value: string): string => value.trim().replace(/\/+$/u, "").toLowerCase();

export function presetById(id: string): ProviderPreset {
  return PROVIDER_PRESETS.find((preset) => preset.id === id) ?? PROVIDER_PRESETS[0];
}

/** Curated endpoint first, else the gateway/custom fallback for the wire protocol. */
export function presetForBaseUrl(baseUrl?: string, wireProvider?: WireProvider): ProviderPreset {
  const clean = baseUrl ? normalize(baseUrl) : "";
  if (clean.length > 0) {
    const matched = PROVIDER_PRESETS.find((preset) => preset.baseUrl.length > 0 && normalize(preset.baseUrl) === clean);
    if (matched) return matched;
  }
  return presetById(wireProvider === "openui-gateway" ? "openui-gateway" : "custom");
}

/** Matches the fast-model list a live status advertises, so a reopened session keeps its provider. */
export function presetForModels(models?: readonly string[]): ProviderPreset | undefined {
  const known = models ?? [];
  if (known.length === 0) return;
  return PROVIDER_PRESETS.find((preset) =>
    preset.id !== "custom" && preset.id !== "openui-gateway" &&
    preset.models.length > 0 &&
    (preset.models.length >= 2 ? known.length >= 2 : known.length === 1 && known[0] === preset.models[0]) &&
    preset.models.every((model) => known.includes(model)) &&
    known.length <= preset.models.length + 1);
}

/** True only for the curated official HTTPS endpoints (no look-alike hosts). */
export function isTrustedProviderOrigin(url: string): boolean {
  const clean = normalize(url);
  return clean.length > 0 && PROVIDER_PRESETS.some((preset) => preset.baseUrl.length > 0 && normalize(preset.baseUrl) === clean);
}

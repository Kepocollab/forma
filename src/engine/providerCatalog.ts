import type { LiveKeyConfig } from "./types";

export type WireProvider = LiveKeyConfig["provider"];

export const GATEWAY_BASE_URL = "https://api.thesys.dev/v1";
export const OPENAI_BASE_URL = "https://api.openai.com/v1";
export const GATEWAY_DEFAULT_MODEL = "google/gemini-4-neon-free";
export const OPENAI_DEFAULT_MODEL = "gpt-4.1-mini";
export const DEFAULT_GATEWAY_MODELS: readonly string[] = [
  "google/gemini-4-neon-free",
  "google/gemini-3-flash",
  "openai/gpt-4.1-mini",
  "anthropic/claude-haiku-4.5",
  "openai/gpt-5-mini",
  "google/gemini-3-pro",
  "openai/gpt-4.1",
  "openai/gpt-5",
  "anthropic/claude-sonnet-4",
  "anthropic/claude-sonnet-4.5",
  "anthropic/claude-sonnet-5",
  "gpt-4.1-mini",
  "gpt-4.1",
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

/** Official OpenAI-compatible Chat Completions endpoints, fastest models first. */
export const PROVIDER_PRESETS = [
  { id: "openui-gateway", label: "OpenUI Gateway", labelFr: "OpenUI Gateway", baseUrl: GATEWAY_BASE_URL, defaultModel: GATEWAY_DEFAULT_MODEL, models: DEFAULT_GATEWAY_MODELS, keyPlaceholder: "th-...", wireProvider: "openui-gateway" },
  { id: "openai", label: "OpenAI", labelFr: "OpenAI", baseUrl: OPENAI_BASE_URL, defaultModel: OPENAI_DEFAULT_MODEL, models: ["gpt-4.1-mini", "gpt-4.1", "gpt-5-mini", "gpt-5", "o4-mini"], keyPlaceholder: "sk-...", wireProvider: "openai-compatible" },
  { id: "anthropic", label: "Claude", labelFr: "Claude", baseUrl: "https://api.anthropic.com/v1", defaultModel: "claude-haiku-4-5", models: ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-sonnet-4"], keyPlaceholder: "sk-ant-...", wireProvider: "openai-compatible" },
  { id: "gemini", label: "Gemini", labelFr: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", defaultModel: "gemini-2.5-flash", models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"], keyPlaceholder: "AIza...", wireProvider: "openai-compatible" },
  { id: "deepseek", label: "DeepSeek", labelFr: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", defaultModel: "deepseek-chat", models: ["deepseek-chat", "deepseek-reasoner"], keyPlaceholder: "sk-...", wireProvider: "openai-compatible" },
  { id: "openrouter", label: "OpenRouter", labelFr: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "google/gemini-2.5-flash", models: ["google/gemini-2.5-flash", "anthropic/claude-sonnet-4.5", "openai/gpt-4.1-mini", "deepseek/deepseek-chat-v3-0324"], keyPlaceholder: "sk-or-...", wireProvider: "openai-compatible" },
  { id: "groq", label: "Groq", labelFr: "Groq", baseUrl: "https://api.groq.com/openai/v1", defaultModel: "llama-3.3-70b-versatile", models: ["llama-3.3-70b-versatile", "qwen-qwq-32b"], keyPlaceholder: "gsk_...", wireProvider: "openai-compatible" },
  { id: "mistral", label: "Mistral", labelFr: "Mistral", baseUrl: "https://api.mistral.ai/v1", defaultModel: "mistral-small-latest", models: ["mistral-small-latest", "mistral-large-latest"], keyPlaceholder: "...", wireProvider: "openai-compatible" },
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
  if (known.length < 2) return;
  return PROVIDER_PRESETS.find((preset) =>
    preset.id !== "custom" && preset.id !== "openui-gateway" &&
    preset.models.every((model) => known.includes(model)) &&
    known.length <= preset.models.length + 1);
}

/** True only for the curated official HTTPS endpoints (no look-alike hosts). */
export function isTrustedProviderOrigin(url: string): boolean {
  const clean = normalize(url);
  return clean.length > 0 && PROVIDER_PRESETS.some((preset) => preset.baseUrl.length > 0 && normalize(preset.baseUrl) === clean);
}

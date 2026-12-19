/**
 * Curated latest flash/fast models per official provider base URL (max 5, zero older duplicates).
 * Mirrored in `src/engine/providerCatalog.ts` and `engine-rs/src/provider_models.rs`.
 */
export const GATEWAY_BASE_URL = "https://api.thesys.dev/v1";
export const OPENAI_BASE_URL = "https://api.openai.com/v1";
export const GATEWAY_DEFAULT_MODEL = "google/gemini-4-hydrogen-free";
export const OPENAI_DEFAULT_MODEL = "gpt-6-luna";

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

export function curatedModelsForBase(baseUrl: string): string[] {
  const clean = baseUrl.trim().replace(/\/+$/, "").toLowerCase();
  const hit = PROVIDER_MODELS.find(([base]) => base === clean);
  return hit ? [...hit[1]] : [];
}

export function wantsLowReasoning(model: string): boolean {
  return model.endsWith("-free") || model.endsWith(":free") || model === "deepseek-flash" || model.startsWith("deepseek-v4.1-flash") || model.includes("/deepseek-v4.1-flash");
}

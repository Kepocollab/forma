//! Curated latest flash/fast models per official provider base URL (max 5, zero older duplicates).
//! Mirrored in `src/engine/providerCatalog.ts` and `server/providerModels.ts`.

pub const GATEWAY_BASE: &str = "https://api.thesys.dev/v1";
pub const OPENAI_BASE: &str = "https://api.openai.com/v1";
pub const GATEWAY_MODEL: &str = "google/gemini-4-hydrogen-free";
pub const DIRECT_MODEL: &str = "gpt-6-luna";
pub const OPENCODE_MODEL: &str = "deepseek-v4.1-flash";

pub const DEFAULT_MODELS: [&str; 5] = [
    "google/gemini-4-hydrogen-free",
    "google/gemini-4-neon-free",
    "nvidia/nemotron-3.5-lightning:free",
    "z-ai/glm-5.3:free",
    "liquid/lfm-3-1.7b:free",
];

pub const ENV_FALLBACKS: [(&str, &str, &str); 6] = [
    ("OPENROUTER_API_KEY", "https://openrouter.ai/api/v1", "openai/gpt-6-luna"),
    ("DEEPSEEK_API_KEY", "https://api.deepseek.com/v1", "deepseek-flash"),
    ("GEMINI_API_KEY", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-4-hydrogen"),
    ("ANTHROPIC_API_KEY", "https://api.anthropic.com/v1", "claude-haiku-5-5"),
    ("GROQ_API_KEY", "https://api.groq.com/openai/v1", "openai/gpt-oss-20b"),
    ("MISTRAL_API_KEY", "https://api.mistral.ai/v1", "mistral-5-nano"),
];

pub fn is_opencode_base(base_url: &str) -> bool {
    let lower = base_url.trim().to_ascii_lowercase();
    let rest = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://")).unwrap_or(&lower);
    let host = rest.split(['/', ':', '?']).next().unwrap_or("");
    host == "opencode.ai" || host.ends_with(".opencode.ai")
}

pub fn curated_models_for_base(base_url: &str) -> Vec<String> {
    if is_opencode_base(base_url) { return vec![OPENCODE_MODEL.to_string()]; }
    let clean = base_url.trim().trim_end_matches('/').to_ascii_lowercase();
    let list: &[&str] = match clean.as_str() {
        "https://api.thesys.dev/v1" => &DEFAULT_MODELS,
        "https://api.openai.com/v1" => &["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol"],
        "https://api.anthropic.com/v1" => &["claude-haiku-5-5", "claude-sonnet-5-5"],
        "https://generativelanguage.googleapis.com/v1beta/openai" => &["gemini-4-hydrogen", "gemini-4-neon", "gemini-3.5-flash-lite"],
        "https://api.deepseek.com/v1" => &["deepseek-flash"],
        "https://openrouter.ai/api/v1" => &["openai/gpt-6-luna", "mistralai/mistral-5-flash", "deepseek/deepseek-v4.1-flash-1214", "anthropic/claude-haiku-5.5", "google/gemini-4-hydrogen"],
        "https://api.groq.com/openai/v1" => &["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"],
        "https://api.mistral.ai/v1" => &["mistral-5-nano", "mistral-5-flash", "ministral-8b-latest", "ministral-3b-latest"],
        _ => &[],
    };
    list.iter().map(|m| (*m).to_string()).collect()
}

//! Live-provider configuration resolved from `.env` and the process environment.

use std::env;
use std::fs;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use crate::json::Json;
use crate::live::runtime::{get_runtime_key, RuntimeLiveKey};
use crate::provider_models::{curated_models_for_base, is_opencode_base, DEFAULT_MODELS, DIRECT_MODEL, ENV_FALLBACKS, GATEWAY_BASE, GATEWAY_MODEL, OPENAI_BASE, OPENCODE_MODEL};

const DOTENV: &str = ".env";

/// Credentials, provider and model allowlist for the `/api/live` bridge.
pub struct LiveConfig {
    pub api_key: Option<String>,
    pub provider: &'static str,
    pub base_url: String,
    pub default_model: String,
    pub models: Vec<String>,
    /// `"session"` (one-click RAM key), `"env"` or `"none"`.
    pub source: &'static str,
}

impl LiveConfig {
    /// One-click session key first, then `.env` / process environment.
    /// The session key is RAM-only and is never serialized back.
    pub fn resolve() -> LiveConfig {
        if let Some(runtime) = get_runtime_key() {
            return Self::from_runtime(&runtime);
        }
        Self::from_env()
    }

    /// Process environment wins over `.env`; a missing `.env` is not an error.
    pub fn from_env() -> LiveConfig {
        let dotenv = cached_dotenv();
        Self::from_sources(&dotenv, &|key| env::var(key).ok())
    }

    /// Build a config from an explicit in-memory session key.
    pub(crate) fn from_runtime(runtime: &RuntimeLiveKey) -> LiveConfig {
        let gateway = runtime.provider != "openai-compatible";
        let (provider, base, model) = if gateway {
            ("openui-gateway", GATEWAY_BASE, GATEWAY_MODEL)
        } else {
            ("openai-compatible", OPENAI_BASE, DIRECT_MODEL)
        };
        let base_url = runtime
            .base_url
            .as_deref()
            .map(str::trim)
            .filter(|url| !url.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| base.to_string());
        let default_model = runtime
            .model
            .as_deref()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| model.to_string());
        let mut models = curated_models_for_base(&base_url);
        if models.is_empty() && gateway { models = default_models(); }
        if !models.iter().any(|allowed| allowed == &default_model) {
            models.insert(0, default_model.clone());
        }
        LiveConfig { api_key: Some(runtime.api_key.clone()), provider, base_url, default_model, models, source: "session" }
    }

    /// Deterministic variant used by unit tests.
    #[cfg(test)]
    pub fn from_lookup(lookup: &impl Fn(&str) -> Option<String>) -> LiveConfig {
        Self::from_sources(&[], lookup)
    }

    pub(crate) fn from_sources(dotenv: &[(String, String)], lookup: &impl Fn(&str) -> Option<String>) -> LiveConfig {
        let get = |key: &str| -> Option<String> {
            let raw = lookup(key).or_else(|| dotenv.iter().rev().find(|(name, _)| name == key).map(|(_, value)| value.clone()));
            raw.map(|value| value.trim().to_string()).filter(|value| !value.is_empty())
        };
        let (opencode, thesys, openui_base, requested) = (get("OPENCODE_API_KEY"), get("THESYS_API_KEY"), get("OPENUI_BASE_URL"), get("OPENUI_MODEL"));
        let opencode_base = get("OPENCODE_BASE_URL").or_else(|| openui_base.clone().filter(|url| is_opencode_base(url)));
        if let (Some(key), Some(base)) = (opencode, opencode_base) {
            let model = requested.unwrap_or_else(|| OPENCODE_MODEL.to_string());
            return LiveConfig { api_key: Some(key), provider: "openai-compatible", base_url: base, default_model: model.clone(), models: vec![model], source: "env" };
        }
        let (api_key, provider, base_url, default_model) = match thesys {
            Some(key) => {
                let custom = openui_base.as_deref().filter(|url| !url.contains("thesys.dev"));
                let provider = if custom.is_some() { "openai-compatible" } else { "openui-gateway" };
                let base = custom.map(str::to_string).unwrap_or_else(|| openui_base.clone().unwrap_or_else(|| GATEWAY_BASE.to_string()));
                let gw_model = get("FORMA_OPENUI_MODEL").or_else(|| requested.clone());
                (Some(key), provider, base, gw_model.unwrap_or_else(|| GATEWAY_MODEL.to_string()))
            }
            None => {
                if let Some(key) = get("OPENUI_API_KEY").or_else(|| get("OPENAI_API_KEY")) {
                    (
                        Some(key), "openai-compatible",
                        openui_base.unwrap_or_else(|| OPENAI_BASE.to_string()),
                        requested.unwrap_or_else(|| DIRECT_MODEL.to_string()),
                    )
                } else if let Some((key, fallback_base, fallback_model)) = ENV_FALLBACKS
                    .iter()
                    .find_map(|(name, base, model)| get(name).map(|key| (key, *base, *model)))
                {
                    (
                        Some(key), "openai-compatible",
                        openui_base.unwrap_or_else(|| fallback_base.to_string()),
                        requested.unwrap_or_else(|| fallback_model.to_string()),
                    )
                } else {
                    (None, "none", String::new(), String::new())
                }
            }
        };
        let mut models: Vec<String> = get("FORMA_LIVE_MODELS").or_else(|| get("OPENUI_ALLOWED_MODELS"))
            .map(|list| list.split(',').map(str::trim).filter(|model| !model.is_empty()).map(str::to_string).collect())
            .unwrap_or_else(|| {
                let curated = curated_models_for_base(&base_url);
                if !curated.is_empty() { curated } else if default_model.is_empty() { default_models() } else { Vec::new() }
            });
        if !default_model.is_empty() && !models.iter().any(|model| model == &default_model) {
            models.insert(0, default_model.clone());
        }
        let source = if api_key.is_some() { "env" } else { "none" };
        LiveConfig { api_key, provider, base_url, default_model, models, source }
    }

    /// Absolute `/chat/completions` URL for the configured base.
    pub fn endpoint(&self) -> String {
        format!("{}/chat/completions", self.base_url.trim_end_matches('/'))
    }

    /// Public status payload: never contains the API key or any part of it.
    pub fn status_json(&self) -> String {
        let models = self.models.iter().map(|model| Json::Str(model.clone())).collect();
        let mut status = vec![
            ("ok".to_string(), Json::Bool(true)),
            ("available".to_string(), Json::Bool(self.api_key.is_some())),
            ("provider".to_string(), Json::Str(self.provider.to_string())),
            ("model".to_string(), Json::Str(self.default_model.clone())),
            ("models".to_string(), Json::Arr(models)),
            ("source".to_string(), Json::Str(self.source.to_string())),
            ("supportsApprovedVariant".into(), Json::Bool(true)),
            ("supportsApprovedField".into(), Json::Bool(true)),
            ("supportsApprovedEdit".into(), Json::Bool(true)),
            ("supportsCreationRevision".into(), Json::Bool(true)),
        ];
        if let Some(route) = crate::live::reviewed::status(self) { status.push(("reviewedRoute".into(), route)); }
        if let Some(routes) = crate::live::reviewed::routes_map(self) { status.push(("reviewedRoutes".into(), routes)); }
        Json::Obj(status).to_json_string()
    }
}

fn default_models() -> Vec<String> {
    DEFAULT_MODELS.iter().map(|model| model.to_string()).collect()
}

/// Free-tier gateway models think deeply by default (TTFC 28-38 s measured);
/// the gateway accepts `reasoning_effort: "low"` for them (HTTP 200, TTFC ~11 s).
pub fn wants_low_reasoning(model: &str) -> bool {
    model.ends_with("-free") || model.ends_with(":free") || model == "deepseek-flash" || model.contains("/deepseek-v4.1-flash")
}
/// OpenCode DeepSeek V4.1 Flash 1214 always uses `"high"` reasoning (never low/fast/ultra-fast).
pub fn reasoning_effort_for(model: &str, base_url: &str) -> Option<&'static str> {
    if is_opencode_base(base_url) || model == OPENCODE_MODEL { Some("high") } else if wants_low_reasoning(model) { Some("low") } else { None }
}

#[derive(Default)]
struct DotenvCache {
    sig: Option<(Option<SystemTime>, u64)>,
    entries: Vec<(String, String)>,
}

impl DotenvCache {
    fn load(&mut self, path: &Path) -> Vec<(String, String)> {
        let Ok(meta) = fs::metadata(path) else { self.sig = None; self.entries.clear(); return Vec::new(); };
        let sig = (meta.modified().ok(), meta.len());
        if self.sig == Some(sig) { return self.entries.clone(); }
        let entries = fs::read_to_string(path).map(|text| parse_dotenv(&text)).unwrap_or_default();
        self.sig = Some(sig);
        self.entries = entries.clone();
        entries
    }
}

/// Returns parsed `.env` entries cached by `(mtime, len)` to avoid redundant disk reads.
pub fn cached_dotenv() -> Vec<(String, String)> {
    static CACHE: OnceLock<Mutex<DotenvCache>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(DotenvCache::default()));
    cache.lock().unwrap_or_else(|p| p.into_inner()).load(Path::new(DOTENV))
}

/// Looks up one non-empty key from the cached `.env` entries (last entry wins).
pub fn dotenv_get(key: &str) -> Option<String> {
    cached_dotenv().into_iter().rev().find(|(name, _)| name == key)
        .map(|(_, value)| value.trim().to_string()).filter(|value| !value.is_empty())
}

/// Parse `.env` text: blank lines and `#` comments ignored, quotes trimmed.
pub fn parse_dotenv(contents: &str) -> Vec<(String, String)> {
    contents
        .lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') { return None; }
            let line = line.strip_prefix("export ").unwrap_or(line).trim();
            let (key, value) = line.split_once('=')?;
            let key = key.trim();
            if key.is_empty() { return None; }
            Some((key.to_string(), unquote(value.trim()).to_string()))
        })
        .collect()
}

fn unquote(value: &str) -> &str {
    let bytes = value.as_bytes();
    if bytes.len() >= 2 {
        let mark = bytes[0];
        if (mark == b'"' || mark == b'\'') && bytes[bytes.len() - 1] == mark {
            return &value[1..value.len() - 1];
        }
    }
    value
}

#[cfg(test)]
mod tests {
    use super::{reasoning_effort_for, wants_low_reasoning, LiveConfig, ENV_FALLBACKS};

    fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let owned: Vec<(String, String)> = pairs.iter().map(|(name, value)| (name.to_string(), value.to_string())).collect();
        move |key| owned.iter().find(|(name, _)| name == key).map(|(_, value)| value.clone())
    }

    #[test]
    fn low_reasoning_only_for_free_and_deepseek_flash_models() {
        assert!(wants_low_reasoning("google/gemini-4-neon-free"));
        assert!(wants_low_reasoning("nvidia/nemotron-3.5-lightning:free"));
        assert!(wants_low_reasoning("deepseek-flash"));
        assert!(wants_low_reasoning("deepseek/deepseek-v4.1-flash-1214"));
        assert!(!wants_low_reasoning("gpt-6-luna"));
        assert!(!wants_low_reasoning("claude-haiku-5-5"));
        assert_eq!(reasoning_effort_for("deepseek-v4.1-flash", "https://api.opencode.ai/v1"), Some("high"));
    }

    #[test]
    fn every_direct_provider_env_key_resolves() {
        for (name, base, model) in ENV_FALLBACKS {
            let config = LiveConfig::from_lookup(&lookup(&[(name, "demo-provider-fixture-key")]));
            assert_eq!(config.provider, "openai-compatible", "{name}");
            assert_eq!(config.base_url, base, "{name}");
            assert_eq!(config.default_model, model, "{name}");
            assert_eq!(config.source, "env", "{name}");
            assert_eq!(config.endpoint(), format!("{base}/chat/completions"));
        }
    }

    #[test]
    fn primary_keys_keep_their_precedence() {
        let opencode = LiveConfig::from_lookup(&lookup(&[
            ("OPENCODE_API_KEY", "demo-opencode"),
            ("OPENCODE_BASE_URL", "https://api.opencode.ai/v1"),
            ("THESYS_API_KEY", "demo-thesys"),
        ]));
        assert_eq!(opencode.provider, "openai-compatible");
        assert_eq!(opencode.default_model, "deepseek-v4.1-flash");
        assert_eq!(opencode.models, vec!["deepseek-v4.1-flash"]);
        let gateway = LiveConfig::from_lookup(&lookup(&[
            ("THESYS_API_KEY", "demo-thesys"),
            ("ANTHROPIC_API_KEY", "demo-anthropic"),
        ]));
        assert_eq!(gateway.provider, "openui-gateway");
        assert_eq!(gateway.base_url, "https://api.thesys.dev/v1");
        let direct = LiveConfig::from_lookup(&lookup(&[
            ("OPENAI_API_KEY", "demo-openai"),
            ("GEMINI_API_KEY", "demo-gemini"),
        ]));
        assert_eq!(direct.provider, "openai-compatible");
        assert_eq!(direct.base_url, "https://api.openai.com/v1");
        assert_eq!(direct.default_model, "gpt-6-luna");
        assert_eq!(direct.models, vec!["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol"]);
    }

    #[test]
    fn dotenv_cache_reuses_entries_and_reloads_on_edit() {
        let path = std::env::temp_dir().join(format!("forma-dotenv-cache-{}.env", std::process::id()));
        let mut cache = super::DotenvCache::default();
        std::fs::write(&path, "FOO=first\n").unwrap();
        assert_eq!(cache.load(&path), vec![("FOO".into(), "first".into())]);
        assert_eq!(cache.load(&path), vec![("FOO".into(), "first".into())]);
        std::fs::write(&path, "FOO=second-longer\n").unwrap();
        assert_eq!(cache.load(&path), vec![("FOO".into(), "second-longer".into())]);
        let _ = std::fs::remove_file(&path);
        assert!(cache.load(&path).is_empty());
    }
}

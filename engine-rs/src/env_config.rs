//! Live-provider configuration resolved from `.env` and the process environment.

use std::env;
use std::fs;

use crate::json::Json;
use crate::live::runtime::{get_runtime_key, RuntimeLiveKey};

const GATEWAY_BASE: &str = "https://api.thesys.dev/v1";
const OPENAI_BASE: &str = "https://api.openai.com/v1";
const GATEWAY_MODEL: &str = "google/gemini-4-neon-free";
const DIRECT_MODEL: &str = "gpt-4.1-mini";
const DOTENV: &str = ".env";
const DEFAULT_MODELS: [&str; 13] = [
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
];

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
        let dotenv = fs::read_to_string(DOTENV).map(|text| parse_dotenv(&text)).unwrap_or_default();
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
        let mut models = default_models();
        if !models.iter().any(|allowed| allowed == &default_model) {
            models.push(default_model.clone());
        }
        LiveConfig {
            api_key: Some(runtime.api_key.clone()),
            provider,
            base_url,
            default_model,
            models,
            source: "session",
        }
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
        let (thesys, openui_base, requested) = (get("THESYS_API_KEY"), get("OPENUI_BASE_URL"), get("OPENUI_MODEL"));
        let (api_key, provider, base_url, default_model) = match thesys {
            Some(key) => {
                let custom = openui_base.as_deref().filter(|url| !url.contains("thesys.dev"));
                let provider = if custom.is_some() { "openai-compatible" } else { "openui-gateway" };
                let base = custom.map(str::to_string).unwrap_or_else(|| openui_base.clone().unwrap_or_else(|| GATEWAY_BASE.to_string()));
                let gw_model = get("FORMA_OPENUI_MODEL").or_else(|| requested.clone());
                (Some(key), provider, base, gw_model.unwrap_or_else(|| GATEWAY_MODEL.to_string()))
            }
            None => match get("OPENUI_API_KEY").or_else(|| get("OPENAI_API_KEY")) {
                Some(key) => (
                    Some(key), "openai-compatible",
                    openui_base.unwrap_or_else(|| OPENAI_BASE.to_string()),
                    requested.unwrap_or_else(|| DIRECT_MODEL.to_string()),
                ),
                None => (None, "none", String::new(), String::new()),
            },
        };
        let mut models: Vec<String> = get("OPENUI_ALLOWED_MODELS")
            .map(|list| list.split(',').map(str::trim).filter(|model| !model.is_empty()).map(str::to_string).collect())
            .unwrap_or_else(default_models);
        if !default_model.is_empty() && !models.iter().any(|model| model == &default_model) {
            models.push(default_model.clone());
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
    model.ends_with("-free")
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
    use super::wants_low_reasoning;

    #[test]
    fn low_reasoning_only_for_free_models() {
        assert!(wants_low_reasoning("google/gemini-4-neon-free"));
        assert!(!wants_low_reasoning("gpt-4.1-mini"));
        assert!(!wants_low_reasoning("openai/gpt-5"));
    }
}

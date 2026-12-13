use super::Rejection;
use crate::{env_config::LiveConfig, json::Json};

/// Explicitly lock the existing free Gateway route for isolated checks.
pub(super) fn locked_route(payload: &Json, config: &LiveConfig, model: &str, patch: bool, fixed: bool)
    -> Result<Option<Json>, Rejection>
{
    if !fixed { return Ok(None); }
    if config.provider != "openui-gateway"
        || config.endpoint() != "https://api.thesys.dev/v1/chat/completions"
        || model != "google/gemini-4-neon-free"
        || patch
        || payload.get("currentCode").and_then(Json::as_str).is_some_and(|s| !s.trim().is_empty())
        || matches!(payload.get("history"), Some(Json::Arr(history)) if !history.is_empty())
    {
        return Err((400, "fixed_provider_guard", "This isolated check requires the configured free Gateway model and a new prompt with no history.".to_string()));
    }
    Ok(Some(Json::Obj(vec![("allow_fallbacks".into(), Json::Bool(false))])))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restricts_the_route_and_context_only_when_enabled() {
        let config = LiveConfig::from_lookup(&|k| {
            (k == "THESYS_API_KEY").then(|| "synthetic".into())
        });
        let clean = Json::parse(r#"{"prompt":"Fictional only"}"#).unwrap();
        let scoped = locked_route(&clean, &config, &config.default_model, false, true)
            .unwrap().unwrap().to_json_string();
        assert_eq!(scoped, "{\"allow_fallbacks\":false}");
        let history = Json::parse(r#"{"history":[{"role":"user","content":"mock"}]}"#).unwrap();
        assert!(locked_route(&history, &config, &config.default_model, false, true).is_err());
        assert!(locked_route(&clean, &config, "gpt-4.1", false, true).is_err());
        assert!(locked_route(&clean, &config, &config.default_model, true, true).is_err());
        assert!(locked_route(&history, &config, &config.default_model, false, false).unwrap().is_none());
    }
}

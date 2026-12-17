//! A route reviewed in the browser can match only the effective local server
//! config. No credential, internal endpoint or account path crosses this gate.
use crate::env_config::LiveConfig;
use crate::json::Json;

use super::Rejection;

pub(super) const SYSTEM: &str = include_str!("../../prompts/reviewed-prompt.txt");

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub(super) enum Kind { Field, Variant, Edit, Creation }

fn fnv_mix(seed: u64, parts: &[&str]) -> u64 {
    let mut hash = seed;
    for part in parts {
        for &byte in part.as_bytes() {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x100000001b3);
        }
        hash ^= 0xff;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash ^ (hash >> 33)
}

fn revision(config: &LiveConfig, model: &str) -> String {
    // Deterministic across restarts for the same env/session credential + route
    // without exposing any credential bytes to the browser.
    let key = config.api_key.as_deref().unwrap_or("");
    let endpoint = config.endpoint();
    let parts = [config.provider, config.source, model, config.default_model.as_str(), endpoint.as_str(), key];
    let hi = fnv_mix(0xcbf29ce484222325, &parts);
    let lo = fnv_mix(0x84222325cbf29ce4, &parts);
    format!("{hi:016x}{lo:016x}")
}

pub(crate) fn status_for_model(config: &LiveConfig, model: &str) -> Option<Json> {
    let origin = match (config.provider, config.endpoint().as_str(), config.source) {
        ("openai-compatible", "https://api.openai.com/v1/chat/completions", "env" | "session") => "https://api.openai.com",
        ("openui-gateway", "https://api.thesys.dev/v1/chat/completions", "env" | "session") => "https://api.thesys.dev",
        _ => "",
    };
    if origin.is_empty() || config.api_key.as_deref().is_none_or(|key| key.trim().is_empty()) ||
        model.is_empty() || model.len() > 128 { return None; }
    let token = revision(config, model);
    Some(Json::Obj(vec![
        ("origin".into(), Json::Str(origin.to_owned())),
        ("provider".into(), Json::Str(config.provider.to_owned())),
        ("model".into(), Json::Str(model.to_owned())),
        ("source".into(), Json::Str(config.source.to_owned())),
        ("revision".into(), Json::Str(token)),
    ]))
}

pub(crate) fn status(config: &LiveConfig) -> Option<Json> {
    status_for_model(config, &config.default_model)
}

pub(crate) fn routes_map(config: &LiveConfig) -> Option<Json> {
    let mut entries = Vec::new();
    for model in &config.models {
        if let Some(route) = status_for_model(config, model) {
            entries.push((model.clone(), route));
        }
    }
    if entries.is_empty() { None } else { Some(Json::Obj(entries)) }
}

const ROUTE_KEYS: &[&str] = &["origin", "provider", "model", "source", "revision"];

fn fields_match(value: &Json, required: &[&str], optional: &[&str]) -> bool {
    let Json::Obj(entries) = value else { return false; };
    entries.iter().enumerate().all(|(index, (name, _))|
        (required.contains(&name.as_str()) || optional.contains(&name.as_str())) &&
        !entries[..index].iter().any(|(n, _)| n == name)
    ) && required.iter().all(|name| value.get(name).is_some())
}

fn text(raw: Option<&Json>, limit: usize, breaks: bool) -> Option<&str> {
    let value = raw?.as_str()?;
    if value.trim().is_empty() || value.encode_utf16().count() > limit ||
        value.chars().any(|c| c.is_control() && !(breaks && matches!(c, '\t' | '\r' | '\n'))) {
        return None;
    }
    Some(value)
}

fn invalid() -> Rejection {
    (400, "reviewed_request_invalid", "Only the approved value and instruction can be sent.".to_owned())
}

fn is_field_payload(prompt: &str) -> bool {
    let prompt = prompt.trim();
    if prompt.starts_with("Rewrite exactly one selected plain-text field.") { return true; }
    if !prompt.starts_with('{') { return false; }
    Json::parse(prompt).is_ok_and(|data| data.get("value").is_some() && data.get("instruction").is_some())
}

fn route_shape(approved: &Json) -> bool {
    if !fields_match(approved, ROUTE_KEYS, &[]) { return false; }
    let (Some(origin), Some(provider), Some(source), Some(model), Some(token)) = (
        approved.get("origin").and_then(Json::as_str),
        approved.get("provider").and_then(Json::as_str),
        approved.get("source").and_then(Json::as_str),
        approved.get("model").and_then(Json::as_str),
        approved.get("revision").and_then(Json::as_str),
    ) else { return false; };
    origin.len() <= 128 && !model.is_empty() && model.len() <= 128 &&
        matches!(source, "env" | "session") && matches!(provider, "openui-gateway" | "openai-compatible") &&
        matches!(token.len(), 20..=128) && token.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

fn check_route(approved: &Json, config: &LiveConfig) -> Result<String, Rejection> {
    let model = approved.get("model").and_then(Json::as_str).unwrap_or("");
    let allowlisted = model == config.default_model || config.models.iter().any(|allowed| allowed == model);
    let selected = if allowlisted { status_for_model(config, model) } else { None };
    if selected.is_some_and(|selected| ROUTE_KEYS.iter().all(|key| selected.get(key) == approved.get(key))) {
        Ok(model.to_owned())
    } else {
        Err((409, "reviewed_route_changed", "The approved AI route changed. Review the new route before sending.".to_owned()))
    }
}

pub(super) fn request(body: &Json, config: &LiveConfig) -> Result<Option<(String, String)>, Rejection> {
    // Retire the legacy envelope outright. Otherwise its root prompt could
    // become an ordinary generation after a mixed deployment or downgrade.
    if body.get("reviewedRoute").is_some() { return Err(invalid()); }
    let Some(field) = body.get("approvedField") else {
        if body.get("prompt").and_then(Json::as_str).is_some_and(is_field_payload) { return Err(invalid()); }
        return Ok(None);
    };
    if !fields_match(body, &["approvedField"], &["currentCode", "model"]) ||
        !fields_match(field, &["route", "value", "instruction"], &[]) ||
        !matches!(body.get("currentCode"), None | Some(Json::Null)) ||
        !matches!(body.get("model"), None | Some(Json::Null)) {
        return Err(invalid());
    }
    let approved = field.get("route").filter(|route| route_shape(route)).ok_or_else(invalid)?;
    let value = text(field.get("value"), 480, false).ok_or_else(invalid)?;
    let instruction = text(field.get("instruction"), 1600, true).ok_or_else(invalid)?;
    let model = check_route(approved, config)?;
    let input = Json::Obj(vec![
        ("value".into(), Json::Str(value.to_owned())),
        ("instruction".into(), Json::Str(instruction.to_owned())),
    ]).to_json_string();
    Ok(Some((input, model)))
}

fn variant_invalid() -> Rejection {
    (400, "approved_variant_invalid", "Only the approved text can be sent to create this variant.".to_owned())
}

pub(super) fn variant(body: &Json, config: &LiveConfig) -> Result<Option<(String, String)>, Rejection> {
    let Some(envelope) = body.get("approvedVariant") else { return Ok(None); };
    if !fields_match(body, &["approvedVariant"], &["currentCode", "model"]) ||
        !fields_match(envelope, &["route", "prompt"], &[]) ||
        !matches!(body.get("currentCode"), None | Some(Json::Null)) ||
        !matches!(body.get("model"), None | Some(Json::Null)) {
        return Err(variant_invalid());
    }
    let approved = envelope.get("route").filter(|route| route_shape(route)).ok_or_else(variant_invalid)?;
    let prompt = text(envelope.get("prompt"), 16000, true).ok_or_else(variant_invalid)?;
    let model = check_route(approved, config)?;
    Ok(Some((prompt.to_owned(), model)))
}

/// The approved reference and instruction are separate data, never ordinary patch input.
pub(super) struct Edit<'a> {
    pub(super) instruction: &'a str,
    pub(super) program: &'a str,
    pub(super) model: String,
}

fn edit_invalid() -> Rejection {
    (400, "approved_edit_invalid", "Only the approved reference program and instruction can be sent.".to_owned())
}

// Ignore invisible formatting when checking emptiness, without rewriting any
// character of accepted text. Formatting inside ordinary Unicode text is preserved.
fn edit_text(raw: Option<&Json>, limit: usize) -> Option<&str> {
    text(raw, limit, true).filter(|value| value.chars().any(|c| !c.is_whitespace() && !matches!(c,
        '\u{00AD}' | '\u{034F}' | '\u{061C}' | '\u{115F}'..='\u{1160}' |
        '\u{17B4}'..='\u{17B5}' | '\u{180B}'..='\u{180F}' | '\u{200B}'..='\u{200F}' |
        '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{3164}' |
        '\u{FE00}'..='\u{FE0F}' | '\u{FEFF}' | '\u{FFA0}' | '\u{FFF0}'..='\u{FFF8}' |
        '\u{1BCA0}'..='\u{1BCA3}' | '\u{1D173}'..='\u{1D17A}' | '\u{E0000}'..='\u{E0FFF}')))
}

pub(super) fn edit<'a>(body: &'a Json, config: &LiveConfig) -> Result<Option<Edit<'a>>, Rejection> {
    let Some(envelope) = body.get("approvedEdit") else { return Ok(None); };
    if !fields_match(body, &["approvedEdit"], &["currentCode", "model"]) ||
        !fields_match(envelope, &["route", "instruction", "program"], &[]) ||
        !matches!(body.get("currentCode"), None | Some(Json::Null)) ||
        !matches!(body.get("model"), None | Some(Json::Null)) {
        return Err(edit_invalid());
    }
    let approved = envelope.get("route").filter(|route| route_shape(route)).ok_or_else(edit_invalid)?;
    let instruction = edit_text(envelope.get("instruction"), 4000).ok_or_else(edit_invalid)?;
    let program = edit_text(envelope.get("program"), 8000).ok_or_else(edit_invalid)?;
    let model = check_route(approved, config)?;
    Ok(Some(Edit { instruction, program, model }))
}


pub(super) struct Creation<'a> {
    pub(super) prompt: &'a str,
    pub(super) revision: &'a str,
    pub(super) model: String,
}

pub(super) fn creation<'a>(body: &'a Json, config: &LiveConfig) -> Result<Option<Creation<'a>>, Rejection> {
    let Some(envelope) = body.get("approvedCreation") else { return Ok(None); };
    let invalid = || (409, "reviewed_route_changed", "The creation route or request cannot be verified.".to_owned());
    if config.source != "env" || !fields_match(body, &["approvedCreation", "currentCode", "model"], &[]) ||
        !fields_match(envelope, &["route", "prompt"], &[]) ||
        !matches!(body.get("currentCode"), Some(Json::Null)) ||
        !matches!(body.get("model"), Some(Json::Null)) {
        return Err(invalid());
    }
    let approved = envelope.get("route").filter(|route| route_shape(route)).ok_or_else(invalid)?;
    let prompt = edit_text(envelope.get("prompt"), 16000).ok_or_else(invalid)?;
    let revision = approved.get("revision").and_then(Json::as_str).ok_or_else(invalid)?;
    let model = check_route(approved, config)?;
    Ok(Some(Creation { prompt, revision, model }))
}


//! A route reviewed in the browser can match only the effective local server
//! config. No credential, internal endpoint or account path crosses this gate.
use std::collections::{hash_map::RandomState, VecDeque};
use std::hash::BuildHasher;
use std::sync::{Mutex, OnceLock};

use crate::env_config::LiveConfig;
use crate::json::Json;

use super::Rejection;

pub(super) const SYSTEM: &str = include_str!("../../prompts/reviewed-prompt.txt");

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub(super) enum Kind { Field, Variant, Edit, Creation }

struct Versions {
    first: RandomState,
    second: RandomState,
    instance: u64,
    next: u64,
    tickets: VecDeque<((u64, u64), u64)>,
}

fn revision(config: &LiveConfig) -> String {
    static ROUTES: OnceLock<Mutex<Versions>> = OnceLock::new();
    let mut state = ROUTES.get_or_init(|| {
        let first = RandomState::new();
        let instance = first.hash_one("forma-reviewed-route-instance");
        Mutex::new(Versions { first, second: RandomState::new(), instance, next: 0, tickets: VecDeque::new() })
    }).lock().unwrap_or_else(|poison| poison.into_inner());
    // Hashing is only for in-memory equality. The return value is an opaque
    // process id plus sequence; never give the browser a credential fingerprint.
    let identity = (config.provider, config.source, config.default_model.as_str(), config.endpoint(), config.api_key.as_deref());
    let fingerprint = (state.first.hash_one(&identity), state.second.hash_one(&identity));
    let known = state.tickets.iter().position(|(key, _)| *key == fingerprint);
    let ticket = known.and_then(|index| state.tickets.remove(index)).map(|(_, ticket)| ticket).unwrap_or_else(|| {
        state.next = state.next.wrapping_add(1);
        state.next
    });
    if state.tickets.len() >= 32 { state.tickets.pop_front(); }
    state.tickets.push_back((fingerprint, ticket));
    format!("{:016x}{:016x}", state.instance, ticket)
}

pub(crate) fn status(config: &LiveConfig) -> Option<Json> {
    let origin = match (config.provider, config.endpoint().as_str(), config.source) {
        ("openai-compatible", "https://api.openai.com/v1/chat/completions", "env" | "session") => "https://api.openai.com",
        ("openui-gateway", "https://api.thesys.dev/v1/chat/completions", "env" | "session") => "https://api.thesys.dev",
        _ => "",
    };
    if origin.is_empty() || config.api_key.as_deref().is_none_or(|key| key.trim().is_empty()) ||
        config.default_model.is_empty() || config.default_model.len() > 128 { return None; }
    let token = revision(config);
    Some(Json::Obj(vec![
        ("origin".into(), Json::Str(origin.to_owned())),
        ("provider".into(), Json::Str(config.provider.to_owned())),
        ("model".into(), Json::Str(config.default_model.clone())),
        ("source".into(), Json::Str(config.source.to_owned())),
        ("revision".into(), Json::Str(token)),
    ]))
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

fn check_route(approved: &Json, config: &LiveConfig) -> Result<(), Rejection> {
    let selected = status(config);
    if selected.is_some_and(|selected| ROUTE_KEYS.iter().all(|key| selected.get(key) == approved.get(key))) {
        Ok(())
    } else {
        Err((409, "reviewed_route_changed", "The approved AI route changed. Review the new route before sending.".to_owned()))
    }
}

pub(super) fn request(body: &Json, config: &LiveConfig) -> Result<Option<String>, Rejection> {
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
    check_route(approved, config)?;
    Ok(Some(Json::Obj(vec![
        ("value".into(), Json::Str(value.to_owned())),
        ("instruction".into(), Json::Str(instruction.to_owned())),
    ]).to_json_string()))
}

fn variant_invalid() -> Rejection {
    (400, "approved_variant_invalid", "Only the approved text can be sent to create this variant.".to_owned())
}

pub(super) fn variant(body: &Json, config: &LiveConfig) -> Result<Option<String>, Rejection> {
    let Some(envelope) = body.get("approvedVariant") else { return Ok(None); };
    if !fields_match(body, &["approvedVariant"], &["currentCode", "model"]) ||
        !fields_match(envelope, &["route", "prompt"], &[]) ||
        !matches!(body.get("currentCode"), None | Some(Json::Null)) ||
        !matches!(body.get("model"), None | Some(Json::Null)) {
        return Err(variant_invalid());
    }
    let approved = envelope.get("route").filter(|route| route_shape(route)).ok_or_else(variant_invalid)?;
    let prompt = text(envelope.get("prompt"), 16000, true).ok_or_else(variant_invalid)?;
    check_route(approved, config)?;
    Ok(Some(prompt.to_owned()))
}

/// The approved reference and instruction are separate data, never ordinary patch input.
pub(super) struct Edit<'a> {
    pub(super) instruction: &'a str,
    pub(super) program: &'a str,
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
    check_route(approved, config)?;
    Ok(Some(Edit { instruction, program }))
}


pub(super) struct Creation<'a> {
    pub(super) prompt: &'a str,
    pub(super) revision: &'a str,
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
    check_route(approved, config)?;
    Ok(Some(Creation { prompt, revision }))
}


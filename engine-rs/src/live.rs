//! Live OpenUI Gateway bridge: relays upstream chat completions as SSE.
//!
//! `curl` gets the JSON payload on stdin and its bearer header from a private
//! `0600` config file, so the key never reaches argv.

use std::io::{self, BufReader, Read, Write};
#[cfg(test)]
use std::io::BufRead;
use std::net::TcpStream;

use crate::env_config::LiveConfig;
use crate::http;
use crate::json::{quote, Json};

pub(crate) mod config;
mod attachments;
mod curl;
pub(crate) mod patch;
mod provider_guard;
mod response;
pub(crate) mod reviewed;
pub(crate) mod runtime;
pub use config::{handle_clear_config, handle_set_config};
use curl::Curl;
#[cfg(test)]
use curl::{curl_config_header_line, CurlConfigFile};

pub const CLOUD_PROMPT: &str = include_str!("../prompts/cloud-prompt.txt");
pub const DIRECT_PROMPT: &str = include_str!("../prompts/direct-prompt.txt");
const MAX_HISTORY: usize = 6;
const MAX_TITLE_CHARS: usize = 160;
const MAX_SCENARIO_CHARS: usize = 64;
const MAX_PROMPT_CHARS: usize = 16_000;
const MAX_ADDENDUM_CHARS: usize = 24_000;
const MAX_CODE_CHARS: usize = 16_000;
const MAX_ERROR_CHARS: usize = 400;
const MAX_ERROR_BODY_BYTES: u64 = 64 * 1024;

#[cfg(test)] mod tests;
#[cfg(test)] mod reviewed_tests;
#[cfg(test)] mod approved_variant_tests;
#[cfg(test)] mod approved_edit_tests;
#[cfg(test)] mod creation_receipt_tests;
#[cfg(test)] mod byok_tests;
#[cfg(test)] mod lasso_tests;

pub fn handle_status(stream: &mut TcpStream, cors_origin: Option<&str>) -> io::Result<()> {
    http::write_json(stream, 200, &LiveConfig::resolve().status_json(), cors_origin)
}

pub fn handle_stream(stream: &mut TcpStream, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    stream_with_config(stream, body, &LiveConfig::resolve(), cors_origin)
}

type Rejection = (u16, &'static str, String);
/// Wire payload, display metadata, approved transport, and optional creation revision.
type Prepared = (String, String, String, String, Option<reviewed::Kind>, Option<String>);

enum UpstreamReply {
    Stream(Curl, BufReader<std::process::ChildStdout>, bool),
    HttpError(u16, String),
    Fatal(Rejection),
}

fn send_upstream(endpoint: &str, auth: &str, payload: &str, reviewed: bool) -> io::Result<UpstreamReply> {
    let mut curl = match Curl::spawn(endpoint, auth, reviewed) {
        Ok(curl) => curl,
        Err(_) => return Ok(UpstreamReply::Fatal((502, "upstream_error", "Cannot reach the upstream provider.".to_string()))),
    };
    let mut stdin = curl.take_stdin().expect("curl stdin is piped");
    let _ = stdin.write_all(payload.as_bytes());
    drop(stdin);
    let mut reader = BufReader::new(curl.take_stdout().expect("curl stdout is piped"));
    let (status, event_stream) = response::headers(&mut reader)?;
    if status == 200 { return Ok(UpstreamReply::Stream(curl, reader, event_stream)); }
    if status == 0 { let (code, stderr) = curl.finish(); return Ok(UpstreamReply::Fatal(curl::exit_diagnostic(code, &stderr))); }
    let mut rest = String::new();
    let _ = reader.take(MAX_ERROR_BODY_BYTES).read_to_string(&mut rest);
    drop(curl);
    Ok(UpstreamReply::HttpError(status, rest))
}

pub fn stream_with_config(stream: &mut TcpStream, body: &str, config: &LiveConfig, cors_origin: Option<&str>) -> io::Result<()> {
    let (endpoint, (auth, payload, title, scenario, approved, creation_revision), fallback) = match prepare_with_endpoint(body, config) {
        Ok(prepared) => prepared,
        Err((status, kind, message)) => return reject(stream, status, kind, &message, cors_origin),
    };
    let (mut curl, mut reader, event_stream) = match send_upstream(&endpoint, &auth, &payload, approved.is_some())? {
        UpstreamReply::Stream(c, r, es) => (c, r, es),
        UpstreamReply::Fatal((s, k, m)) => return reject(stream, s, k, &m, cors_origin),
        UpstreamReply::HttpError(status, rest) => match fallback {
            Some(attachments::VisionFallback::UnsupportedNoText) if attachments::is_vision_unsupported_error(status, &rest) => {
                return reject(stream, status, "vision_unsupported", "The active model does not support vision images and no extracted text is available.", cors_origin);
            }
            Some(attachments::VisionFallback::RetryPayload(text_payload)) if attachments::is_vision_unsupported_error(status, &rest) => {
                match send_upstream(&endpoint, &auth, &text_payload, approved.is_some())? {
                    UpstreamReply::Stream(c, r, es) => (c, r, es),
                    UpstreamReply::Fatal((s, k, m)) => return reject(stream, s, k, &m, cors_origin),
                    UpstreamReply::HttpError(s2, rest2) => return reject_upstream(stream, s2, &rest2, cors_origin, true),
                }
            }
            _ => return reject_upstream(stream, status, &rest, cors_origin, false),
        },
    };
    if !event_stream {
        return reject(stream, 502, "upstream_format", "The configured provider did not send an event stream.", cors_origin);
    }
    http::begin_sse_with_receipt(stream, cors_origin, creation_revision.as_deref())?;
    let meta = format!(
        "event: meta\ndata: {{\"scenarioId\":{},\"title\":{},\"engine\":\"live-gateway\",\"totalLines\":0}}\n\n",
        quote(&scenario), quote(&title)
    );
    stream.write_all(meta.as_bytes())?;
    stream.flush()?;
    let stop = curl.stop_handle();
    let (is_reviewed, strict_field, max_bytes) = match approved {
        Some(reviewed::Kind::Field) => (true, true, Some(192 * 1024)),
        Some(reviewed::Kind::Variant | reviewed::Kind::Edit | reviewed::Kind::Creation) => (true, false, Some(1024 * 1024)),
        None => (false, false, None),
    };
    let mut check_eof = || -> Option<(&'static str, String)> {
        let (code, stderr) = curl.finish();
        if code == Some(0) { None } else { let (_, kind, message) = curl::exit_diagnostic(code, &stderr); Some((kind, message)) }
    };
    response::relay_with_curl(&mut reader, stream, is_reviewed, strict_field, max_bytes, stop, &mut check_eof)
}

fn is_valid_byok_model(m: &str) -> bool { !m.is_empty() && m.chars().count() <= 128 && !m.bytes().any(|b| b < 0x20 || b == 0x7f) }

fn resolve_request_byok(payload: &Json) -> Result<Option<LiveConfig>, Rejection> {
    let Some(byok) = payload.get("byok") else { return Ok(None); };
    if matches!(byok, Json::Null) { return Ok(None); }
    if !matches!(byok, Json::Obj(_)) {
        return Err((400, "invalid_api_key", "byok must be a JSON object with an apiKey.".to_string()));
    }
    let api_key = byok.get("apiKey").and_then(Json::as_str).map(str::trim).unwrap_or("");
    if api_key.is_empty() || api_key.len() > 512 {
        return Err((400, "invalid_api_key", "apiKey must be a non-empty string under 512 characters.".to_string()));
    }
    let provider = match byok.get("provider") {
        None | Some(Json::Null) => "openui-gateway",
        Some(value) => match value.as_str().map(str::trim) {
            Some("") | Some("openui-gateway") => "openui-gateway",
            Some("openai-compatible") => "openai-compatible",
            _ => return Err((400, "invalid_provider", "provider must be openui-gateway or openai-compatible.".to_string())),
        },
    };
    let base_url = match byok.get("baseUrl") {
        None | Some(Json::Null) => None,
        Some(value) => match value.as_str().map(str::trim) {
            Some("") => None,
            Some(url) if config::is_allowed_base_url(url) => Some(url),
            _ => return Err((400, "invalid_base_url", "baseUrl must start with https://, http://127.0.0.1 or http://localhost.".to_string())),
        },
    };
    let model = byok.get("model").and_then(Json::as_str).map(str::trim).filter(|name| !name.is_empty());
    if model.is_some_and(|m| !is_valid_byok_model(m)) { return Err((400, "invalid_model", "Requested model is invalid.".to_string())); }
    Ok(Some(LiveConfig::from_runtime(&runtime::RuntimeLiveKey {
        api_key: api_key.to_string(),
        provider: provider.to_string(),
        base_url: base_url.map(str::to_string),
        model: model.map(str::to_string),
    })))
}

#[cfg(test)]
fn prepare(body: &str, config: &LiveConfig) -> Result<Prepared, Rejection> {
    prepare_with_endpoint(body, config).map(|(_, prepared, _)| prepared)
}

fn prepare_with_endpoint(body: &str, config: &LiveConfig) -> Result<(String, Prepared, Option<attachments::VisionFallback>), Rejection> {
    let payload = Json::parse(body).map_err(|_| (400, "invalid_json", "Request body must be valid JSON.".to_string()))?;
    let creation = reviewed::creation(&payload, config)?;
    let edit = if creation.is_some() { None } else { reviewed::edit(&payload, config)? };
    let approved = if creation.is_some() || edit.is_some() { None } else { match reviewed::variant(&payload, config)? {
        Some((prompt, model)) => Some((reviewed::Kind::Variant, prompt, model)),
        None => reviewed::request(&payload, config)?.map(|(prompt, model)| (reviewed::Kind::Field, prompt, model)),
    }};
    let kind = creation.as_ref().map(|_| reviewed::Kind::Creation)
        .or_else(|| edit.as_ref().map(|_| reviewed::Kind::Edit)).or_else(|| approved.as_ref().map(|(kind, _, _)| *kind));
    let reviewed = kind.is_some();
    let raw_prompt = payload.get("prompt").and_then(Json::as_str).unwrap_or("").trim();
    let patch_mode = !reviewed && patch::is_patch(&payload);
    let prompt = creation.as_ref().map(|request| request.prompt).or_else(|| edit.as_ref().map(|edit| edit.instruction)).or_else(|| approved.as_ref().map(|(_, text, _)| text.as_str())).unwrap_or_else(|| {
        if raw_prompt.is_empty() && patch_mode { patch::instruction_of(&payload, raw_prompt) } else { raw_prompt }
    });
    if prompt.is_empty() {
        return Err((400, "invalid_request", "Prompt cannot be empty.".to_string()));
    }
    if !reviewed && prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err((400, "invalid_request", format!("Prompt exceeds {MAX_PROMPT_CHARS} characters. Narrow the linked window or files and retry.")));
    }
    let custom_addendum = payload.get("systemAddendum").and_then(Json::as_str).map(str::trim).unwrap_or("");
    let attached = if reviewed { Vec::new() } else { attachments::read_attachments(&payload)? };
    let byok_config = if reviewed { None } else { resolve_request_byok(&payload)? };
    let effective = byok_config.as_ref().unwrap_or(config);
    let Some(api_key) = effective.api_key.clone() else {
        return Err((503, "missing_api_key", "Add THESYS_API_KEY in .env (or run npx @openuidev/cli@latest generate-api-key) to stream live models.".to_string()));
    };
    let approved_model = creation.as_ref().map(|r| r.model.as_str()).or_else(|| edit.as_ref().map(|e| e.model.as_str())).or_else(|| approved.as_ref().map(|(_, _, m)| m.as_str()));
    let requested = payload.get("model").and_then(Json::as_str).map(str::trim).filter(|model| !model.is_empty());
    let model = match (approved_model, requested) {
        (Some(m), _) => m.to_string(),
        (None, Some(model)) if byok_config.is_some() && is_valid_byok_model(model) => model.to_string(),
        (None, Some(_)) if byok_config.is_some() => return Err((400, "invalid_model", "Requested model is invalid.".to_string())),
        (None, Some(model)) if effective.models.iter().any(|allowed| allowed == model) => model.to_string(),
        (None, Some(_)) => return Err((400, "invalid_model", "Requested model is not in the server allowlist.".to_string())),
        (None, None) => effective.default_model.clone(),
    };
    let provider = provider_guard::locked_route(&payload, effective, &model, patch_mode || edit.is_some(), std::env::var("FORMA_LIVE_FIXED_PROVIDER").as_deref() == Ok("1"))?;
    let base_system = match kind {
        Some(reviewed::Kind::Field) => reviewed::SYSTEM,
        Some(_) | None if effective.provider == "openui-gateway" => CLOUD_PROMPT,
        Some(_) | None => DIRECT_PROMPT,
    };
    let edit_add = edit.is_some().then_some(include_str!("../prompts/approved-edit-prompt.txt"));
    let system = attachments::compose_system_prompt(base_system, edit_add, patch_mode, reviewed, custom_addendum, MAX_ADDENDUM_CHARS)?;
    let mut messages = vec![message("system", &system)];
    if let Some(edit) = edit {
        messages.push(message("assistant", edit.program));
    } else if !reviewed {
        if let Some(Json::Arr(history)) = payload.get("history") {
            for item in &history[history.len().saturating_sub(MAX_HISTORY)..] {
                let role = item.get("role").and_then(Json::as_str).unwrap_or("");
                let content = item.get("content").and_then(Json::as_str).unwrap_or("").trim();
                if matches!(role, "user" | "assistant") && !content.is_empty() {
                    messages.push(message(role, &clip_lines(content, MAX_CODE_CHARS)));
                }
            }
        }
        if let Some(code) = payload.get("currentCode").and_then(Json::as_str).map(str::trim).filter(|code| !code.is_empty()) {
            messages.push(message("assistant", &clip_lines(code, MAX_CODE_CHARS)));
        }
    }
    let user = if patch_mode { patch::patch_user_message(&payload, prompt) } else { prompt.to_string() };
    let mut upstream_fields = vec![
        ("model".to_string(), Json::Str(model.clone())),
        ("stream".to_string(), Json::Bool(true)),
    ];
    if let Some(effort) = crate::env_config::reasoning_effort_for(&model, &effective.base_url) {
        upstream_fields.push(("reasoning_effort".to_string(), Json::Str(effort.to_string())));
    }
    if let Some(route) = provider { upstream_fields.push(("provider".to_string(), route)); }
    let fallback = if reviewed { None } else { attachments::build_vision_fallback(&upstream_fields, &messages, &user, &attached) };
    messages.push(attachments::user_message(&user, &attached));
    upstream_fields.push(("messages".to_string(), Json::Arr(messages)));
    let upstream = Json::Obj(upstream_fields).to_json_string();
    let (title, scenario) = match kind {
        Some(reviewed::Kind::Field) => ("Text suggestion", "field-suggestion"),
        Some(reviewed::Kind::Variant) => ("Approved variant", "approved-variant"),
        Some(reviewed::Kind::Edit) => ("Approved edit", "approved-edit"),
        Some(reviewed::Kind::Creation) | None => (prompt.lines().next().unwrap_or("Live surface"), payload.get("scenarioId").and_then(Json::as_str).unwrap_or("live")),
    };
    Ok((
        effective.endpoint(),
        (format!("Authorization: Bearer {api_key}"), upstream, clip(title, MAX_TITLE_CHARS), clip(scenario, MAX_SCENARIO_CHARS), kind, creation.map(|request| request.revision.to_owned())),
        fallback,
    ))
}

pub(super) fn reject(stream: &mut TcpStream, status: u16, kind: &str, message: &str, cors_origin: Option<&str>) -> io::Result<()> {
    let body = format!(r#"{{"ok":false,"error":{{"type":{},"message":{}}}}}"#, quote(kind), quote(message));
    http::write_json(stream, status, &body, cors_origin)
}

fn reject_upstream(stream: &mut TcpStream, status: u16, raw: &str, cors_origin: Option<&str>, vision_retried: bool) -> io::Result<()> {
    let (code, body) = attachments::format_upstream_error(status, raw, MAX_ERROR_CHARS);
    if !vision_retried { return http::write_json(stream, code, &body, cors_origin); }
    let cors = cors_origin
        .filter(|origin| http::is_local_origin(origin))
        .map(|origin| format!("Access-Control-Allow-Origin: {origin}\r\nAccess-Control-Expose-Headers: X-Forma-Vision-Retried\r\n"))
        .unwrap_or_default();
    let head = format!(
        "HTTP/1.1 {code} Error\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Forma-Vision-Retried: 1\r\nVary: Origin\r\n{cors}Connection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}

fn message(role: &str, content: &str) -> Json {
    Json::Obj(vec![("role".to_string(), Json::Str(role.to_string())), ("content".to_string(), Json::Str(content.to_string()))])
}

fn clip(text: &str, limit: usize) -> String {
    if text.chars().count() <= limit { return text.to_string(); }
    let mut out: String = text.chars().take(limit).collect();
    out.push('…');
    out
}

fn clip_lines(text: &str, limit: usize) -> String {
    let Some((byte_idx, ch)) = text.char_indices().nth(limit) else { return text.to_string(); };
    let head = &text[..byte_idx];
    if ch == '\n' { return head.to_string(); }
    match head.rfind('\n') { Some(nl) if nl > 0 => head[..nl].to_string(), _ => head.to_string() }
}

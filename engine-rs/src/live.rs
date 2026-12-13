//! Live OpenUI Gateway bridge: relays upstream chat completions as SSE.
//!
//! `curl` gets the JSON payload on stdin and its bearer header from a private
//! `0600` config file, so the key never reaches argv.

use std::fs::OpenOptions;
use std::io::{self, BufReader, Read, Write};
#[cfg(test)]
use std::io::BufRead;
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::env_config::LiveConfig;
use crate::http;
use crate::json::{quote, Json};

pub(crate) mod config;
pub(crate) mod patch;
mod provider_guard;
mod response;
pub(crate) mod reviewed;
pub(crate) mod runtime;
pub use config::{handle_clear_config, handle_set_config};

pub const CLOUD_PROMPT: &str = include_str!("../prompts/cloud-prompt.txt");
pub const DIRECT_PROMPT: &str = include_str!("../prompts/direct-prompt.txt");
const MAX_HISTORY: usize = 6;
const MAX_TITLE_CHARS: usize = 160;
const MAX_SCENARIO_CHARS: usize = 64;
const MAX_CODE_CHARS: usize = 8_000;
const MAX_ERROR_CHARS: usize = 400;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod reviewed_tests;
#[cfg(test)]
mod approved_variant_tests;
#[cfg(test)]
mod approved_edit_tests;
#[cfg(test)]
mod creation_receipt_tests;

pub fn handle_status(stream: &mut TcpStream, cors_origin: Option<&str>) -> io::Result<()> {
    http::write_json(stream, 200, &LiveConfig::resolve().status_json(), cors_origin)
}

pub fn handle_stream(stream: &mut TcpStream, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    stream_with_config(stream, body, &LiveConfig::resolve(), cors_origin)
}

type Rejection = (u16, &'static str, String);
/// Wire payload, display metadata, approved transport, and optional creation revision.
type Prepared = (String, String, String, String, Option<reviewed::Kind>, Option<String>);

pub fn stream_with_config(stream: &mut TcpStream, body: &str, config: &LiveConfig, cors_origin: Option<&str>) -> io::Result<()> {
    let (auth, payload, title, scenario, approved, creation_revision) = match prepare(body, config) {
        Ok(prepared) => prepared,
        Err((status, kind, message)) => return reject(stream, status, kind, &message, cors_origin),
    };
    let mut curl = match Curl::spawn(&config.endpoint(), &auth, approved.is_some()) {
        Ok(curl) => curl,
        Err(_) => return reject(stream, 502, "upstream_error", "Cannot reach the upstream provider.", cors_origin),
    };
    let mut stdin = curl.child.stdin.take().expect("curl stdin is piped");
    let _ = stdin.write_all(payload.as_bytes());
    drop(stdin);
    let mut reader = BufReader::new(curl.child.stdout.take().expect("curl stdout is piped"));
    let (status, event_stream) = response::headers(&mut reader)?;
    if status != 200 {
        if approved.is_some() {
            let code = if (100..600).contains(&status) { status } else { 502 };
            return reject(stream, code, if code == 429 { "rate_limited" } else { "upstream_error" },
                "The approved AI service did not accept the request.", cors_origin);
        }
        let mut rest = String::new();
        let _ = reader.read_to_string(&mut rest);
        return reject_upstream(stream, status, &rest, cors_origin);
    }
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
    match approved {
        Some(reviewed::Kind::Field) => response::relay_reviewed(&mut reader, stream),
        Some(reviewed::Kind::Variant | reviewed::Kind::Edit | reviewed::Kind::Creation) => response::relay_approved_program(&mut reader, stream),
        None => response::relay(&mut reader, stream),
    }
}

fn prepare(body: &str, config: &LiveConfig) -> Result<Prepared, Rejection> {
    let payload = Json::parse(body).map_err(|_| (400, "invalid_json", "Request body must be valid JSON.".to_string()))?;
    let creation = reviewed::creation(&payload, config)?;
    let edit = if creation.is_some() { None } else { reviewed::edit(&payload, config)? };
    let approved = if creation.is_some() || edit.is_some() { None } else { match reviewed::variant(&payload, config)? {
        Some(prompt) => Some((reviewed::Kind::Variant, prompt)),
        None => reviewed::request(&payload, config)?.map(|prompt| (reviewed::Kind::Field, prompt)),
    }};
    let kind = creation.as_ref().map(|_| reviewed::Kind::Creation)
        .or_else(|| edit.as_ref().map(|_| reviewed::Kind::Edit)).or_else(|| approved.as_ref().map(|(kind, _)| *kind));
    let reviewed = kind.is_some();
    let raw_prompt = payload.get("prompt").and_then(Json::as_str).unwrap_or("").trim();
    let patch_mode = !reviewed && patch::is_patch(&payload);
    let prompt = creation.as_ref().map(|request| request.prompt).or_else(|| edit.as_ref().map(|edit| edit.instruction)).or_else(|| approved.as_ref().map(|(_, text)| text.as_str())).unwrap_or_else(|| {
        if raw_prompt.is_empty() && patch_mode { patch::instruction_of(&payload, raw_prompt) } else { raw_prompt }
    });
    if prompt.is_empty() {
        return Err((400, "invalid_request", "Prompt cannot be empty.".to_string()));
    }
    let Some(api_key) = config.api_key.clone() else {
        return Err((503, "missing_api_key", "Add THESYS_API_KEY in .env (or run npx @openuidev/cli@latest generate-api-key) to stream live models.".to_string()));
    };
    let requested = payload.get("model").and_then(Json::as_str).map(str::trim).filter(|model| !model.is_empty());
    let model = match requested {
        Some(model) if config.models.iter().any(|allowed| allowed == model) => model.to_string(),
        Some(_) => return Err((400, "invalid_model", "Requested model is not in the server allowlist.".to_string())),
        None => config.default_model.clone(),
    };
    let provider = provider_guard::locked_route(&payload, config, &model, patch_mode || edit.is_some(), std::env::var("FORMA_LIVE_FIXED_PROVIDER").as_deref() == Ok("1"))?;
    let provider = provider.or_else(|| {
        (reviewed && config.provider == "openui-gateway").then(|| Json::Obj(vec![("allow_fallbacks".into(), Json::Bool(false))]))
    });
    let base_system = match kind {
        Some(reviewed::Kind::Field) => reviewed::SYSTEM,
        Some(reviewed::Kind::Variant | reviewed::Kind::Edit) => DIRECT_PROMPT,
        Some(reviewed::Kind::Creation) | None if config.provider == "openui-gateway" => CLOUD_PROMPT,
        Some(reviewed::Kind::Creation) | None => DIRECT_PROMPT,
    };
    let patched_system: String;
    let addendum = if edit.is_some() { include_str!("../prompts/approved-edit-prompt.txt") }
        else if patch_mode { patch::PATCH_ADDENDUM } else { "" };
    let system = if addendum.is_empty() { base_system }
        else { patched_system = format!("{base_system}\n\n{addendum}"); &patched_system };
    let mut messages = vec![message("system", system)];
    if let Some(edit) = edit {
        messages.push(message("assistant", edit.program));
    } else if !reviewed {
        if let Some(Json::Arr(history)) = payload.get("history") {
            for item in &history[history.len().saturating_sub(MAX_HISTORY)..] {
                let role = item.get("role").and_then(Json::as_str).unwrap_or("");
                let content = item.get("content").and_then(Json::as_str).unwrap_or("").trim();
                if matches!(role, "user" | "assistant") && !content.is_empty() {
                    messages.push(message(role, content));
                }
            }
        }
        if let Some(code) = payload.get("currentCode").and_then(Json::as_str).map(str::trim).filter(|code| !code.is_empty()) {
            messages.push(message("assistant", &clip(code, MAX_CODE_CHARS)));
        }
    }
    let user = if patch_mode { patch::patch_user_message(&payload, prompt) } else { prompt.to_string() };
    messages.push(message("user", &user));
    let mut upstream_fields = vec![
        ("model".to_string(), Json::Str(model.clone())),
        ("stream".to_string(), Json::Bool(true)),
    ];
    if crate::env_config::wants_low_reasoning(&model) {
        upstream_fields.push(("reasoning_effort".to_string(), Json::Str("low".to_string())));
    }
    if let Some(route) = provider { upstream_fields.push(("provider".to_string(), route)); }
    upstream_fields.push(("messages".to_string(), Json::Arr(messages)));
    let upstream = Json::Obj(upstream_fields).to_json_string();
    let (title, scenario) = match kind {
        Some(reviewed::Kind::Field) => ("Text suggestion", "field-suggestion"),
        Some(reviewed::Kind::Variant) => ("Approved variant", "approved-variant"),
        Some(reviewed::Kind::Edit) => ("Approved edit", "approved-edit"),
        Some(reviewed::Kind::Creation) | None => (prompt.lines().next().unwrap_or("Live surface"), payload.get("scenarioId").and_then(Json::as_str).unwrap_or("live")),
    };
    Ok((format!("Authorization: Bearer {api_key}"), upstream, clip(title, MAX_TITLE_CHARS), clip(scenario, MAX_SCENARIO_CHARS), kind, creation.map(|request| request.revision.to_owned())))
}

pub(super) fn reject(stream: &mut TcpStream, status: u16, kind: &str, message: &str, cors_origin: Option<&str>) -> io::Result<()> {
    let body = format!(r#"{{"ok":false,"error":{{"type":{},"message":{}}}}}"#, quote(kind), quote(message));
    http::write_json(stream, status, &body, cors_origin)
}

fn reject_upstream(stream: &mut TcpStream, status: u16, raw: &str, cors_origin: Option<&str>) -> io::Result<()> {
    let code = if (100..600).contains(&status) { status } else { 502 };
    let body = raw.trim();
    if let Ok(parsed) = Json::parse(body) {
        if let Some(error) = parsed.get("error") {
            let wrapped = Json::Obj(vec![("ok".into(), Json::Bool(false)), ("error".into(), error.clone())]);
            return http::write_json(stream, code, &wrapped.to_json_string(), cors_origin);
        }
    }
    let message = if body.is_empty() {
        format!("Upstream provider returned HTTP {code} without a body.")
    } else {
        clip(&format!("Upstream provider returned HTTP {code}: {body}"), MAX_ERROR_CHARS)
    };
    reject(stream, code, "upstream_error", &message, cors_origin)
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

/// One `header = "..."` curl config line: CR/LF stripped, `\` and `"` escaped.
fn curl_config_header_line(auth: &str) -> String {
    let mut escaped = String::with_capacity(auth.len() + 2);
    for ch in auth.chars() {
        match ch {
            '\r' | '\n' => {}
            '\\' => escaped.push_str("\\\\"),
            '"' => escaped.push_str("\\\""),
            other => escaped.push(other),
        }
    }
    format!("header = \"{escaped}\"\n")
}

/// Owner-only (`0600`) curl config file, deleted when it falls out of scope.
struct CurlConfigFile {
    path: PathBuf,
}

impl CurlConfigFile {
    fn create(auth: &str) -> io::Result<CurlConfigFile> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!("forma-curl-{}-{}.conf", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&path)?;
        let config = CurlConfigFile { path };
        file.write_all(curl_config_header_line(auth).as_bytes())?;
        file.flush()?;
        Ok(config)
    }
}

impl Drop for CurlConfigFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

struct Curl {
    child: Child,
    config: CurlConfigFile,
}

impl Curl {
    fn spawn(endpoint: &str, auth: &str, reviewed: bool) -> io::Result<Curl> {
        let config = CurlConfigFile::create(auth)?;
        let mut command = Command::new("curl");
        // -q must be the first argument: a reviewed request must not inherit
        // user curlrc redirects, headers, or other destinations.
        if reviewed { command.args(["-q", "--proto", "=https", "--max-redirs", "0"]); }
        let child = command.args([
                "-sS", "-N", "--no-buffer", "-i", "--suppress-connect-headers", "--max-time", "90", "-X", "POST", endpoint, "-K",
            ])
            .arg(&config.path)
            .args(["-H", "Content-Type: application/json", "--data-binary", "@-"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        Ok(Curl { child, config })
    }
}

impl Drop for Curl {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_file(&self.config.path);
    }
}

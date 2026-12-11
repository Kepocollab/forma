//! Live OpenUI Gateway bridge: relays upstream chat completions as SSE.
//!
//! `curl` gets the JSON payload on stdin and its bearer header from a private
//! `0600` config file, so the key never reaches argv.

use std::fs::OpenOptions;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::env_config::LiveConfig;
use crate::http;
use crate::json::{quote, Json};

pub(crate) mod config;
pub(crate) mod patch;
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

pub fn handle_status(stream: &mut TcpStream, cors_origin: Option<&str>) -> io::Result<()> {
    http::write_json(stream, 200, &LiveConfig::resolve().status_json(), cors_origin)
}

pub fn handle_stream(stream: &mut TcpStream, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    stream_with_config(stream, body, &LiveConfig::resolve(), cors_origin)
}

type Rejection = (u16, &'static str, String);
/// `(authorization header, upstream payload, title, scenario id)`.
type Prepared = (String, String, String, String);

pub fn stream_with_config(stream: &mut TcpStream, body: &str, config: &LiveConfig, cors_origin: Option<&str>) -> io::Result<()> {
    let (auth, payload, title, scenario) = match prepare(body, config) {
        Ok(prepared) => prepared,
        Err((status, kind, message)) => return reject(stream, status, kind, &message, cors_origin),
    };
    let mut curl = match Curl::spawn(&config.endpoint(), &auth) {
        Ok(curl) => curl,
        Err(_) => return reject(stream, 502, "upstream_error", "Cannot reach the upstream provider.", cors_origin),
    };
    let mut stdin = curl.child.stdin.take().expect("curl stdin is piped");
    let _ = stdin.write_all(payload.as_bytes());
    drop(stdin);
    let mut reader = BufReader::new(curl.child.stdout.take().expect("curl stdout is piped"));
    let status = read_status(&mut reader)?.unwrap_or(0);
    skip_headers(&mut reader)?;
    if status != 200 {
        let mut rest = String::new();
        let _ = reader.read_to_string(&mut rest);
        return reject_upstream(stream, status, &rest, cors_origin);
    }
    http::begin_sse(stream, cors_origin)?;
    let meta = format!(
        "event: meta\ndata: {{\"scenarioId\":{},\"title\":{},\"engine\":\"live-gateway\",\"totalLines\":0}}\n\n",
        quote(&scenario), quote(&title)
    );
    stream.write_all(meta.as_bytes())?;
    stream.flush()?;
    let (mut data, mut line) = (String::new(), String::new());
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 { break; }
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            if data.is_empty() { continue; }
            let stop = emit(stream, &data)?;
            data.clear();
            if stop { return Ok(()); }
        } else if let Some(rest) = trimmed.strip_prefix("data:") {
            if !data.is_empty() { data.push('\n'); }
            data.push_str(rest.strip_prefix(' ').unwrap_or(rest));
        }
    }
    if !data.is_empty() { let _ = emit(stream, &data)?; }
    Ok(())
}

fn prepare(body: &str, config: &LiveConfig) -> Result<Prepared, Rejection> {
    let payload = Json::parse(body).map_err(|_| (400, "invalid_json", "Request body must be valid JSON.".to_string()))?;
    let raw_prompt = payload.get("prompt").and_then(Json::as_str).unwrap_or("").trim();
    let patch_mode = patch::is_patch(&payload);
    let prompt = if raw_prompt.is_empty() && patch_mode { patch::instruction_of(&payload, raw_prompt) } else { raw_prompt };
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
    let base_system = if config.provider == "openui-gateway" { CLOUD_PROMPT } else { DIRECT_PROMPT };
    let patched_system: String;
    let system: &str = if patch_mode { patched_system = format!("{base_system}\n\n{}", patch::PATCH_ADDENDUM); &patched_system } else { base_system };
    let mut messages = vec![message("system", system)];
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
    let user = if patch_mode { patch::patch_user_message(&payload, prompt) } else { prompt.to_string() };
    messages.push(message("user", &user));
    let mut upstream_fields = vec![
        ("model".to_string(), Json::Str(model.clone())),
        ("stream".to_string(), Json::Bool(true)),
    ];
    if crate::env_config::wants_low_reasoning(&model) {
        upstream_fields.push(("reasoning_effort".to_string(), Json::Str("low".to_string())));
    }
    upstream_fields.push(("messages".to_string(), Json::Arr(messages)));
    let upstream = Json::Obj(upstream_fields).to_json_string();
    let title = clip(prompt.lines().next().unwrap_or("Live surface"), MAX_TITLE_CHARS);
    let scenario = clip(payload.get("scenarioId").and_then(Json::as_str).unwrap_or("live"), MAX_SCENARIO_CHARS);
    Ok((format!("Authorization: Bearer {api_key}"), upstream, title, scenario))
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

fn emit(stream: &mut TcpStream, data: &str) -> io::Result<bool> {
    if data == "[DONE]" {
        stream.write_all(b"event: done\ndata: {\"ok\":true}\n\n")?;
        stream.flush()?;
        return Ok(true);
    }
    let Ok(parsed) = Json::parse(data) else { return Ok(false) };
    if let Some(error) = parsed.get("error") {
        let frame = format!("event: error\ndata: {{\"error\":{}}}\n\n", error.to_json_string());
        stream.write_all(frame.as_bytes())?;
        stream.flush()?;
        return Ok(true);
    }
    if let Some(content) = chunk_content(&parsed) {
        let frame = format!("event: delta\ndata: {{\"delta\":{}}}\n\n", quote(content));
        stream.write_all(frame.as_bytes())?;
        stream.flush()?;
    }
    Ok(false)
}

fn chunk_content(parsed: &Json) -> Option<&str> {
    let Some(Json::Arr(choices)) = parsed.get("choices") else { return None };
    let choice = choices.first()?;
    choice
        .get("delta").and_then(|delta| delta.get("content"))
        .or_else(|| choice.get("message").and_then(|message| message.get("content")))
        .and_then(Json::as_str)
        .filter(|content| !content.is_empty())
}

/// Reads the final status line, skipping `100 Continue` intermediates.
fn read_status(reader: &mut BufReader<ChildStdout>) -> io::Result<Option<u16>> {
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 { return Ok(None); }
        let Some(rest) = line.trim_end_matches(['\r', '\n']).strip_prefix("HTTP/") else { continue };
        let code = rest.split_whitespace().nth(1).and_then(|code| code.parse::<u16>().ok());
        if code != Some(100) { return Ok(code); }
    }
}

fn skip_headers(reader: &mut BufReader<ChildStdout>) -> io::Result<()> {
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 { return Ok(()); }
        if line == "\r\n" || line == "\n" { return Ok(()); }
    }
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
    fn spawn(endpoint: &str, auth: &str) -> io::Result<Curl> {
        let config = CurlConfigFile::create(auth)?;
        let child = Command::new("curl")
            .args([
                "-sS", "-N", "--no-buffer", "-i", "--max-time", "90", "-X", "POST", endpoint, "-K",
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

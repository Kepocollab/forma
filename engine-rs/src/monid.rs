//! Monid proxy: cached, quota-aware bridge to Monid search and run APIs.
//!
//! The bearer header lives in a private `0600` curl config file removed on
//! drop, so the key never reaches curl argv or any JSON response. Runtime
//! overrides from `/api/monid/config` stay in RAM and are never echoed.

use std::collections::HashMap;
use std::fs::OpenOptions;
use std::io::{self, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use crate::env_config::parse_dotenv;
use crate::http;
use crate::json::{quote, Json};

const MONID_BASE: &str = "https://api.monid.ai/v1";
const CACHE_TTL_SECS: u64 = 1800;
const MAX_CACHE: usize = 64;
const DEFAULT_LIMIT: u32 = 150;
const MAX_LIMIT: u32 = 200;
const POLL_ATTEMPTS: usize = 10;
const POLL_SLEEP_MS: u64 = 2200;
const TERMINAL: [&str; 5] = ["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"];
const DAILY_LIMIT_BODY: &str = r#"{"ok":false,"error":"monid_daily_limit","remaining":0}"#;

/// `key_override`: `None` = `.env`, `Some(None)` = disabled, `Some(Some(k))` = RAM key.
struct MonidState { day_key: u64, used_today: u32, cache: HashMap<String, (Instant, String)>, key_override: Option<Option<String>> }

fn today_key() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|e| e.as_secs() / 86_400).unwrap_or(0) }

fn state() -> &'static Mutex<MonidState> {
    static STATE: OnceLock<Mutex<MonidState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(MonidState { day_key: today_key(), used_today: 0, cache: HashMap::new(), key_override: None }))
}

fn with_state<T>(f: impl FnOnce(&mut MonidState) -> T) -> T {
    let mut guard = state().lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let today = today_key();
    if guard.day_key != today { guard.day_key = today; guard.used_today = 0; }
    f(&mut guard)
}

fn cache_get(key: &str) -> Option<String> {
    with_state(|s| {
        if let Some((at, body)) = s.cache.get(key) { if at.elapsed() < Duration::from_secs(CACHE_TTL_SECS) { return Some(body.clone()); } }
        s.cache.remove(key); None
    })
}

fn cache_put(key: &str, body: &str) {
    with_state(|s| {
        s.cache.retain(|_, (at, _)| at.elapsed() < Duration::from_secs(CACHE_TTL_SECS));
        if !s.cache.contains_key(key) && s.cache.len() >= MAX_CACHE {
            if let Some(oldest) = s.cache.iter().min_by_key(|(_, (at, _))| *at).map(|(name, _)| name.clone()) {
                s.cache.remove(&oldest);
            }
        }
        s.cache.insert(key.to_string(), (Instant::now(), body.to_string()));
    });
}

fn env_value(key: &str) -> Option<String> {
    if let Ok(raw) = std::env::var(key) { let trimmed = raw.trim(); if !trimmed.is_empty() { return Some(trimmed.to_string()); } }
    let contents = std::fs::read_to_string(".env").ok()?;
    parse_dotenv(&contents).into_iter().rev().find(|(name, _)| name == key)
        .map(|(_, value)| value.trim().to_string()).filter(|value| !value.is_empty())
}

fn api_key() -> Option<String> {
    match with_state(|s| s.key_override.clone()) {
        Some(override_key) => override_key,
        None => env_value("MONID_API_KEY"),
    }
}

fn daily_limit() -> u32 { env_value("MONID_DAILY_LIMIT").and_then(|raw| raw.parse::<u32>().ok()).unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT) }

fn error_json(code: &str) -> String { format!(r#"{{"ok":false,"error":{}}}"#, quote(code)) }

fn with_flag(body: &str, cached: bool) -> String {
    match Json::parse(body) {
        Ok(Json::Obj(mut entries)) => {
            entries.retain(|(name, _)| name != "cached");
            entries.push(("cached".to_string(), Json::Bool(cached)));
            Json::Obj(entries).to_json_string()
        }
        Ok(other) => Json::Obj(vec![("ok".into(), Json::Bool(true)), ("data".into(), other), ("cached".into(), Json::Bool(cached))]).to_json_string(),
        Err(_) => Json::Obj(vec![("ok".into(), Json::Bool(false)), ("error".into(), Json::Str("monid_upstream_format".into())), ("cached".into(), Json::Bool(cached))]).to_json_string(),
    }
}

fn json_str(body: &str, key: &str) -> Option<String> { Json::parse(body).ok().and_then(|value| value.get(key).and_then(Json::as_str).map(str::to_string)) }

fn valid_run_id(id: &str) -> bool { !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') }

/// One `header = "..."` curl config line: CR/LF stripped, `\` and `"` escaped.
fn curl_config_header_line(auth: &str) -> String {
    let mut escaped = String::with_capacity(auth.len() + 2);
    for ch in auth.chars() {
        match ch { '\r' | '\n' => {} '\\' => escaped.push_str("\\\\"), '"' => escaped.push_str("\\\""), other => escaped.push(other) }
    }
    format!("header = \"{escaped}\"\n")
}

/// Owner-only (`0600`) curl config file, deleted when it falls out of scope.
struct CurlConfigFile { path: PathBuf }

impl CurlConfigFile {
    fn create(auth: &str) -> io::Result<CurlConfigFile> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!("forma-monid-{}-{}.conf", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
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
    fn drop(&mut self) { let _ = std::fs::remove_file(&self.path); }
}

fn upstream(method: &str, url: &str, auth: &str, body: Option<&str>, max_time: u32) -> io::Result<(u16, String)> {
    let config = CurlConfigFile::create(auth)?;
    let timeout = max_time.to_string();
    let mut command = Command::new("curl");
    command.args(["-q", "--proto", "=https", "--max-redirs", "0", "-sS", "-w", "\n%{http_code}", "--max-time", timeout.as_str(), "-X", method, url, "-K"]).arg(&config.path);
    if body.is_some() { command.args(["-H", "Content-Type: application/json", "--data-binary", "@-"]); }
    let mut child = command.stdin(if body.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
    if let Some(payload) = body {
        if let Some(mut stdin) = child.stdin.take() { stdin.write_all(payload.as_bytes())?; }
    }
    let output = child.wait_with_output()?;
    drop(config);
    if !output.status.success() { return Err(io::Error::new(io::ErrorKind::Other, "curl_failed")); }
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    let split = text.rfind('\n').ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "curl_status_missing"))?;
    let status = text[split + 1..].trim().parse::<u16>().unwrap_or(0);
    if status < 100 { return Err(io::Error::new(io::ErrorKind::InvalidData, "curl_status_invalid")); }
    Ok((status, text[..split].to_string()))
}

fn call_upstream(method: &str, url: &str, key: &str, body: Option<&str>, max_time: u32) -> Result<(u16, String), ()> {
    upstream(method, url, &format!("Authorization: Bearer {key}"), body, max_time)
        .map(|(status, text)| (status, text.replace(key, "[redacted]"))).map_err(|_| ())
}

fn write_upstream_error(stream: &mut TcpStream, status: u16, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    let code = if (100..600).contains(&status) { status } else { 502 };
    let trimmed = body.trim();
    let mut fields = vec![("ok".to_string(), Json::Bool(false)), ("error".to_string(), Json::Str("monid_upstream_error".to_string())), ("upstreamStatus".to_string(), Json::Num(code as f64))];
    if !trimmed.is_empty() {
        let field = match Json::parse(trimmed) { Ok(parsed) => ("upstream", parsed), Err(_) => ("detail", Json::Str(trimmed.chars().take(400).collect())) };
        fields.push((field.0.to_string(), field.1));
    }
    http::write_json(stream, code, &Json::Obj(fields).to_json_string(), cors_origin)
}

pub fn handle_status(stream: &mut TcpStream, cors_origin: Option<&str>) -> io::Result<()> {
    let configured = api_key().is_some();
    let has_env_key = env_value("MONID_API_KEY").is_some();
    let limit = daily_limit();
    let (used, entries) = with_state(|s| { s.cache.retain(|_, (at, _)| at.elapsed() < Duration::from_secs(CACHE_TTL_SECS)); (s.used_today, s.cache.len()) });
    let remaining = limit.saturating_sub(used);
    let body = format!(r#"{{"ok":true,"configured":{configured},"hasEnvKey":{has_env_key},"usedToday":{used},"dailyLimit":{limit},"remaining":{remaining},"cacheEntries":{entries}}}"#);
    http::write_json(stream, 200, &body, cors_origin)
}

/// `POST /api/monid/config`: RAM-only key/toggle; the key is never echoed or persisted.
pub fn handle_config(stream: &mut TcpStream, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    let Some(payload) = Json::parse(body).ok().filter(|v| matches!(v, Json::Obj(_))) else { return http::write_json(stream, 400, &error_json("invalid_json"), cors_origin); };
    let flag = |name: &str| matches!(payload.get(name), Some(Json::Bool(true)));
    if let Some(raw_key) = payload.get("apiKey") {
        let Some(key_str) = raw_key.as_str() else { return http::write_json(stream, 400, &error_json("invalid_api_key"), cors_origin); };
        let key = key_str.trim();
        if !(8..=256).contains(&key.len()) || !key.bytes().all(|b| b.is_ascii_graphic()) { return http::write_json(stream, 400, &error_json("invalid_api_key"), cors_origin); }
        let key = key.to_string(); with_state(|s| s.key_override = Some(Some(key)));
    } else if matches!(payload.get("enabled"), Some(Json::Bool(false))) { with_state(|s| s.key_override = Some(None)); }
    else if flag("enabled") || flag("useEnv") { with_state(|s| s.key_override = None); }
    handle_status(stream, cors_origin)
}

/// `DELETE /api/monid/config`: disable Monid even when `.env` carries a key.
pub fn handle_clear_config(stream: &mut TcpStream, cors_origin: Option<&str>) -> io::Result<()> {
    with_state(|s| s.key_override = Some(None));
    handle_status(stream, cors_origin)
}

pub fn handle_discover(stream: &mut TcpStream, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    handle_search_proxy(stream, "discover", "/discover", body, cors_origin)
}

pub fn handle_inspect(stream: &mut TcpStream, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    handle_search_proxy(stream, "inspect", "/inspect", body, cors_origin)
}

fn handle_search_proxy(stream: &mut TcpStream, kind: &str, path: &str, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    let Some(key) = api_key() else {
        return http::write_json(stream, 503, &error_json("monid_unconfigured"), cors_origin);
    };
    let cache_key = format!("{kind}:{body}");
    if let Some(hit) = cache_get(&cache_key) {
        return http::write_json(stream, 200, &with_flag(&hit, true), cors_origin);
    }
    match call_upstream("POST", &format!("{MONID_BASE}{path}"), &key, Some(body), 20) {
        Ok((200, text)) => {
            cache_put(&cache_key, &text);
            http::write_json(stream, 200, &with_flag(&text, false), cors_origin)
        }
        Ok((status, text)) => write_upstream_error(stream, status, &text, cors_origin),
        Err(()) => http::write_json(stream, 502, &error_json("monid_upstream_error"), cors_origin),
    }
}

pub fn handle_run(stream: &mut TcpStream, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    let Some(key) = api_key() else {
        return http::write_json(stream, 503, &error_json("monid_unconfigured"), cors_origin);
    };
    let cache_key = format!("run:{body}");
    if let Some(hit) = cache_get(&cache_key) {
        return http::write_json(stream, 200, &with_flag(&hit, true), cors_origin);
    }
    let limit = daily_limit();
    let allowed = with_state(|s| if s.used_today >= limit { false } else { s.used_today += 1; true });
    if !allowed {
        return http::write_json(stream, 429, DAILY_LIMIT_BODY, cors_origin);
    }
    let refund_quota = || with_state(|s| s.used_today = s.used_today.saturating_sub(1));
    let (status, mut text) = match call_upstream("POST", &format!("{MONID_BASE}/run"), &key, Some(body), 30) {
        Ok((code, text)) if (200..300).contains(&code) => (code, text),
        Ok((code, text)) => { if code == 401 || code == 403 { refund_quota(); } return write_upstream_error(stream, code, &text, cors_origin); }
        Err(()) => { refund_quota(); return http::write_json(stream, 502, &error_json("monid_upstream_error"), cors_origin); }
    };
    if status == 202 {
        if let Some(run_id) = json_str(&text, "runId").filter(|id| valid_run_id(id)) {
            for _ in 0..POLL_ATTEMPTS {
                std::thread::sleep(Duration::from_millis(POLL_SLEEP_MS));
                match call_upstream("GET", &format!("{MONID_BASE}/runs/{run_id}"), &key, None, 20) {
                    Ok((200, next)) => {
                        text = next;
                        if let Some(step) = json_str(&text, "status") {
                            if TERMINAL.contains(&step.as_str()) { break; }
                        }
                    }
                    Ok((code, next)) if (400..500).contains(&code) => { if code == 401 || code == 403 { refund_quota(); } return write_upstream_error(stream, code, &next, cors_origin); }
                    _ => {}
                }
            }
        }
    }
    let final_status = json_str(&text, "status");
    if final_status.as_deref() == Some("COMPLETED") || (status != 202 && final_status.is_none()) {
        cache_put(&cache_key, &text);
        return http::write_json(stream, 200, &with_flag(&text, false), cors_origin);
    }
    if let Some(step) = final_status.as_deref() {
        if TERMINAL.contains(&step) {
            return http::write_json(stream, 502, &format!(r#"{{"ok":false,"error":"monid_run_failed","status":{}}}"#, quote(step)), cors_origin);
        }
    }
    let out_status = if status == 202 || matches!(final_status.as_deref(), Some("RUNNING") | Some("QUEUED")) { 202 } else { 200 };
    http::write_json(stream, out_status, &with_flag(&text, false), cors_origin)
}

pub fn handle_run_get(stream: &mut TcpStream, run_id: &str, cors_origin: Option<&str>) -> io::Result<()> {
    run_route(stream, run_id, "GET", "", cors_origin)
}

pub fn handle_run_stop(stream: &mut TcpStream, run_id: &str, cors_origin: Option<&str>) -> io::Result<()> {
    run_route(stream, run_id, "POST", "/stop", cors_origin)
}

fn run_route(stream: &mut TcpStream, run_id: &str, method: &str, suffix: &str, cors_origin: Option<&str>) -> io::Result<()> {
    if !valid_run_id(run_id) { return http::write_json(stream, 400, &error_json("invalid_run_id"), cors_origin); }
    let Some(key) = api_key() else {
        return http::write_json(stream, 503, &error_json("monid_unconfigured"), cors_origin);
    };
    proxy_passthrough(stream, method, &format!("{MONID_BASE}/runs/{run_id}{suffix}"), &key, cors_origin)
}

fn proxy_passthrough(stream: &mut TcpStream, method: &str, url: &str, key: &str, cors_origin: Option<&str>) -> io::Result<()> {
    match call_upstream(method, url, key, None, 20) {
        Ok((status, text)) if (200..300).contains(&status) => match Json::parse(&text) {
            Ok(parsed) => http::write_json(stream, status, &parsed.to_json_string(), cors_origin),
            Err(_) => http::write_json(stream, 502, &error_json("monid_upstream_format"), cors_origin),
        },
        Ok((status, text)) => write_upstream_error(stream, status, &text, cors_origin),
        Err(()) => http::write_json(stream, 502, &error_json("monid_upstream_error"), cors_origin),
    }
}

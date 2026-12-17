//! RAM-only GitHub connection state plus the read-only curl transport.
//! The token lives in memory and, for one request, in a private `0600` curl
//! config file deleted on drop: never written to the workspace, never echoed.

use std::fs::OpenOptions;
use std::io::{self, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use crate::env_config::parse_dotenv;
use crate::json::Json;

const GH_BASE: &str = "https://api.github.com";

#[derive(Default)]
struct GitHubConfig { username: Option<String>, default_repo: Option<String>, token: Option<String> }

fn config() -> &'static Mutex<GitHubConfig> {
    static CONFIG: OnceLock<Mutex<GitHubConfig>> = OnceLock::new();
    CONFIG.get_or_init(|| Mutex::new(GitHubConfig::default()))
}

fn with_config<T>(f: impl FnOnce(&mut GitHubConfig) -> T) -> T {
    f(&mut config().lock().unwrap_or_else(|p| p.into_inner()))
}

pub fn valid_login(login: &str) -> bool {
    let b = login.as_bytes();
    !b.is_empty() && b.len() <= 39 && b.iter().all(|c| c.is_ascii_alphanumeric() || *c == b'-')
}

pub fn valid_token(token: &str) -> bool {
    (8..=256).contains(&token.len()) && token.bytes().all(|b| (0x20..=0x7e).contains(&b))
}

pub fn env_token() -> Option<String> {
    if let Ok(raw) = std::env::var("GITHUB_TOKEN") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() { return Some(trimmed.to_string()); }
    }
    let contents = std::fs::read_to_string(".env").ok()?;
    parse_dotenv(&contents).into_iter().rev().find(|(k, _)| k == "GITHUB_TOKEN")
        .map(|(_, v)| v.trim().to_string()).filter(|v| !v.is_empty())
}

pub fn effective_token() -> Option<String> { with_config(|c| c.token.clone()).or_else(env_token) }
pub fn configured_username() -> Option<String> { with_config(|c| c.username.clone()) }

pub fn status_json() -> String {
    let (connected, username, default_repo, has_token) = with_config(|c| (
        c.username.is_some() || c.default_repo.is_some() || c.token.is_some(),
        c.username.clone().unwrap_or_default(), c.default_repo.clone().unwrap_or_default(), c.token.is_some(),
    ));
    Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("connected".into(), Json::Bool(connected)),
        ("username".into(), Json::Str(username)), ("defaultRepo".into(), Json::Str(default_repo)),
        ("hasToken".into(), Json::Bool(has_token)), ("hasEnvToken".into(), Json::Bool(env_token().is_some())),
    ]).to_json_string()
}

pub fn handle_config(body: &str) -> Result<String, (u16, &'static str)> {
    let payload = Json::parse(body).ok().filter(|v| matches!(v, Json::Obj(_))).ok_or((400, "invalid_json"))?;
    let field = |name: &str| payload.get(name).and_then(Json::as_str).map(|s| s.trim().to_string());
    let mut username = field("username").map(|s| {
        s.trim_start_matches("https://github.com/").trim_start_matches("http://github.com/").trim_start_matches('@').trim_end_matches('/').to_string()
    });
    let mut default_repo = field("defaultRepo");
    let token = field("token");
    let explicit_repo = default_repo.is_some();
    if let Some(raw) = username.clone() {
        if let Some((owner, _)) = raw.split_once('/') { username = Some(owner.to_string()); default_repo = Some(raw); }
    }
    if let Some(u) = username.as_deref().filter(|u| !u.is_empty()) { if !valid_login(u) { return Err((400, "invalid_username")); } }
    if let Some(r) = default_repo.as_deref().filter(|r| !r.is_empty()) { if !crate::github::is_valid_repo(r) { return Err((400, "invalid_repo")); } }
    if let Some(t) = token.as_deref().filter(|t| !t.is_empty()) { if !valid_token(t) { return Err((400, "invalid_token")); } }
    with_config(|c| {
        if let Some(u) = username {
            c.username = (!u.is_empty()).then_some(u);
            if !explicit_repo && default_repo.is_none() { c.default_repo = None; }
        }
        if let Some(r) = default_repo { c.default_repo = (!r.is_empty()).then_some(r); }
        if let Some(t) = token { c.token = (!t.is_empty()).then_some(t); }
    });
    Ok(status_json())
}

pub fn handle_clear() -> String {
    with_config(|c| { c.username = None; c.default_repo = None; c.token = None; });
    status_json()
}

pub fn set_authenticated(username: String, token: String) {
    with_config(|c| { c.username = Some(username); c.token = Some(token); c.default_repo = None; });
}

struct CurlConfigFile { path: PathBuf }

impl CurlConfigFile {
    fn create(token: Option<&str>) -> io::Result<CurlConfigFile> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!("forma-gh-{}-{}.conf", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&path)?;
        let cfg = CurlConfigFile { path };
        let mut content = String::from("header = \"User-Agent: forma-studio\"\nheader = \"Accept: application/vnd.github+json\"\n");
        if let Some(tok) = token {
            let clean: String = tok.chars().filter(|c| !matches!(c, '\r' | '\n')).collect();
            let esc = clean.replace('\\', "\\\\").replace('"', "\\\"");
            content.push_str(&format!("header = \"Authorization: Bearer {esc}\"\n"));
        }
        file.write_all(content.as_bytes())?;
        file.flush()?;
        Ok(cfg)
    }
}

impl Drop for CurlConfigFile { fn drop(&mut self) { let _ = std::fs::remove_file(&self.path); } }

pub fn gh_get(subpath: &str, token: Option<&str>) -> Result<(u16, String), ()> {
    let cfg = CurlConfigFile::create(token).map_err(|_| ())?;
    let url = format!("{GH_BASE}{subpath}");
    let out = Command::new("curl")
        .args(["-q", "--proto", "=https", "--max-redirs", "0", "-sS", "-w", "\n%{http_code}", "--max-time", "12", "-X", "GET", &url, "-K"])
        .arg(&cfg.path)
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null())
        .output().map_err(|_| ())?;
    drop(cfg);
    if !out.status.success() { return Err(()); }
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    if let Some(tok) = token { text = text.replace(tok, "[redacted]"); }
    let split = text.rfind('\n').ok_or(())?;
    let status = text[split + 1..].trim().parse::<u16>().unwrap_or(0);
    if status < 100 { return Err(()); }
    Ok((status, text[..split].to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_logins_and_tokens_strictly() {
        assert!(valid_login("octocat") && valid_login("a-b") && !valid_login("bad_login") && !valid_login(&"a".repeat(40)));
        assert!(valid_token("12345678") && !valid_token("short") && !valid_token("bad token\n"));
    }
}

//! 1-click GitHub account connection: local `gh` session detection (instant) + GitHub OAuth Device Flow.
//! Tokens stay strictly in RAM via [`crate::github_cfg`] and are never written to disk or echoed in JSON.

use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};

use crate::env_config::dotenv_get;
use crate::github;
use crate::github_cfg::{self, gh_get};
use crate::json::Json;

struct PendingDevice {
    client_id: String,
    device_code: String,
}

fn pending_device() -> &'static Mutex<Option<PendingDevice>> {
    static PENDING: OnceLock<Mutex<Option<PendingDevice>>> = OnceLock::new();
    PENDING.get_or_init(|| Mutex::new(None))
}

fn oauth_client_id() -> Option<String> {
    if let Ok(raw) = std::env::var("FORMA_GITHUB_CLIENT_ID") {
        let t = raw.trim();
        if !t.is_empty() { return Some(t.to_string()); }
    }
    dotenv_get("FORMA_GITHUB_CLIENT_ID")
}

fn find_gh_binary() -> Option<PathBuf> {
    let mut candidates = vec![PathBuf::from("gh")];
    if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from) {
        candidates.push(home.join(".local").join("bin").join("gh"));
        candidates.push(home.join("bin").join("gh"));
    }
    candidates.push(PathBuf::from("/opt/homebrew/bin/gh"));
    candidates.push(PathBuf::from("/usr/local/bin/gh"));
    for env_key in ["PROGRAMFILES", "LOCALAPPDATA"] {
        if let Some(base) = std::env::var_os(env_key).map(PathBuf::from) {
            candidates.push(base.join("GitHub CLI").join("gh.exe"));
            candidates.push(base.join("Programs").join("GitHub CLI").join("gh.exe"));
        }
    }
    candidates.into_iter().find(|bin| {
        let mut cmd = Command::new(bin);
        crate::process_util::hide_console(&mut cmd)
            .arg("--version").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .status().map(|s| s.success()).unwrap_or(false)
    })
}

fn read_local_gh_token() -> Option<String> {
    let bin = find_gh_binary()?;
    let mut cmd = Command::new(bin);
    let out = crate::process_util::hide_console(&mut cmd)
        .args(["auth", "token"]).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    if !out.status.success() { return None; }
    let tok = String::from_utf8_lossy(&out.stdout).trim().to_string();
    github_cfg::valid_token(&tok).then_some(tok)
}

fn fetch_viewer_login(token: &str) -> Option<String> {
    let (status, raw) = gh_get("/user", Some(token)).ok()?;
    if status != 200 { return None; }
    let parsed = Json::parse(&raw).ok()?;
    let login = parsed.get("login").and_then(Json::as_str)?.trim().to_string();
    github_cfg::valid_login(&login).then_some(login)
}

fn post_github_form(url: &str, pairs: &[(&str, &str)]) -> Result<Json, (u16, &'static str)> {
    let mut cmd = Command::new("curl");
    crate::process_util::hide_console(&mut cmd);
    cmd.args(["-q", "--proto", "=https", "--max-redirs", "0", "-sS", "--max-time", "12", "-X", "POST", url,
        "-H", "Accept: application/json", "-H", "User-Agent: forma-studio"]);
    for (k, v) in pairs { cmd.arg("--data-urlencode").arg(format!("{k}={v}")); }
    let out = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).output().map_err(|_| (502, "github_oauth_failed"))?;
    if !out.status.success() { return Err((502, "github_oauth_failed")); }
    Json::parse(&String::from_utf8_lossy(&out.stdout)).map_err(|_| (502, "github_oauth_failed"))
}

fn connect_with_token(token: String) -> Result<String, (u16, &'static str)> {
    let login = fetch_viewer_login(&token).ok_or((401, "github_auth_invalid"))?;
    github_cfg::set_authenticated(login, token);
    github::clear_cache();
    let status = Json::parse(&github_cfg::status_json()).unwrap_or(Json::Null);
    Ok(Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)),
        ("mode".into(), Json::Str("connected".into())), ("status".into(), status),
    ]).to_json_string())
}

/// Starts GitHub sign-in: local `gh`/env session when `preferBrowser` is false, then GitHub OAuth Device Flow, else manual fallback.
pub fn handle_start(body: &str) -> Result<String, (u16, &'static str)> {
    let prefer_browser = Json::parse(body).ok()
        .and_then(|v| v.get("preferBrowser").and_then(|b| matches!(b, Json::Bool(true)).then_some(true)))
        .unwrap_or(false);
    if !prefer_browser {
        if let Some(tok) = read_local_gh_token().or_else(github_cfg::env_token) {
            if let Ok(connected) = connect_with_token(tok) { return Ok(connected); }
        }
    }
    if let Some(client_id) = oauth_client_id() {
        let resp = post_github_form("https://github.com/login/device/code", &[("client_id", &client_id), ("scope", "read:user repo")])?;
        let device_code = resp.get("device_code").and_then(Json::as_str).unwrap_or("").trim().to_string();
        let user_code = resp.get("user_code").and_then(Json::as_str).unwrap_or("").trim().to_string();
        let uri = resp.get("verification_uri").and_then(Json::as_str).unwrap_or("https://github.com/login/device").trim().to_string();
        let interval = resp.get("interval").and_then(Json::as_f64).unwrap_or(5.0).max(5.0);
        if !device_code.is_empty() && !user_code.is_empty() {
            *pending_device().lock().unwrap_or_else(|p| p.into_inner()) = Some(PendingDevice { client_id, device_code });
            return Ok(Json::Obj(vec![
                ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)),
                ("mode".into(), Json::Str("device".into())), ("userCode".into(), Json::Str(user_code)),
                ("verificationUri".into(), Json::Str(uri)), ("interval".into(), Json::Num(interval)),
            ]).to_json_string());
        }
    }
    Ok(Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)),
        ("mode".into(), Json::Str("manual".into())),
    ]).to_json_string())
}

/// Polls an active GitHub OAuth Device Flow until authorized or expired.
pub fn handle_poll() -> Result<String, (u16, &'static str)> {
    let (client_id, device_code) = {
        let guard = pending_device().lock().unwrap_or_else(|p| p.into_inner());
        let Some(p) = guard.as_ref() else { return Err((400, "no_pending_oauth")); };
        (p.client_id.clone(), p.device_code.clone())
    };
    let resp = post_github_form("https://github.com/login/oauth/access_token", &[
        ("client_id", &client_id), ("device_code", &device_code), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
    ])?;
    if let Some(tok) = resp.get("access_token").and_then(Json::as_str).map(|s| s.trim()).filter(|s| !s.is_empty()) {
        *pending_device().lock().unwrap_or_else(|p| p.into_inner()) = None;
        return connect_with_token(tok.to_string());
    }
    let err = resp.get("error").and_then(Json::as_str).unwrap_or("authorization_pending");
    if err == "authorization_pending" || err == "slow_down" {
        return Ok(Json::Obj(vec![
            ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("mode".into(), Json::Str("pending".into())),
        ]).to_json_string());
    }
    *pending_device().lock().unwrap_or_else(|p| p.into_inner()) = None;
    Err((400, "github_oauth_expired"))
}

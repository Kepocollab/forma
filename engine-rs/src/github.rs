//! Read-only GitHub REST v3 proxy (`/api/github/*`) with 5-minute TTL cache.
//!
//! Connection state and the optional token live in [`github_cfg`]: RAM only,
//! sent through a private `0600` curl config file, never echoed in JSON.

use std::collections::HashMap;
use std::io;
use std::net::TcpStream;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::git::parse_diff_lines;
use crate::github_cfg::{self, gh_get};
use crate::http;
use crate::json::{quote, Json};

const CACHE_TTL_SECS: u64 = 300;
const MAX_CACHE: usize = 64;

fn cache_store() -> &'static Mutex<HashMap<String, (Instant, String)>> {
    static CACHE: OnceLock<Mutex<HashMap<String, (Instant, String)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cache_get(key: &str) -> Option<String> {
    let mut guard = cache_store().lock().unwrap_or_else(|p| p.into_inner());
    if let Some((at, body)) = guard.get(key) {
        if at.elapsed() < Duration::from_secs(CACHE_TTL_SECS) { return Some(body.clone()); }
    }
    guard.remove(key);
    None
}

fn cache_put(key: &str, body: &str) {
    let mut guard = cache_store().lock().unwrap_or_else(|p| p.into_inner());
    guard.retain(|_, (at, _)| at.elapsed() < Duration::from_secs(CACHE_TTL_SECS));
    if !guard.contains_key(key) && guard.len() >= MAX_CACHE {
        if let Some(oldest) = guard.iter().min_by_key(|(_, (at, _))| *at).map(|(k, _)| k.clone()) {
            guard.remove(&oldest);
        }
    }
    guard.insert(key.to_string(), (Instant::now(), body.to_string()));
}

pub fn clear_cache() {
    cache_store().lock().unwrap_or_else(|p| p.into_inner()).clear();
}

pub fn handle_route(
    stream: &mut TcpStream,
    method: &str,
    path: &str,
    query: Option<&str>,
    body: &str,
    cors_origin: Option<&str>,
) -> Option<io::Result<()>> {
    if !path.starts_with("/api/github/") { return None; }
    let res = match (method, path) {
        ("GET", "/api/github/status") => Ok(github_cfg::status_json()),
        ("POST", "/api/github/config") => github_cfg::handle_config(body),
        ("DELETE", "/api/github/config") => { clear_cache(); Ok(github_cfg::handle_clear()) }
        ("POST", "/api/github/oauth/start") => crate::github_oauth::handle_start(body),
        ("POST", "/api/github/oauth/poll") => crate::github_oauth::handle_poll(),
        ("GET", "/api/github/overview") => handle_overview(query),
        ("GET", "/api/github/pr-diff") => handle_pr_diff(query),
        ("GET", "/api/github/repos") => handle_repos(query),
        (_, "/api/github/status" | "/api/github/config" | "/api/github/oauth/start" | "/api/github/oauth/poll" | "/api/github/overview" | "/api/github/pr-diff" | "/api/github/repos") => {
            return Some(http::write_json(stream, 405, r#"{"ok":false,"error":"method_not_allowed"}"#, cors_origin));
        }
        _ => return Some(http::write_json(stream, 404, r#"{"ok":false,"error":"not_found"}"#, cors_origin)),
    };
    Some(match res {
        Ok(ok_body) => http::write_json(stream, 200, &ok_body, cors_origin),
        Err((status, code)) => http::write_json(stream, status, &format!(r#"{{"ok":false,"error":{}}}"#, quote(code)), cors_origin),
    })
}

pub fn is_valid_repo(repo: &str) -> bool {
    let Some((owner, name)) = repo.split_once('/') else { return false; };
    if name.contains('/') { return false; }
    let seg_ok = |s: &str, max: usize| {
        !s.is_empty() && s.len() <= max && s != "." && s != ".."
            && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
    };
    seg_ok(owner, 64) && seg_ok(name, 100)
}

fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    query?.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        if k == key {
            let trimmed = v.trim();
            if !trimmed.is_empty() { return Some(trimmed.replace("%2F", "/").replace("%2f", "/")); }
        }
        None
    })
}

fn jstr(v: &Json, k: &str) -> String { v.get(k).and_then(Json::as_str).unwrap_or("").to_string() }
fn jnum(v: &Json, k: &str) -> f64 { v.get(k).and_then(Json::as_f64).unwrap_or(0.0) }
fn jbool(v: &Json, k: &str) -> bool { matches!(v.get(k), Some(Json::Bool(true))) }

fn map_upstream_err(status: u16) -> (u16, &'static str) {
    match status {
        403 | 429 => (429, "github_rate_limited"),
        404 => (404, "github_repo_not_found"),
        _ => (502, "github_upstream_error"),
    }
}

fn parse_languages(raw: &str) -> Vec<Json> {
    let Ok(Json::Obj(entries)) = Json::parse(raw) else { return vec![]; };
    let mut pairs: Vec<(String, f64)> = entries.into_iter().filter_map(|(k, v)| Some((k, v.as_f64()?))).filter(|(_, b)| *b > 0.0).collect();
    let total: f64 = pairs.iter().map(|(_, b)| *b).sum();
    if total <= 0.0 { return vec![]; }
    pairs.sort_by(|a, b| b.1.total_cmp(&a.1));
    pairs.into_iter().take(6).map(|(name, bytes)| {
        let pct = ((bytes / total) * 1000.0).round() / 10.0;
        Json::Obj(vec![("name".into(), Json::Str(name)), ("pct".into(), Json::Num(pct))])
    }).collect()
}

fn handle_repos(query: Option<&str>) -> Result<String, (u16, &'static str)> {
    let requested = query_param(query, "user");
    if let Some(user) = requested.as_deref() { if !github_cfg::valid_login(user) { return Err((400, "invalid_username")); } }
    let token = github_cfg::effective_token();
    let target = requested.clone().or_else(github_cfg::configured_username).unwrap_or_default();
    let subpath = if token.is_some() && requested.is_none() {
        "/user/repos?sort=updated&per_page=20&affiliation=owner,collaborator,organization_member".to_string()
    } else if !target.is_empty() {
        format!("/users/{target}/repos?sort=updated&per_page=16")
    } else {
        return Err((400, "invalid_username"));
    };
    let key = format!("repos:{subpath}");
    if let Some(hit) = cache_get(&key) { return Ok(hit); }
    let (status, raw) = gh_get(&subpath, token.as_deref()).map_err(|_| (502, "github_upstream_error"))?;
    if status != 200 { return Err(map_upstream_err(status)); }
    let Json::Arr(items) = Json::parse(&raw).map_err(|_| (502, "github_upstream_error"))? else { return Err((502, "github_upstream_error")); };
    let repos: Vec<Json> = items.into_iter().take(20).map(|r| Json::Obj(vec![
        ("fullName".into(), Json::Str(jstr(&r, "full_name"))), ("name".into(), Json::Str(jstr(&r, "name"))),
        ("description".into(), Json::Str(jstr(&r, "description"))), ("stars".into(), Json::Num(jnum(&r, "stargazers_count"))),
        ("language".into(), Json::Str(jstr(&r, "language"))), ("updatedAt".into(), Json::Str(jstr(&r, "updated_at"))),
        ("htmlUrl".into(), Json::Str(jstr(&r, "html_url"))), ("isPrivate".into(), Json::Bool(jbool(&r, "private"))),
    ])).collect();
    let body = Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("repos".into(), Json::Arr(repos)),
    ]).to_json_string();
    cache_put(&key, &body);
    Ok(body)
}

fn handle_overview(query: Option<&str>) -> Result<String, (u16, &'static str)> {
    let repo = query_param(query, "repo").filter(|r| is_valid_repo(r)).ok_or((400, "invalid_repo"))?;
    let key = format!("overview:{repo}");
    if let Some(hit) = cache_get(&key) { return Ok(hit); }
    let tok = github_cfg::effective_token();
    let tok_ref = tok.as_deref();
    let (r_repo, r_lang, r_pulls, r_issues, r_runs, r_rel) = std::thread::scope(|s| {
        let t1 = s.spawn(|| gh_get(&format!("/repos/{repo}"), tok_ref));
        let t2 = s.spawn(|| gh_get(&format!("/repos/{repo}/languages"), tok_ref));
        let t3 = s.spawn(|| gh_get(&format!("/repos/{repo}/pulls?state=open&per_page=8"), tok_ref));
        let t4 = s.spawn(|| gh_get(&format!("/repos/{repo}/issues?state=open&per_page=10"), tok_ref));
        let t5 = s.spawn(|| gh_get(&format!("/repos/{repo}/actions/runs?per_page=6"), tok_ref));
        let t6 = s.spawn(|| gh_get(&format!("/repos/{repo}/releases/latest"), tok_ref));
        (t1.join().ok(), t2.join().ok(), t3.join().ok(), t4.join().ok(), t5.join().ok(), t6.join().ok())
    });
    let (status, repo_body) = r_repo.and_then(Result::ok).ok_or((502, "github_upstream_error"))?;
    if status != 200 { return Err(map_upstream_err(status)); }
    for opt in [&r_lang, &r_pulls, &r_issues] {
        if let Some(Ok((403 | 429, _))) = opt { return Err((429, "github_rate_limited")); }
    }
    let meta = Json::parse(&repo_body).map_err(|_| (502, "github_upstream_error"))?;
    let languages = r_lang.and_then(Result::ok).filter(|(s, _)| *s == 200).map(|(_, b)| parse_languages(&b)).unwrap_or_default();
    let pulls = r_pulls.and_then(Result::ok).filter(|(s, _)| *s == 200).and_then(|(_, b)| Json::parse(&b).ok()).map(|j| match j {
        Json::Arr(arr) => arr.into_iter().map(|p| {
            let author = p.get("user").map(|u| jstr(u, "login")).unwrap_or_default();
            let head = p.get("head").map(|h| jstr(h, "ref")).unwrap_or_default();
            let base = p.get("base").map(|b| jstr(b, "ref")).unwrap_or_default();
            Json::Obj(vec![
                ("number".into(), Json::Num(jnum(&p, "number"))), ("title".into(), Json::Str(jstr(&p, "title"))),
                ("author".into(), Json::Str(author)), ("head".into(), Json::Str(head)), ("base".into(), Json::Str(base)),
                ("draft".into(), Json::Bool(jbool(&p, "draft"))), ("url".into(), Json::Str(jstr(&p, "html_url"))),
                ("updatedAt".into(), Json::Str(jstr(&p, "updated_at"))),
            ])
        }).collect(),
        _ => vec![],
    }).unwrap_or_default();
    let issues = r_issues.and_then(Result::ok).filter(|(s, _)| *s == 200).and_then(|(_, b)| Json::parse(&b).ok()).map(|j| match j {
        Json::Arr(arr) => arr.into_iter().filter(|i| i.get("pull_request").is_none()).map(|i| {
            let author = i.get("user").map(|u| jstr(u, "login")).unwrap_or_default();
            let labels = match i.get("labels") {
                Some(Json::Arr(ls)) => ls.iter().filter_map(|l| l.get("name").and_then(Json::as_str).map(|s| Json::Str(s.into()))).collect(),
                _ => vec![],
            };
            Json::Obj(vec![
                ("number".into(), Json::Num(jnum(&i, "number"))), ("title".into(), Json::Str(jstr(&i, "title"))),
                ("labels".into(), Json::Arr(labels)), ("author".into(), Json::Str(author)),
                ("url".into(), Json::Str(jstr(&i, "html_url"))), ("updatedAt".into(), Json::Str(jstr(&i, "updated_at"))),
            ])
        }).collect(),
        _ => vec![],
    }).unwrap_or_default();
    let checks = r_runs.and_then(Result::ok).filter(|(s, _)| *s == 200).and_then(|(_, b)| Json::parse(&b).ok()).and_then(|j| match j.get("workflow_runs") {
        Some(Json::Arr(arr)) => Some(arr.iter().map(|c| Json::Obj(vec![
            ("name".into(), Json::Str(jstr(c, "name"))), ("status".into(), Json::Str(jstr(c, "status"))),
            ("conclusion".into(), Json::Str(jstr(c, "conclusion"))), ("url".into(), Json::Str(jstr(c, "html_url"))),
            ("updatedAt".into(), Json::Str(jstr(c, "updated_at"))),
        ])).collect()),
        _ => None,
    }).unwrap_or_default();
    let latest_ver = r_rel.and_then(Result::ok).filter(|(s, _)| *s == 200).and_then(|(_, b)| Json::parse(&b).ok()).map(|r| jstr(&r, "tag_name")).unwrap_or_default();
    let body = Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("repo".into(), Json::Str(repo)),
        ("description".into(), Json::Str(jstr(&meta, "description"))), ("stars".into(), Json::Num(jnum(&meta, "stargazers_count"))),
        ("forks".into(), Json::Num(jnum(&meta, "forks_count"))), ("openIssues".into(), Json::Num(jnum(&meta, "open_issues_count"))),
        ("defaultBranch".into(), Json::Str(jstr(&meta, "default_branch"))), ("htmlUrl".into(), Json::Str(jstr(&meta, "html_url"))),
        ("latestVersion".into(), Json::Str(latest_ver)), ("languages".into(), Json::Arr(languages)),
        ("pulls".into(), Json::Arr(pulls)), ("issues".into(), Json::Arr(issues)), ("checks".into(), Json::Arr(checks)),
    ]).to_json_string();
    cache_put(&key, &body);
    Ok(body)
}

fn handle_pr_diff(query: Option<&str>) -> Result<String, (u16, &'static str)> {
    let repo = query_param(query, "repo").filter(|r| is_valid_repo(r)).ok_or((400, "invalid_repo"))?;
    let number = query_param(query, "number").and_then(|n| n.parse::<u64>().ok()).filter(|n| *n > 0).ok_or((400, "invalid_pr_number"))?;
    let key = format!("pr-diff:{repo}:{number}");
    if let Some(hit) = cache_get(&key) { return Ok(hit); }
    let tok = github_cfg::effective_token();
    let (status, raw) = gh_get(&format!("/repos/{repo}/pulls/{number}/files?per_page=8"), tok.as_deref()).map_err(|_| (502, "github_upstream_error"))?;
    if status != 200 { return Err(map_upstream_err(status)); }
    let Json::Arr(arr) = Json::parse(&raw).map_err(|_| (502, "github_upstream_error"))? else { return Err((502, "github_upstream_error")); };
    let files = arr.into_iter().map(|f| {
        let lines = parse_diff_lines(&jstr(&f, "patch"));
        Json::Obj(vec![
            ("path".into(), Json::Str(jstr(&f, "filename"))), ("plus".into(), Json::Num(jnum(&f, "additions"))),
            ("minus".into(), Json::Num(jnum(&f, "deletions"))), ("lines".into(), Json::Arr(lines)),
        ])
    }).collect();
    let body = Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)),
        ("repo".into(), Json::Str(repo)), ("number".into(), Json::Num(number as f64)), ("files".into(), Json::Arr(files)),
    ]).to_json_string();
    cache_put(&key, &body);
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_owner_repo_strictly() {
        assert!(is_valid_repo("acme/forma-ui"));
        assert!(is_valid_repo("a_b.c/x-1.2"));
        assert!(!is_valid_repo("acme"));
        assert!(!is_valid_repo("../etc/passwd"));
        assert!(!is_valid_repo("acme/.."));
        assert!(!is_valid_repo("acme/repo/extra"));
        assert!(!is_valid_repo("acme/repo?x=1"));
    }
}

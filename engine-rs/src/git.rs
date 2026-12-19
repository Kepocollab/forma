//! Strict read-only local Git bridge (`/api/git/*`).
//! Executes only `Command::new("git")` with read-only subcommands and direct argv.

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::net::TcpStream;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};

use crate::http;
use crate::json::{quote, Json};

const MAX_DIFF_FILES: usize = 6;
const MAX_DIFF_LINES: usize = 45;
const MAX_CONFLICTS: usize = 8;
const REDACTED: &str = "[redacted sensitive file]";

pub fn handle_route(stream: &mut TcpStream, method: &str, path: &str, query: Option<&str>, body: &str, cors_origin: Option<&str>) -> Option<io::Result<()>> {
    if !path.starts_with("/api/git/") { return None; }
    let res = match (method, path) {
        ("GET", "/api/git/discover") => crate::git_discover::handle_discover(),
        ("POST", "/api/git/select") => crate::git_discover::handle_select(body),
        ("DELETE", "/api/git/select") => Ok(crate::git_discover::clear_active_repo()),
        ("GET", "/api/git/status") => handle_status(query),
        ("GET", "/api/git/log") => handle_log(query),
        ("GET", "/api/git/branches") => handle_branches(query),
        ("GET", "/api/git/diff") => handle_diff(query),
        ("GET", "/api/git/conflicts") => handle_conflicts(query),
        (_, "/api/git/discover" | "/api/git/select" | "/api/git/status" | "/api/git/log" | "/api/git/branches" | "/api/git/diff" | "/api/git/conflicts") => {
            return Some(http::write_json(stream, 405, r#"{"ok":false,"error":"method_not_allowed"}"#, cors_origin));
        }
        _ => return Some(http::write_json(stream, 404, r#"{"ok":false,"error":"not_found"}"#, cors_origin)),
    };
    Some(match res {
        Ok(body) => http::write_json(stream, 200, &body, cors_origin),
        Err(code) => http::write_json(stream, 400, &format!(r#"{{"ok":false,"error":{}}}"#, quote(code)), cors_origin),
    })
}

pub fn is_sensitive_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    let base = lower.rsplit(['/', '\\']).next().unwrap_or(&lower);
    base == ".env" || base.starts_with(".env.") || base.ends_with(".pem") || base.ends_with(".key")
        || base.starts_with("id_rsa") || base.starts_with("id_ed25519")
        || lower.contains("secret") || lower.contains("credentials")
}

fn decode_query_val(raw: &str) -> String {
    let (bytes, mut out, mut i) = (raw.as_bytes(), Vec::with_capacity(raw.len()), 0);
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = ((bytes[i + 1] as char).to_digit(16), (bytes[i + 2] as char).to_digit(16)) {
                out.push(((h << 4) | l) as u8); i += 3; continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] }); i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    query?.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        if k != key { return None; }
        let val = decode_query_val(v).trim().to_string();
        (!val.is_empty()).then_some(val)
    })
}

fn run_git(repo_dir: &Path, args: &[&str]) -> Result<String, ()> {
    let mut cmd = Command::new("git");
    let out = crate::process_util::hide_console(&mut cmd).arg("-C").arg(repo_dir).args(args).stdin(Stdio::null()).output().map_err(|_| ())?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned()).ok_or(())
}

fn resolve_repo(query: Option<&str>) -> Result<(PathBuf, String, String), &'static str> {
    let candidate = query_param(query, "repo")
        .or_else(|| crate::git_discover::active_repo().map(|p| p.to_string_lossy().into_owned()))
        .or_else(|| std::env::var("FORMA_GIT_REPO").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
        .unwrap_or_else(|| ".".to_string());
    let canon = std::fs::canonicalize(&candidate).map_err(|_| "not_a_git_repo")?;
    let top_raw = run_git(&canon, &["rev-parse", "--show-toplevel"]).map_err(|_| "not_a_git_repo")?;
    let top = std::fs::canonicalize(top_raw.trim()).unwrap_or_else(|_| PathBuf::from(top_raw.trim()));
    let repo_name = top.file_name().and_then(|n| n.to_str()).filter(|s| !s.is_empty()).unwrap_or("repo").to_string();
    let branch = run_git(&top, &["rev-parse", "--abbrev-ref", "HEAD"]).map(|s| s.trim().to_string()).unwrap_or_else(|_| "HEAD".to_string());
    Ok((top, repo_name, branch))
}

fn ok_json(repo_name: String, branch: String, extra: Vec<(&str, Json)>) -> String {
    let mut pairs = vec![("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("repoName".into(), Json::Str(repo_name)), ("branch".into(), Json::Str(branch))];
    for (k, v) in extra { pairs.push((k.into(), v)); }
    Json::Obj(pairs).to_json_string()
}

pub fn extract_github_repo(url: &str) -> String {
    let trimmed = url.trim().trim_end_matches('/').trim_end_matches(".git");
    let rest = if let Some(after) = trimmed.strip_prefix("git@github.com:") { after }
        else if let Some(idx) = trimmed.find("github.com/") { &trimmed[idx + "github.com/".len()..] }
        else { return String::new(); };
    let mut parts = rest.split('/');
    let (Some(owner), Some(repo), None) = (parts.next(), parts.next(), parts.next()) else { return String::new(); };
    let valid = |s: &str| !s.is_empty() && s != "." && s != ".." && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'));
    if valid(owner) && valid(repo) { format!("{owner}/{repo}") } else { String::new() }
}

fn parse_numstat(raw: &str, map: &mut BTreeMap<String, (u64, u64)>) {
    for line in raw.lines() {
        let mut cols = line.splitn(3, '\t');
        let (Some(p), Some(m), Some(path)) = (cols.next(), cols.next(), cols.next()) else { continue; };
        let e = map.entry(path.trim().to_string()).or_insert((0, 0));
        e.0 += p.trim().parse::<u64>().unwrap_or(0);
        e.1 += m.trim().parse::<u64>().unwrap_or(0);
    }
}

fn parse_porcelain_line(line: &str) -> Option<(String, String, bool, bool)> {
    let b = line.as_bytes();
    if b.len() < 4 || b[2] != b' ' { return None; }
    let (x, y) = (b[0] as char, b[1] as char);
    let path = line[3..].split(" -> ").last().unwrap_or(&line[3..]).trim().trim_matches('"').to_string();
    (!path.is_empty()).then_some((path, format!("{x}{y}").trim().to_string(), x != ' ' && x != '?', y != ' '))
}

fn parse_short_commits(raw: &str) -> Vec<Json> {
    raw.lines().filter_map(|line| {
        let (sha, subject) = line.split_once(' ')?;
        Some(Json::Obj(vec![("sha".into(), Json::Str(sha.into())), ("subject".into(), Json::Str(subject.trim().into()))]))
    }).collect()
}

fn handle_status(query: Option<&str>) -> Result<String, &'static str> {
    let (top, repo_name, branch) = resolve_repo(query)?;
    let remote_repo = run_git(&top, &["remote", "get-url", "origin"]).map(|u| extract_github_repo(&u)).unwrap_or_default();
    let porcelain = run_git(&top, &["status", "--porcelain=v1", "-uall"]).unwrap_or_default();
    let mut stats = BTreeMap::new();
    if let Ok(u) = run_git(&top, &["diff", "--numstat"]) { parse_numstat(&u, &mut stats); }
    if let Ok(c) = run_git(&top, &["diff", "--cached", "--numstat"]) { parse_numstat(&c, &mut stats); }
    let files: Vec<Json> = porcelain.lines().filter_map(parse_porcelain_line).map(|(path, code, staged, unstaged)| {
        let (plus, minus) = stats.get(&path).copied().unwrap_or((0, 0));
        Json::Obj(vec![("path".into(), Json::Str(path)), ("code".into(), Json::Str(code)), ("staged".into(), Json::Bool(staged)), ("unstaged".into(), Json::Bool(unstaged)), ("plus".into(), Json::Num(plus as f64)), ("minus".into(), Json::Num(minus as f64))])
    }).collect();
    let (ahead, behind) = run_git(&top, &["rev-list", "--left-right", "--count", "HEAD...@{u}"]).ok().and_then(|s| {
        let mut it = s.split_whitespace();
        Some((it.next()?.parse::<u64>().ok()?, it.next()?.parse::<u64>().ok()?))
    }).unwrap_or((0, 0));
    let ahead_commits = if ahead > 0 { parse_short_commits(&run_git(&top, &["log", "--oneline", "@{u}..HEAD", "-n", "6"]).unwrap_or_default()) } else { vec![] };
    let behind_commits = if behind > 0 { parse_short_commits(&run_git(&top, &["log", "--oneline", "HEAD..@{u}", "-n", "6"]).unwrap_or_default()) } else { vec![] };
    let conflict_count = run_git(&top, &["ls-files", "-u"]).map(|s| conflict_paths(&s).len()).unwrap_or(0);
    Ok(ok_json(repo_name, branch, vec![
        ("remoteRepo", Json::Str(remote_repo)), ("isClean", Json::Bool(files.is_empty())), ("files", Json::Arr(files)),
        ("ahead", Json::Num(ahead as f64)), ("behind", Json::Num(behind as f64)), ("aheadCommits", Json::Arr(ahead_commits)),
        ("behindCommits", Json::Arr(behind_commits)), ("conflictCount", Json::Num(conflict_count as f64)),
    ]))
}

fn parse_stat_num(seg: &str) -> u64 { seg.split_whitespace().next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0) }

fn handle_log(query: Option<&str>) -> Result<String, &'static str> {
    let (top, repo_name, branch) = resolve_repo(query)?;
    let raw = run_git(&top, &["log", "-n", "15", "--date=short", "--pretty=format:%H%x1f%h%x1f%ad%x1f%an%x1f%s", "--shortstat"]).unwrap_or_default();
    let mut rows: Vec<(String, String, String, String, String, u64, u64, u64)> = Vec::new();
    for line in raw.lines() {
        if line.contains('\x1f') {
            let p: Vec<&str> = line.split('\x1f').collect();
            if p.len() >= 5 { rows.push((p[0].into(), p[1].into(), p[2].into(), p[3].into(), p[4].into(), 0, 0, 0)); }
        } else if line.contains("changed") {
            if let Some(last) = rows.last_mut() {
                for part in line.split(',') {
                    if part.contains("file") { last.5 = parse_stat_num(part); }
                    else if part.contains("insertion") { last.6 = parse_stat_num(part); }
                    else if part.contains("deletion") { last.7 = parse_stat_num(part); }
                }
            }
        }
    }
    let entries = rows.into_iter().map(|(sha, short, when, author, subject, files, plus, minus)| Json::Obj(vec![
        ("sha".into(), Json::Str(sha)), ("shortSha".into(), Json::Str(short)), ("when".into(), Json::Str(when)),
        ("author".into(), Json::Str(author)), ("subject".into(), Json::Str(subject)),
        ("files".into(), Json::Num(files as f64)), ("plus".into(), Json::Num(plus as f64)), ("minus".into(), Json::Num(minus as f64)),
    ])).collect();
    Ok(ok_json(repo_name, branch, vec![("entries", Json::Arr(entries))]))
}

fn handle_branches(query: Option<&str>) -> Result<String, &'static str> {
    let (top, repo_name, branch) = resolve_repo(query)?;
    let raw = run_git(&top, &["branch", "--format=%(HEAD)%1f%(refname:short)%1f%(objectname:short)%1f%(committerdate:short)%1f%(subject)"]).unwrap_or_default();
    let mut active = branch.clone();
    let branches = raw.lines().filter_map(|line| {
        let p: Vec<&str> = line.split('\x1f').collect();
        if p.len() < 5 { return None; }
        let (current, name) = (p[0].trim() == "*", p[1].trim().to_string());
        if current { active = name.clone(); }
        Some(Json::Obj(vec![("name".into(), Json::Str(name)), ("current".into(), Json::Bool(current)), ("sha".into(), Json::Str(p[2].trim().into())), ("when".into(), Json::Str(p[3].trim().into())), ("subject".into(), Json::Str(p[4].trim().into()))]))
    }).collect();
    Ok(ok_json(repo_name, branch, vec![("active", Json::Str(active)), ("branches", Json::Arr(branches))]))
}

pub fn parse_diff_lines(raw: &str) -> Vec<Json> {
    raw.lines()
        .filter(|l| !l.starts_with("diff ") && !l.starts_with("index ") && !l.starts_with("--- ") && !l.starts_with("+++ "))
        .take(MAX_DIFF_LINES)
        .map(|l| {
            let (kind, text) = if let Some(r) = l.strip_prefix('+') { ("ins", r) }
                else if let Some(r) = l.strip_prefix('-') { ("del", r) }
                else if l.starts_with("@@") { ("ctx", l) }
                else { ("ctx", l.strip_prefix(' ').unwrap_or(l)) };
            Json::Obj(vec![("kind".into(), Json::Str(kind.into())), ("text".into(), Json::Str(text.into()))])
        }).collect()
}

fn handle_diff(query: Option<&str>) -> Result<String, &'static str> {
    let (top, repo_name, branch) = resolve_repo(query)?;
    let unstaged = run_git(&top, &["diff", "--numstat"]).unwrap_or_default();
    let (raw_stat, cached) = if unstaged.trim().is_empty() { (run_git(&top, &["diff", "--cached", "--numstat"]).unwrap_or_default(), true) } else { (unstaged, false) };
    let mut stats = BTreeMap::new();
    parse_numstat(&raw_stat, &mut stats);
    let files = stats.into_iter().take(MAX_DIFF_FILES).map(|(path, (plus, minus))| {
        let redacted = is_sensitive_path(&path);
        let lines = if redacted {
            vec![Json::Obj(vec![("kind".into(), Json::Str("ctx".into())), ("text".into(), Json::Str(REDACTED.into()))])]
        } else {
            let args: &[&str] = if cached { &["diff", "--cached", "--unified=3", "--", &path] } else { &["diff", "--unified=3", "--", &path] };
            parse_diff_lines(&run_git(&top, args).unwrap_or_default())
        };
        Json::Obj(vec![("path".into(), Json::Str(path)), ("plus".into(), Json::Num(plus as f64)), ("minus".into(), Json::Num(minus as f64)), ("redacted".into(), Json::Bool(redacted)), ("lines".into(), Json::Arr(lines))])
    }).collect();
    Ok(ok_json(repo_name, branch, vec![("files", Json::Arr(files))]))
}

fn conflict_paths(raw: &str) -> Vec<String> {
    raw.lines().filter_map(|l| l.split_once('\t').map(|(_, p)| p.trim().trim_matches('"').to_string())).filter(|p| !p.is_empty()).collect::<BTreeSet<_>>().into_iter().collect()
}

pub fn parse_conflict_blocks(file: &str, content: &str) -> Vec<(String, String, String, String, String)> {
    let (mut out, mut mode, mut mine, mut theirs) = (Vec::new(), 0u8, Vec::new(), Vec::new());
    for line in content.lines() {
        if line.starts_with("<<<<<<<") { mode = 1; mine.clear(); theirs.clear(); }
        else if mode == 1 && line.starts_with("|||||||") { mode = 2; }
        else if (mode == 1 || mode == 2) && line.starts_with("=======") { mode = 3; }
        else if mode == 3 && line.starts_with(">>>>>>>") {
            let (m, t) = (mine.join("\n"), theirs.join("\n"));
            let both = if m.is_empty() { t.clone() } else if t.is_empty() { m.clone() } else { format!("{m}\n{t}") };
            out.push((format!("{file}:{}", out.len()), file.into(), m, t, both));
            mode = 0;
        } else if mode == 1 { mine.push(line); } else if mode == 3 { theirs.push(line); }
    }
    out
}

fn handle_conflicts(query: Option<&str>) -> Result<String, &'static str> {
    let (top, repo_name, branch) = resolve_repo(query)?;
    let raw = run_git(&top, &["ls-files", "-u"]).unwrap_or_default();
    let mut items = Vec::new();
    for path in conflict_paths(&raw) {
        if items.len() >= MAX_CONFLICTS { break; }
        if is_sensitive_path(&path) {
            items.push(Json::Obj(vec![("id".into(), Json::Str(format!("{path}:0"))), ("file".into(), Json::Str(path)), ("mine".into(), Json::Str(REDACTED.into())), ("theirs".into(), Json::Str(REDACTED.into())), ("both".into(), Json::Str(REDACTED.into()))]));
            continue;
        }
        if Path::new(&path).components().any(|c| matches!(c, Component::ParentDir | Component::RootDir)) { continue; }
        let Ok(bytes) = std::fs::read(top.join(&path)) else { continue; };
        for (id, file, mine, theirs, both) in parse_conflict_blocks(&path, &String::from_utf8_lossy(&bytes)) {
            if items.len() >= MAX_CONFLICTS { break; }
            items.push(Json::Obj(vec![("id".into(), Json::Str(id)), ("file".into(), Json::Str(file)), ("mine".into(), Json::Str(mine)), ("theirs".into(), Json::Str(theirs)), ("both".into(), Json::Str(both))]));
        }
    }
    Ok(ok_json(repo_name, branch, vec![("items", Json::Arr(items))]))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn masks_sensitive_paths() {
        for p in [".env", "config/.env.local", "certs/dev.pem", "tls.key", "ssh/id_rsa", "id_ed25519.pub", "mySecret.txt", "AWS_CREDENTIALS.json"] { assert!(is_sensitive_path(p), "{p}"); }
        assert!(!is_sensitive_path("src/main.rs") && !is_sensitive_path("src/env_config.rs"));
    }
    #[test]
    fn extracts_github_remote_owner_and_repo() {
        assert_eq!(extract_github_repo("https://github.com/acme/forma.git"), "acme/forma");
        assert_eq!(extract_github_repo("git@github.com:acme/forma-ui.git"), "acme/forma-ui");
        assert_eq!(extract_github_repo("https://gitlab.com/acme/forma.git"), "");
    }
    #[test]
    fn parses_porcelain_status_rows() {
        assert_eq!(parse_porcelain_line(" M src/app.ts"), Some(("src/app.ts".into(), "M".into(), false, true)));
        assert_eq!(parse_porcelain_line("?? README.md"), Some(("README.md".into(), "??".into(), false, true)));
        assert_eq!(parse_porcelain_line("R  old.ts -> new.ts"), Some(("new.ts".into(), "R".into(), true, false)));
    }
    #[test]
    fn parses_conflict_markers() {
        let blocks = parse_conflict_blocks("src/x.ts", "top\n<<<<<<< HEAD\nconst x = 1;\n=======\nconst x = 2;\n>>>>>>> feat\nend\n");
        assert_eq!(blocks.len(), 1);
        assert_eq!((blocks[0].2.as_str(), blocks[0].3.as_str(), blocks[0].4.as_str()), ("const x = 1;", "const x = 2;", "const x = 1;\nconst x = 2;"));
    }
}

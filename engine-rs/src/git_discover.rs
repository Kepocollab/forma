//! Read-only local Git repository auto-discovery across user directories + RAM active repo store.
//! Scans standard workspace roots (Desktop, Documents, Projects, Dev, Code, repos, src, etc.)
//! bounded to depth <= 3 and <= 24 repos so discovery stays instant (< 120 ms) and safe.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use crate::git::extract_github_repo;
use crate::json::Json;

const MAX_DEPTH: usize = 3;
const MAX_REPOS: usize = 24;
const MAX_ENTRIES: usize = 4500;
const SKIP_DIRS: &[&str] = &[
    ".git", "node_modules", "target", "dist", "build", ".next", ".nuxt", ".cache", ".venv",
    "venv", "__pycache__", "Library", "Applications", ".Trash", ".npm", ".cargo", ".rustup",
    ".local", ".config", "Pictures", "Music", "Movies", "Public", "Pods", "vendor",
];
const HOME_ROOTS: &[&str] = &[
    "Desktop", "Documents", "Projects", "Dev", "Developer", "Code", "workspace", "workspaces",
    "repos", "src", "GitHub", "Sites", "OneDrive/Desktop", "OneDrive/Documents", "source/repos",
    "IdeaProjects", "go/src",
];

fn active_store() -> &'static Mutex<Option<PathBuf>> {
    static STORE: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();
    STORE.get_or_init(|| Mutex::new(None))
}

pub fn active_repo() -> Option<PathBuf> {
    active_store().lock().unwrap_or_else(|p| p.into_inner()).clone()
}

fn run_git_read(dir: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new("git");
    let out = crate::process_util::hide_console(&mut cmd).arg("-C").arg(dir).args(args).stdin(Stdio::null()).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from)
}

fn shorten_path(path: &Path, home: Option<&Path>) -> String {
    if let Some(h) = home {
        if let Ok(rel) = path.strip_prefix(h) {
            let s = rel.to_string_lossy().replace('\\', "/");
            return if s.is_empty() { "~".into() } else { format!("~/{s}") };
        }
    }
    path.to_string_lossy().replace('\\', "/")
}

fn repo_mtime(dir: &Path) -> u64 {
    let head = dir.join(".git").join("index");
    let meta = fs::metadata(&head).or_else(|_| fs::metadata(dir.join(".git").join("HEAD"))).or_else(|_| fs::metadata(dir));
    meta.ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

fn scan_dir(dir: &Path, depth: usize, seen: &mut BTreeSet<PathBuf>, found: &mut Vec<PathBuf>, visited: &mut usize) {
    if depth > MAX_DEPTH || found.len() >= MAX_REPOS || *visited >= MAX_ENTRIES { return; }
    let Ok(canon) = fs::canonicalize(dir) else { return; };
    if canon.join(".git").exists() {
        if seen.insert(canon.clone()) { found.push(canon); }
        return;
    }
    if depth == MAX_DEPTH { return; }
    let Ok(entries) = fs::read_dir(&canon) else { return; };
    for entry in entries.flatten() {
        if found.len() >= MAX_REPOS || *visited >= MAX_ENTRIES { break; }
        *visited += 1;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with('.') || SKIP_DIRS.iter().any(|s| *s == name_str) { continue; }
        let Ok(ft) = entry.file_type() else { continue; };
        if ft.is_dir() && !ft.is_symlink() {
            scan_dir(&entry.path(), depth + 1, seen, found, visited);
        }
    }
}

pub fn handle_discover() -> Result<String, &'static str> {
    let home = home_dir();
    let mut seen = BTreeSet::new();
    let mut found = Vec::new();
    let mut visited = 0usize;

    // Always inspect active selection & current workspace first.
    if let Some(act) = active_repo() { scan_dir(&act, MAX_DEPTH, &mut seen, &mut found, &mut visited); }
    if let Ok(cwd) = std::env::current_dir() {
        if let Some(top) = run_git_read(&cwd, &["rev-parse", "--show-toplevel"]) {
            let p = PathBuf::from(top.trim());
            if let Ok(c) = fs::canonicalize(&p) { if seen.insert(c.clone()) { found.push(c); } }
        }
    }
    if let Some(ref h) = home {
        for sub in HOME_ROOTS {
            let root = h.join(sub);
            if root.is_dir() { scan_dir(&root, 0, &mut seen, &mut found, &mut visited); }
        }
    }

    let current_active = active_repo().or_else(|| {
        std::env::current_dir().ok()
            .and_then(|c| run_git_read(&c, &["rev-parse", "--show-toplevel"]))
            .and_then(|t| fs::canonicalize(t.trim()).ok())
    });

    let mut rows: Vec<(u64, Json)> = found.into_iter().map(|top| {
        let name = top.file_name().and_then(|n| n.to_str()).unwrap_or("repo").to_string();
        let branch = run_git_read(&top, &["rev-parse", "--abbrev-ref", "HEAD"]).map(|s| s.trim().to_string()).unwrap_or_else(|| "HEAD".into());
        let dirty = run_git_read(&top, &["status", "--porcelain=v1", "-uno"]).map(|s| s.lines().count()).unwrap_or(0);
        let remote = run_git_read(&top, &["remote", "get-url", "origin"]).map(|u| extract_github_repo(&u)).unwrap_or_default();
        let mtime = repo_mtime(&top);
        let is_active = current_active.as_ref().map(|a| a == &top).unwrap_or(false);
        let path_str = top.to_string_lossy().into_owned();
        let display = shorten_path(&top, home.as_deref());
        let obj = Json::Obj(vec![
            ("name".into(), Json::Str(name)), ("branch".into(), Json::Str(branch)),
            ("path".into(), Json::Str(path_str)), ("displayPath".into(), Json::Str(display)),
            ("remoteRepo".into(), Json::Str(remote)), ("dirtyCount".into(), Json::Num(dirty as f64)),
            ("active".into(), Json::Bool(is_active)),
        ]);
        (if is_active { u64::MAX } else { mtime }, obj)
    }).collect();
    rows.sort_by(|a, b| b.0.cmp(&a.0));
    let repos: Vec<Json> = rows.into_iter().map(|(_, j)| j).collect();
    let active_str = current_active.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)),
        ("activePath".into(), Json::Str(active_str)), ("repos".into(), Json::Arr(repos)),
    ]).to_json_string())
}

fn expand_user_path(raw: &str, home: Option<&Path>) -> PathBuf {
    let trimmed = raw.trim().trim_matches('"').trim_matches('\'').trim();
    if let Some(h) = home {
        if trimmed == "~" { return h.to_path_buf(); }
        if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
            return h.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

pub fn handle_select(body: &str) -> Result<String, &'static str> {
    let payload = Json::parse(body).ok().filter(|v| matches!(v, Json::Obj(_))).ok_or("invalid_json")?;
    let raw = payload.get("path").and_then(Json::as_str).map(|s| s.trim()).filter(|s| !s.is_empty()).ok_or("invalid_repo")?;
    let expanded = expand_user_path(raw, home_dir().as_deref());
    let canon = fs::canonicalize(&expanded).map_err(|_| "not_a_git_repo")?;
    let top_raw = run_git_read(&canon, &["rev-parse", "--show-toplevel"]).ok_or("not_a_git_repo")?;
    let top = fs::canonicalize(top_raw.trim()).unwrap_or_else(|_| PathBuf::from(top_raw.trim()));
    let name = top.file_name().and_then(|n| n.to_str()).unwrap_or("repo").to_string();
    let branch = run_git_read(&top, &["rev-parse", "--abbrev-ref", "HEAD"]).map(|s| s.trim().to_string()).unwrap_or_else(|| "HEAD".into());
    *active_store().lock().unwrap_or_else(|p| p.into_inner()) = Some(top.clone());
    Ok(Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)),
        ("activePath".into(), Json::Str(top.to_string_lossy().into_owned())),
        ("repoName".into(), Json::Str(name)), ("branch".into(), Json::Str(branch)),
    ]).to_json_string())
}

pub fn clear_active_repo() -> String {
    *active_store().lock().unwrap_or_else(|p| p.into_inner()) = None;
    Json::Obj(vec![("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("activePath".into(), Json::Str(String::new()))]).to_json_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shortens_and_expands_home_paths_cleanly() {
        let h = Path::new("/home/dev");
        assert_eq!(shorten_path(Path::new("/home/dev/Projects/app"), Some(h)), "~/Projects/app");
        assert_eq!(shorten_path(Path::new("/opt/app"), Some(h)), "/opt/app");
        assert_eq!(expand_user_path("\"~/Projects/app\"", Some(h)), PathBuf::from("/home/dev/Projects/app"));
        assert_eq!(expand_user_path("~", Some(h)), PathBuf::from("/home/dev"));
    }
}

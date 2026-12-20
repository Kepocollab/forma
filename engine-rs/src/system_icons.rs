//! Native OS app icon extraction (`/api/system/icon`) with strict key registry & bounded RAM cache.
//! macOS: `.app` -> `.icns` -> PNG 64x64 via `/usr/bin/sips`.
//! Windows: `.exe`/`.ico`/`.lnk` -> PNG 64x64 via PowerShell `System.Drawing.Icon`. Std only.

use std::collections::{HashMap, VecDeque};
use std::io::{self, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use crate::http;

const MAX_KEY_LEN: usize = 64;
const MAX_TARGETS: usize = 160;
const MAX_CACHED_PNGS: usize = 64;
const IGNORED_EXE_PREFIXES: [&str; 7] = ["unins", "uninstall", "update", "updater", "crash", "helper", "setup"];
#[cfg(any(target_os = "macos", target_os = "windows"))]
const MAX_ICON_BYTES: usize = 512 * 1024;
#[cfg(any(target_os = "macos", target_os = "windows"))]
const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n'];
#[cfg(any(target_os = "macos", target_os = "windows"))]
static TMP_COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[derive(Default)]
struct IconStore {
    targets: HashMap<String, PathBuf>,
    target_order: VecDeque<String>,
    cache: HashMap<String, Option<Vec<u8>>>,
    cache_order: VecDeque<String>,
}

impl IconStore {
    fn evict_target(&mut self) {
        if let Some(oldest) = self.target_order.pop_front() {
            self.targets.remove(&oldest);
            self.cache.remove(&oldest);
            self.cache_order.retain(|k| k != &oldest);
        }
    }
    fn insert_target(&mut self, key: String, path: PathBuf) {
        if let Some(existing) = self.targets.get(&key) {
            if existing != &path {
                self.targets.insert(key.clone(), path);
                self.cache.remove(&key);
                self.cache_order.retain(|k| k != &key);
            }
            return;
        }
        while self.targets.len() >= MAX_TARGETS && !self.target_order.is_empty() { self.evict_target(); }
        self.targets.insert(key.clone(), path);
        self.target_order.push_back(key);
    }
    fn insert_cache(&mut self, key: String, value: Option<Vec<u8>>) {
        if self.cache.contains_key(&key) { self.cache.insert(key, value); return; }
        while self.cache.len() >= MAX_CACHED_PNGS {
            if let Some(oldest) = self.cache_order.pop_front() { self.cache.remove(&oldest); } else { break; }
        }
        self.cache.insert(key.clone(), value);
        self.cache_order.push_back(key);
    }
}

fn store() -> &'static Mutex<IconStore> {
    static STORE: OnceLock<Mutex<IconStore>> = OnceLock::new();
    STORE.get_or_init(|| Mutex::new(IconStore::default()))
}

pub fn is_valid_icon_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= MAX_KEY_LEN
        && key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
}

fn normalize_icon_key(raw: &str) -> String {
    let (mut out, mut prev_dash) = (String::with_capacity(raw.len().min(MAX_KEY_LEN)), false);
    for ch in raw.trim().chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_lowercase() || lower.is_ascii_digit() || lower == '_' { out.push(lower); prev_dash = false; }
        else if !prev_dash && !out.is_empty() { out.push('-'); prev_dash = true; }
        if out.len() >= MAX_KEY_LEN { break; }
    }
    while out.ends_with('-') || out.ends_with('_') { out.pop(); }
    out
}

fn has_ext_ci(text: &str, ext_dot: &[u8]) -> bool {
    text.len() > ext_dot.len() && text.as_bytes()[text.len() - ext_dot.len()..].eq_ignore_ascii_case(ext_dot)
}

fn path_ext_in(path: &Path, allowed: &[&str]) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| allowed.iter().any(|a| e.eq_ignore_ascii_case(a)))
}

pub fn extract_macos_app_bundle(raw_comm: &str) -> Option<PathBuf> {
    let trimmed = raw_comm.trim();
    if trimmed.is_empty() { return None; }
    let mut end = 0usize;
    while let Some(rel) = trimmed[end..].find('/') {
        let seg_end = end + rel;
        if has_ext_ci(&trimmed[end..seg_end], b".app") { return Some(PathBuf::from(&trimmed[..seg_end])); }
        end = seg_end + 1;
    }
    has_ext_ci(&trimmed[end..], b".app").then(|| PathBuf::from(trimmed))
}

pub fn resolve_macos_app_path(raw_comm: &str, display_name: &str) -> Option<PathBuf> {
    if let Some(bundle) = extract_macos_app_bundle(raw_comm).filter(|p| p.is_dir()) { return Some(bundle); }
    let name = display_name.trim();
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains("..") { return None; }
    for base in ["/Applications", "/System/Applications", "/System/Applications/Utilities"] {
        let candidate = PathBuf::from(base).join(format!("{name}.app"));
        if candidate.is_dir() { return Some(candidate); }
    }
    if matches!(name, "macOS" | "WindowServer" | "Finder") {
        let finder = PathBuf::from("/System/Library/CoreServices/Finder.app");
        if finder.is_dir() { return Some(finder); }
    }
    None
}

pub fn find_windows_app_exe(dir: &Path, display_name: &str) -> Option<PathBuf> {
    let (needle, mut best_match, mut best_any) = (display_name.trim().to_ascii_lowercase(), None, None);
    scan_exe_dir(dir, 0, &needle, &mut best_match, &mut best_any);
    best_match.or(best_any).map(|(_, path)| path)
}

fn scan_exe_dir(dir: &Path, depth: usize, needle: &str, best_match: &mut Option<(u64, PathBuf)>, best_any: &mut Option<(u64, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let (path, Ok(meta)) = (entry.path(), entry.metadata()) else { continue };
        if meta.is_dir() { if depth < 2 { scan_exe_dir(&path, depth + 1, needle, best_match, best_any); } continue; }
        if !meta.is_file() || !path_ext_in(&path, &["exe"]) { continue; }
        let Some(fname) = path.file_name().and_then(|n| n.to_str()) else { continue };
        let lower = fname.to_ascii_lowercase();
        if IGNORED_EXE_PREFIXES.iter().any(|p| lower.starts_with(p)) { continue; }
        let size = meta.len();
        if best_any.as_ref().is_none_or(|(s, _)| size > *s) { *best_any = Some((size, path.clone())); }
        if !needle.is_empty() && lower.contains(needle) && best_match.as_ref().is_none_or(|(s, _)| size > *s) { *best_match = Some((size, path)); }
    }
}

fn is_valid_target(path: &Path) -> bool {
    if !path.exists() { return false; }
    if cfg!(test) { return true; }
    if cfg!(target_os = "macos") { path.is_dir() && path_ext_in(path, &["app"]) }
    else if cfg!(target_os = "windows") { path.is_file() && path_ext_in(path, &["exe", "ico", "lnk"]) }
    else { true }
}

pub fn register_icon_target(raw_key: &str, target_path: &Path) -> Option<String> {
    let key = normalize_icon_key(raw_key);
    if !is_valid_icon_key(&key) || !is_valid_target(target_path) { return None; }
    if let Ok(mut guard) = store().lock() { guard.insert_target(key.clone(), target_path.to_path_buf()); }
    Some(key)
}

fn parse_query_key(query: Option<&str>) -> Option<&str> {
    query?.split('&').find_map(|pair| pair.split_once('=').and_then(|(k, v)| (k == "key" && is_valid_icon_key(v)).then_some(v)))
}

pub fn handle_icon_request(stream: &mut TcpStream, query: Option<&str>, cors: Option<&str>) -> io::Result<()> {
    let Some(key) = parse_query_key(query) else { return http::write_json(stream, 400, r#"{"ok":false,"error":"invalid_key"}"#, cors); };
    let (target, cached) = {
        let Ok(guard) = store().lock() else { return http::write_json(stream, 500, r#"{"ok":false,"error":"store_unavailable"}"#, cors); };
        (guard.targets.get(key).cloned(), guard.cache.get(key).cloned())
    };
    let Some(target_path) = target else { return http::write_json(stream, 404, r#"{"ok":false,"error":"icon_not_found"}"#, cors); };
    let png = cached.unwrap_or_else(|| {
        let extracted = extract_platform_png(&target_path);
        if let Ok(mut guard) = store().lock() { guard.insert_cache(key.to_string(), extracted.clone()); }
        extracted
    });
    match png { Some(bytes) => write_png(stream, &bytes, cors), None => http::write_json(stream, 404, r#"{"ok":false,"error":"icon_not_found"}"#, cors) }
}

fn write_png(stream: &mut TcpStream, bytes: &[u8], cors_origin: Option<&str>) -> io::Result<()> {
    let mut head = format!("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nCache-Control: private, max-age=3600\r\nVary: Origin\r\n", bytes.len());
    if let Some(origin) = cors_origin.filter(|o| http::is_local_origin(o)) {
        head.push_str(&format!("Access-Control-Allow-Origin: {origin}\r\n"));
    }
    head.push_str("Connection: close\r\n\r\n");
    stream.write_all(head.as_bytes())?;
    stream.write_all(bytes)?;
    stream.flush()
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn make_tmp_png() -> PathBuf {
    let seq = TMP_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    std::env::temp_dir().join(format!("forma-icon-{}-{seq}.png", std::process::id()))
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn read_and_cleanup_png(tmp: &Path) -> Option<Vec<u8>> {
    let bytes = std::fs::read(tmp).ok();
    let _ = std::fs::remove_file(tmp);
    bytes.filter(|b| b.len() > PNG_SIGNATURE.len() && b.len() <= MAX_ICON_BYTES && b.starts_with(&PNG_SIGNATURE))
}

#[cfg(target_os = "macos")]
fn extract_platform_png(bundle: &Path) -> Option<Vec<u8>> {
    let tmp = make_tmp_png();
    if let Some(icns) = find_macos_icns(bundle) {
        let ok = std::process::Command::new("/usr/bin/sips").args(["-s", "format", "png", "-z", "64", "64"]).arg(&icns).arg("--out").arg(&tmp).output().is_ok_and(|o| o.status.success());
        if ok { if let Some(png) = read_and_cleanup_png(&tmp) { return Some(png); } }
        let _ = std::fs::remove_file(&tmp);
    }
    extract_macos_workspace_png(bundle, &tmp)
}

#[cfg(target_os = "macos")]
fn extract_macos_workspace_png(bundle: &Path, tmp: &Path) -> Option<Vec<u8>> {
    const JXA: &str = r#"ObjC.import("AppKit"); ObjC.import("Foundation"); const e = $.NSProcessInfo.processInfo.environment; const img = $.NSWorkspace.sharedWorkspace.iconForFile(ObjC.unwrap(e.objectForKey("FORMA_ICON_SRC"))); const rep = $.NSBitmapImageRep.imageRepWithData(img.TIFFRepresentation); rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $.NSDictionary.dictionary).writeToFileAtomically(ObjC.unwrap(e.objectForKey("FORMA_ICON_DST")), true);"#;
    let ok = std::process::Command::new("/usr/bin/osascript").args(["-l", "JavaScript", "-e", JXA]).env("FORMA_ICON_SRC", bundle).env("FORMA_ICON_DST", tmp).output().is_ok_and(|o| o.status.success());
    if !ok { let _ = std::fs::remove_file(tmp); return None; }
    let _ = std::process::Command::new("/usr/bin/sips").args(["-s", "format", "png", "-z", "64", "64"]).arg(tmp).arg("--out").arg(tmp).output();
    read_and_cleanup_png(tmp)
}

#[cfg(target_os = "macos")]
fn find_macos_icns(bundle: &Path) -> Option<PathBuf> {
    let resources = bundle.join("Contents").join("Resources");
    if !resources.is_dir() { return None; }
    let plist = bundle.join("Contents").join("Info");
    for key in ["CFBundleIconFile", "CFBundleIconName"] {
        let Ok(out) = std::process::Command::new("/usr/bin/defaults").arg("read").arg(&plist).arg(key).output() else { continue };
        if !out.status.success() { continue; }
        let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if raw.is_empty() || raw.contains('/') || raw.contains("..") { continue; }
        let path = resources.join(if has_ext_ci(&raw, b".icns") { raw } else { format!("{raw}.icns") });
        if path.is_file() { return Some(path); }
    }
    let preferred = ["appicon.icns", "app.icns", "icon.icns", "electron.icns"];
    let (mut fallback, mut best_rank) = (None, preferred.len());
    for entry in std::fs::read_dir(&resources).ok()?.flatten() {
        let path = entry.path();
        if !path.is_file() || !path_ext_in(&path, &["icns"]) { continue; }
        let lower = path.file_name().and_then(|n| n.to_str()).unwrap_or("").to_ascii_lowercase();
        if let Some(rank) = preferred.iter().position(|p| *p == lower) {
            if rank < best_rank { best_rank = rank; fallback = Some(path); }
        } else if fallback.is_none() { fallback = Some(path); }
    }
    fallback
}

#[cfg(target_os = "windows")]
fn extract_platform_png(target: &Path) -> Option<Vec<u8>> {
    const PS: &str = r#"Add-Type -AssemblyName System.Drawing; $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($env:FORMA_ICON_SRC); if ($null -eq $ico) { exit 1 }; $bmp = New-Object System.Drawing.Bitmap(64, 64, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb); $g = [System.Drawing.Graphics]::FromImage($bmp); $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic; $g.Clear([System.Drawing.Color]::Transparent); $g.DrawImage($ico.ToBitmap(), 0, 0, 64, 64); $bmp.Save($env:FORMA_ICON_DST, [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); $ico.Dispose()"#;
    let tmp = make_tmp_png();
    let mut cmd = std::process::Command::new("powershell");
    crate::process_util::hide_console(&mut cmd);
    let out = cmd.args(["-NoProfile", "-NonInteractive", "-Command", PS]).env("FORMA_ICON_SRC", target).env("FORMA_ICON_DST", &tmp).output().ok()?;
    if !out.status.success() { let _ = std::fs::remove_file(&tmp); return None; }
    read_and_cleanup_png(&tmp)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn extract_platform_png(_target: &Path) -> Option<Vec<u8>> { None }

#[cfg(test)]
#[path = "system_icons_tests.rs"]
mod tests;

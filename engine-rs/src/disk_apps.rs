//! Cross-platform application directory sizing (macOS Spotlight `mdls` + bounded Windows Program Files scan).

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
#[cfg(not(target_os = "windows"))]
use std::path::Path;
#[cfg(target_os = "macos")]
use std::process::Command;
use std::time::{Duration, Instant};

use super::{dir_size_bounded, DiskNode, BYTES_PER_GB};
use crate::system_brands::{brand_for_name, normalize_app_name};
use crate::system_parse::{round2, slug};

const WIN_SKIP_APP_DIRS: &[&str] = &[
    "common files", "uninstall information", "reference assemblies", "windowsapps",
    "modifiablewindowsapps", "windows nt", "windows defender", "windows mail",
    "windows media player", "windows photo viewer", "windows portable devices",
    "windows security", "windowspowershell", "internet explorer", "msbuild",
];

/// Fast macOS `/Applications/*.app` scan via Spotlight `mdls` (returns real total + top drillable apps in <600ms).
#[cfg(target_os = "macos")]
pub fn scan_applications() -> (f64, Vec<DiskNode>) {
    let Ok(rd) = fs::read_dir("/Applications") else { return (1.0, Vec::new()); };
    let app_paths: Vec<PathBuf> = rd.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "app")).collect();
    if app_paths.is_empty() { return (1.0, Vec::new()); }
    let mut args: Vec<String> = vec!["-raw".into(), "-name".into(), "kMDItemPhysicalSize".into()];
    for p in &app_paths { args.push(p.to_string_lossy().into_owned()); }
    if let Ok(out) = Command::new("mdls").args(&args).output() {
        if out.status.success() {
            let txt = String::from_utf8_lossy(&out.stdout);
            let mut sized: Vec<(String, f64, PathBuf)> = Vec::new();
            let mut total_bytes = 0u64;
            for (path, raw_val) in app_paths.iter().zip(txt.split('\0')) {
                if let Ok(bytes) = raw_val.trim().parse::<u64>() {
                    total_bytes = total_bytes.saturating_add(bytes);
                    let gb = round2(bytes as f64 / BYTES_PER_GB);
                    if gb >= 0.1 {
                        let name = normalize_app_name(&path.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
                        sized.push((name, gb, path.clone()));
                    }
                }
            }
            if total_bytes > 0 {
                sized.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
                let children = sized.into_iter().take(6).map(|(name, gb, app_path)| {
                    let id = format!("app-{}", slug(&name));
                    let icon_key = crate::system_icons::register_icon_target(&id, &app_path);
                    DiskNode {
                        id,
                        brand: brand_for_name(&name).into(),
                        name, tone: "forest".into(), gb, locked: false, purge_id: None, icon_key, children: Vec::new(),
                    }
                }).collect();
                return (round2(total_bytes as f64 / BYTES_PER_GB).max(0.5), children);
            }
        }
    }
    let (bytes, _) = dir_size_bounded(Path::new("/Applications"), Instant::now() + Duration::from_millis(220), 3);
    (round2(bytes as f64 / BYTES_PER_GB).max(1.0), Vec::new())
}

/// Bounded top-level application folder scan (used on Windows `Program Files` + `%LOCALAPPDATA%\Programs`).
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub fn scan_app_dirs_bounded(roots: &[PathBuf], budget_ms: u64, min_bytes: u64) -> (f64, Vec<DiskNode>) {
    let deadline = Instant::now() + Duration::from_millis(budget_ms);
    let existing: Vec<&PathBuf> = roots.iter().filter(|r| r.is_dir()).collect();
    let mut totals: HashMap<String, (String, u64, PathBuf, u64)> = HashMap::new();
    let mut total_bytes = 0u64;
    for (root_idx, root) in existing.iter().enumerate() {
        let now = Instant::now();
        if now >= deadline { break; }
        let rem_roots = (existing.len() - root_idx) as u32;
        let root_dl = now + deadline.saturating_duration_since(now) / rem_roots.max(1);
        let Ok(entries) = fs::read_dir(root) else { continue };
        for entry in entries.flatten() {
            if Instant::now() >= root_dl { break; }
            let Ok(meta) = entry.metadata() else { continue };
            if meta.file_type().is_symlink() || !meta.is_dir() { continue; }
            let raw_name = entry.file_name().to_string_lossy().into_owned();
            let lower = raw_name.to_ascii_lowercase();
            if WIN_SKIP_APP_DIRS.iter().any(|&skip| lower == skip) { continue; }
            let targets: Vec<(String, PathBuf)> = if lower == "google" || lower == "bravesoftware" || lower == "microsoft" {
                let subs: Vec<(String, PathBuf)> = fs::read_dir(entry.path()).ok().into_iter().flatten().flatten()
                    .filter(|e| e.metadata().map(|m| m.is_dir() && !m.file_type().is_symlink()).unwrap_or(false))
                    .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
                    .collect();
                if subs.is_empty() { vec![(raw_name, entry.path())] } else { subs }
            } else {
                vec![(raw_name, entry.path())]
            };
            for (cand_name, cand_path) in targets {
                if Instant::now() >= root_dl { break; }
                let per_dl = (Instant::now() + Duration::from_millis(24)).min(root_dl);
                let (bytes, _) = dir_size_bounded(&cand_path, per_dl, 3);
                total_bytes = total_bytes.saturating_add(bytes);
                if bytes >= min_bytes {
                    let display = normalize_app_name(&cand_name);
                    if display.is_empty() { continue; }
                    let key = display.to_ascii_lowercase();
                    let slot = totals.entry(key).or_insert_with(|| (display, 0, cand_path.clone(), 0));
                    slot.1 = slot.1.saturating_add(bytes);
                    if bytes >= slot.3 {
                        slot.2 = cand_path;
                        slot.3 = bytes;
                    }
                }
            }
        }
    }
    let mut ranked: Vec<(String, u64, PathBuf)> = totals.into_values().map(|(d, b, p, _)| (d, b, p)).collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1));
    let children = ranked.into_iter().take(6).map(|(name, bytes, app_dir)| {
        let id = format!("app-{}", slug(&name));
        let icon_key = crate::system_icons::find_windows_app_exe(&app_dir, &name)
            .and_then(|exe| crate::system_icons::register_icon_target(&id, &exe));
        DiskNode {
            id,
            brand: brand_for_name(&name).into(),
            name,
            tone: "forest".into(),
            gb: round2(bytes as f64 / BYTES_PER_GB).max(0.01),
            locked: false,
            purge_id: None,
            icon_key,
            children: Vec::new(),
        }
    }).collect();
    (round2(total_bytes as f64 / BYTES_PER_GB).max(1.0), children)
}

#[cfg(target_os = "windows")]
pub fn scan_applications() -> (f64, Vec<DiskNode>) {
    let pf = std::env::var_os("ProgramFiles").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("C:\\Program Files"));
    let pf86 = std::env::var_os("ProgramFiles(x86)").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("C:\\Program Files (x86)"));
    let mut roots = vec![pf, pf86];
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        roots.push(PathBuf::from(local).join("Programs"));
    }
    scan_app_dirs_bounded(&roots, 220, 50 * 1024 * 1024)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn scan_applications() -> (f64, Vec<DiskNode>) {
    let (bytes, _) = dir_size_bounded(Path::new("/usr/share"), Instant::now() + Duration::from_millis(220), 3);
    (round2(bytes as f64 / BYTES_PER_GB).max(1.0), Vec::new())
}

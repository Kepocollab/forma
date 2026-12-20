//! Bounded cross-platform disk scanner, fast macOS mdls app sizing, TCC detector & safe cache catalog.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::disk::is_safe_download_installer;
use crate::disk_scan_labels::{DirSpec, DiskLabels, DiskLang};
use crate::json::Json;
use crate::system_parse::round2;

#[path = "disk_apps.rs"]
mod disk_apps;
use disk_apps::scan_applications;
#[cfg(test)]
use disk_apps::scan_app_dirs_bounded;

const PER_DIR_MS: u64 = 130;
const CACHE_DIR_MS: u64 = 140;
const MAX_ENTRIES: usize = 14_000;
pub(super) const BYTES_PER_GB: f64 = 1024.0 * 1024.0 * 1024.0;

#[derive(Debug, Clone)]
pub struct DiskNode {
    pub id: String,
    pub name: String,
    pub brand: String,
    pub tone: String,
    pub gb: f64,
    pub locked: bool,
    pub purge_id: Option<String>,
    pub icon_key: Option<String>,
    pub children: Vec<DiskNode>,
}

#[derive(Debug, Clone)]
pub struct ReclaimItem {
    pub id: String,
    pub name: String,
    pub brand: String,
    pub display_path: String,
    pub gb: f64,
    pub action: &'static str, // "purge_cache" | "trash_file"
}

pub struct SafeTarget {
    pub id: &'static str,
    pub name: &'static str,
    pub brand: &'static str,
    pub rel_home: &'static str,
    pub display_path: &'static str,
}

#[cfg(target_os = "macos")]
pub const SAFE_CACHES: &[SafeTarget] = &[
    SafeTarget { id: "xcode-dd", name: "Xcode DerivedData", brand: "xcode", rel_home: "Library/Developer/Xcode/DerivedData", display_path: "~/Library/Developer/Xcode/DerivedData" },
    SafeTarget { id: "brew-cache", name: "Homebrew cache", brand: "brew", rel_home: "Library/Caches/Homebrew", display_path: "~/Library/Caches/Homebrew" },
    SafeTarget { id: "cargo-cache", name: "Rust .cargo cache", brand: "rust", rel_home: ".cargo/registry/cache", display_path: "~/.cargo/registry/cache" },
    SafeTarget { id: "npm-cache", name: "npm _cacache", brand: "node", rel_home: ".npm/_cacache", display_path: "~/.npm/_cacache" },
    SafeTarget { id: "pnpm-store", name: "pnpm store", brand: "node", rel_home: "Library/pnpm/store", display_path: "~/Library/pnpm/store" },
    SafeTarget { id: "bun-cache", name: "Bun cache", brand: "node", rel_home: ".bun/install/cache", display_path: "~/.bun/install/cache" },
    SafeTarget { id: "pip-cache", name: "pip cache", brand: "dev", rel_home: "Library/Caches/pip", display_path: "~/Library/Caches/pip" },
    SafeTarget { id: "uv-cache", name: "uv cache", brand: "dev", rel_home: ".cache/uv", display_path: "~/.cache/uv" },
];

#[cfg(target_os = "windows")]
pub const SAFE_CACHES: &[SafeTarget] = &[
    SafeTarget { id: "win-temp", name: "Windows Temp", brand: "windows", rel_home: "AppData\\Local\\Temp", display_path: "%LOCALAPPDATA%\\Temp" },
    SafeTarget { id: "npm-cache", name: "npm cache", brand: "node", rel_home: "AppData\\Local\\npm-cache", display_path: "%LOCALAPPDATA%\\npm-cache" },
    SafeTarget { id: "cargo-cache", name: "Rust .cargo cache", brand: "rust", rel_home: ".cargo\\registry\\cache", display_path: "~\\.cargo\\registry\\cache" },
    SafeTarget { id: "nuget-cache", name: "NuGet cache", brand: "dev", rel_home: ".nuget\\packages", display_path: "~\\.nuget\\packages" },
    SafeTarget { id: "pip-cache", name: "pip cache", brand: "dev", rel_home: "AppData\\Local\\pip\\cache", display_path: "%LOCALAPPDATA%\\pip\\cache" },
    SafeTarget { id: "uv-cache", name: "uv cache", brand: "dev", rel_home: "AppData\\Local\\uv\\cache", display_path: "%LOCALAPPDATA%\\uv\\cache" },
];

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub const SAFE_CACHES: &[SafeTarget] = &[
    SafeTarget { id: "cargo-cache", name: "Rust .cargo cache", brand: "rust", rel_home: ".cargo/registry/cache", display_path: "~/.cargo/registry/cache" },
    SafeTarget { id: "npm-cache", name: "npm _cacache", brand: "node", rel_home: ".npm/_cacache", display_path: "~/.npm/_cacache" },
];

pub fn user_home() -> Option<PathBuf> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from)
}

pub fn dir_size_bounded(root: &Path, deadline: Instant, max_depth: usize) -> (u64, bool) {
    let mut total = 0u64;
    let mut count = 0usize;
    let mut locked = false;
    walk(root, 0, max_depth, deadline, &mut total, &mut count, &mut locked);
    (total, locked)
}

fn walk(path: &Path, depth: usize, max_depth: usize, deadline: Instant, total: &mut u64, count: &mut usize, locked: &mut bool) {
    if depth > max_depth || *count >= MAX_ENTRIES || Instant::now() >= deadline { return; }
    let entries = match fs::read_dir(path) {
        Ok(rd) => rd,
        Err(e) if e.kind() == ErrorKind::PermissionDenied => { *locked = true; return; }
        Err(_) => return,
    };
    for entry in entries.flatten() {
        *count += 1;
        if *count >= MAX_ENTRIES || Instant::now() >= deadline { break; }
        let Ok(meta) = entry.metadata() else { continue };
        if meta.file_type().is_symlink() { continue; }
        if meta.is_file() { *total = total.saturating_add(meta.len()); }
        else if meta.is_dir() && depth < max_depth { walk(&entry.path(), depth + 1, max_depth, deadline, total, count, locked); }
    }
}

pub fn parse_df_kp(output: &str) -> Option<(f64, f64, f64)> {
    let line = output.lines().nth(1)?;
    let cols: Vec<&str> = line.split_whitespace().collect();
    if cols.len() < 4 { return None; }
    let total_k = cols[1].parse::<f64>().ok()?;
    let avail_k = cols[3].parse::<f64>().ok()?;
    let used_k = (total_k - avail_k).max(0.0);
    let kb_per_gb = 1024.0 * 1024.0;
    Some((round2(total_k / kb_per_gb), round2(used_k / kb_per_gb), round2(avail_k / kb_per_gb)))
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn parse_win_disk_json(raw: &str) -> Option<(String, f64, f64, f64)> {
    let doc = Json::parse(raw.trim().trim_start_matches('\u{feff}')).ok()?;
    let vol = doc.get("volume").and_then(Json::as_str).unwrap_or("Local Disk (C:)").to_string();
    let total = round2(doc.get("totalGb").and_then(Json::as_f64)?);
    if !total.is_finite() || total <= 0.0 { return None; }
    let free = round2(doc.get("freeGb").and_then(Json::as_f64)?.clamp(0.0, total));
    Some((vol, total, round2((total - free).max(0.0)), free))
}

fn scan_group(home: &Path, specs: &[DirSpec], tone: &str, tcc: &mut bool) -> (f64, Vec<DiskNode>) {
    let mut children = Vec::new();
    let mut total = 0.0f64;
    for &(sub, label, brand) in specs {
        let p = home.join(sub);
        if !p.exists() { continue; }
        let (b, locked) = dir_size_bounded(&p, Instant::now() + Duration::from_millis(PER_DIR_MS), 4);
        *tcc |= locked;
        let gb = round2(b as f64 / BYTES_PER_GB);
        if gb >= 0.08 {
            total += gb;
            children.push(DiskNode {
                id: format!("dir-{}", sub.to_ascii_lowercase()),
                name: label.into(), brand: brand.into(), tone: tone.into(),
                gb, locked, purge_id: None, icon_key: None, children: Vec::new(),
            });
        }
    }
    (round2(total), children)
}

pub(crate) struct TopBuckets {
    pub media: (f64, Vec<DiskNode>), pub docs: (f64, Vec<DiskNode>), pub apps: (f64, Vec<DiskNode>),
    pub caches: (f64, Vec<DiskNode>), pub downloads: (f64, Vec<DiskNode>, bool), pub mail_locked: bool, pub used_gb: f64,
}

pub(crate) fn assemble_top_nodes(b: TopBuckets, labels: &DiskLabels) -> Vec<DiskNode> {
    let mut top = Vec::new();
    if b.media.0 >= 0.1 { top.push(DiskNode { id: "media".into(), name: labels.media.into(), brand: "media".into(), tone: "steel".into(), gb: b.media.0, locked: false, purge_id: None, icon_key: None, children: b.media.1 }); }
    if b.docs.0 >= 0.1 { top.push(DiskNode { id: "docs".into(), name: labels.docs.into(), brand: "docs".into(), tone: "steel".into(), gb: b.docs.0, locked: false, purge_id: None, icon_key: None, children: b.docs.1 }); }
    top.push(DiskNode { id: "apps".into(), name: labels.apps.into(), brand: "apps".into(), tone: "forest".into(), gb: b.apps.0, locked: false, purge_id: None, icon_key: None, children: b.apps.1 });
    if b.caches.0 >= 0.02 { top.push(DiskNode { id: "caches".into(), name: labels.caches.into(), brand: "dev".into(), tone: "amber".into(), gb: round2(b.caches.0), locked: false, purge_id: None, icon_key: None, children: b.caches.1 }); }
    if b.downloads.0 >= 0.05 { top.push(DiskNode { id: "downloads".into(), name: labels.downloads.into(), brand: "downloads".into(), tone: "terra".into(), gb: b.downloads.0, locked: b.downloads.2, purge_id: None, icon_key: None, children: b.downloads.1 }); }
    let remainder = round2((b.used_gb - top.iter().map(|n| n.gb).sum::<f64>()).max(0.5));
    let sys_brand = if cfg!(target_os = "macos") { "macos" } else { "windows" };
    top.push(DiskNode { id: "system".into(), name: labels.system_label().into(), brand: sys_brand.into(), tone: "ink".into(), gb: remainder, locked: b.mail_locked, purge_id: None, icon_key: None, children: Vec::new() });
    top.sort_by(|x, y| y.gb.partial_cmp(&x.gb).unwrap_or(std::cmp::Ordering::Equal));
    top
}

pub fn build_disk_tree(home: &Path, volume_name: &str, used_gb: f64, lang: DiskLang) -> (DiskNode, Vec<ReclaimItem>, bool) {
    let labels = lang.labels();
    let mut tcc_locked = false;
    let mut reclaim: Vec<ReclaimItem> = Vec::new();

    // 1. Safe dev caches (dedicated bounded budget per cache, depth 6 for _cacache/DerivedData)
    let mut cache_children = Vec::new();
    let mut cache_total = 0.0f64;
    for target in SAFE_CACHES {
        let full = home.join(target.rel_home);
        if !full.exists() { continue; }
        let (bytes, locked) = dir_size_bounded(&full, Instant::now() + Duration::from_millis(CACHE_DIR_MS), 6);
        tcc_locked |= locked;
        let gb = round2(bytes as f64 / BYTES_PER_GB);
        if gb >= 0.02 {
            cache_total += gb;
            cache_children.push(DiskNode {
                id: target.id.to_string(), name: target.name.to_string(), brand: target.brand.to_string(),
                tone: "amber".into(), gb, locked: false, purge_id: Some(target.id.to_string()), icon_key: None, children: Vec::new(),
            });
            reclaim.push(ReclaimItem {
                id: target.id.to_string(), name: target.name.to_string(), brand: target.brand.to_string(),
                display_path: target.display_path.to_string(), gb, action: "purge_cache",
            });
        }
    }

    // 2. Downloads + strictly allowlisted large installers (.dmg/.pkg/.zip/.iso/.msi ONLY get purge_id!)
    let dl_path = home.join("Downloads");
    let (dl_bytes, dl_locked) = dir_size_bounded(&dl_path, Instant::now() + Duration::from_millis(PER_DIR_MS), 3);
    tcc_locked |= dl_locked;
    let dl_gb = round2(dl_bytes as f64 / BYTES_PER_GB);
    let mut dl_children = Vec::new();
    if let Ok(entries) = fs::read_dir(&dl_path) {
        let mut big: Vec<(String, u64)> = entries.flatten().filter_map(|e| {
            let m = e.metadata().ok()?;
            if !m.is_file() || m.len() < 40 * 1024 * 1024 { return None; }
            Some((e.file_name().to_string_lossy().into_owned(), m.len()))
        }).collect();
        big.sort_by(|a, b| b.1.cmp(&a.1));
        for (fname, sz) in big.into_iter().take(4) {
            let gb = round2(sz as f64 / BYTES_PER_GB);
            let safe = is_safe_download_installer(&fname);
            let ext = fname.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
            let brand = match ext.as_str() { "dmg" | "pkg" | "iso" | "msi" => "dmg", "zip" | "tar" | "gz" => "zip", _ => "downloads" };
            let rid = format!("dl:{fname}");
            dl_children.push(DiskNode {
                id: rid.clone(), name: fname.clone(), brand: brand.into(), tone: "terra".into(),
                gb, locked: false, purge_id: if safe { Some(rid.clone()) } else { None }, icon_key: None, children: Vec::new(),
            });
            if safe {
                let dl_disp = if cfg!(target_os = "windows") { r"~\Downloads" } else { "~/Downloads" };
                reclaim.push(ReclaimItem { id: rid, name: fname, brand: brand.into(), display_path: dl_disp.to_string(), gb, action: "trash_file" });
            }
        }
    }

    // 3. Separate Media vs Desktop/Documents + real Applications scan + macOS TCC probe
    let (media_gb, media_kids) = scan_group(home, labels.media_specs, "steel", &mut tcc_locked);
    let (docs_gb, docs_kids) = scan_group(home, labels.docs_specs, "steel", &mut tcc_locked);
    let (app_gb, app_kids) = scan_applications();

    #[cfg(target_os = "macos")]
    let mail_locked = fs::read_dir(home.join("Library/Mail")).err().is_some_and(|e| e.kind() == ErrorKind::PermissionDenied);
    #[cfg(not(target_os = "macos"))]
    let mail_locked = false;
    tcc_locked |= mail_locked;

    let buckets = TopBuckets { media: (media_gb, media_kids), docs: (docs_gb, docs_kids), apps: (app_gb, app_kids), caches: (cache_total, cache_children), downloads: (dl_gb, dl_children, dl_locked), mail_locked, used_gb };
    let top = assemble_top_nodes(buckets, labels);
    reclaim.sort_by(|a, b| b.gb.partial_cmp(&a.gb).unwrap_or(std::cmp::Ordering::Equal));
    reclaim.truncate(6);
    let root = DiskNode { id: "root".into(), name: volume_name.to_string(), brand: "ssd".into(), tone: "ink".into(), gb: round2(used_gb), locked: false, purge_id: None, icon_key: None, children: top };
    (root, reclaim, tcc_locked)
}

#[cfg(test)]
#[path = "disk_scan_tests.rs"]
mod tests;

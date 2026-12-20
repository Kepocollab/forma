//! Cross-platform disk status (`/api/system/disk`) and strictly allowlisted safe purge (`/api/system/disk/purge`).

use std::fs;
use std::io;
use std::net::TcpStream;
use std::path::Path;
use std::process::Command;

use crate::disk_scan::{build_disk_tree, dir_size_bounded, user_home, DiskNode, ReclaimItem, SAFE_CACHES};
#[cfg(target_os = "macos")]
use crate::disk_scan::parse_df_kp;
#[cfg(target_os = "windows")]
use crate::disk_scan::parse_win_disk_json;
use crate::disk_scan_labels::DiskLang;
use crate::http;
use crate::json::Json;
#[cfg(target_os = "windows")]
use crate::process_util::hide_console;
use crate::system_parse::round2;

pub fn handle_disk_status(stream: &mut TcpStream, cors: Option<&str>) -> io::Result<()> { handle_disk_status_with_query(stream, None, cors) }

pub fn handle_disk_status_with_query(stream: &mut TcpStream, query: Option<&str>, cors: Option<&str>) -> io::Result<()> {
    let Some(home) = user_home() else { return http::write_json(stream, 500, r#"{"ok":false,"error":"no_home"}"#, cors); };
    let lang = DiskLang::from_query(query);
    let (os, volume, total_gb, used_gb, free_gb) = volume_stats();
    let used_pct = ((used_gb / total_gb.max(0.1)) * 100.0).round().clamp(0.0, 100.0) as u32;
    let (root, reclaim, tcc_locked) = build_disk_tree(&home, &volume, used_gb, lang);
    let payload = Json::Obj(vec![
        ("ok".into(), Json::Bool(true)),
        ("os".into(), Json::Str(os.to_string())),
        ("volume".into(), Json::Str(volume)),
        ("totalGb".into(), Json::Num(total_gb)),
        ("usedGb".into(), Json::Num(used_gb)),
        ("freeGb".into(), Json::Num(free_gb)),
        ("usedPct".into(), Json::Num(used_pct as f64)),
        ("tccLocked".into(), Json::Bool(tcc_locked)),
        ("root".into(), node_to_json(&root)),
        ("reclaimable".into(), Json::Arr(reclaim.iter().map(reclaim_to_json).collect())),
    ]);
    http::write_json(stream, 200, &payload.to_json_string(), cors)
}

pub fn handle_disk_purge(stream: &mut TcpStream, body: &str, cors: Option<&str>) -> io::Result<()> {
    let Ok(doc) = Json::parse(body) else {
        return http::write_json(stream, 400, r#"{"ok":false,"error":"invalid_json"}"#, cors);
    };
    let Some(home) = user_home() else {
        return http::write_json(stream, 500, r#"{"ok":false,"error":"no_home"}"#, cors);
    };
    let mut ids: Vec<String> = Vec::new();
    if let Some(id) = doc.get("id").and_then(Json::as_str) {
        ids.push(id.to_string());
    }
    if let Some(Json::Arr(arr)) = doc.get("ids") {
        for item in arr {
            if let Some(id) = item.as_str() {
                ids.push(id.to_string());
            }
        }
    }
    if ids.is_empty() || ids.len() > 12 {
        return http::write_json(stream, 400, r#"{"ok":false,"error":"invalid_ids"}"#, cors);
    }

    // Pass 1: validate every target ID before mutating anything (zero partial purge on 403).
    for id in &ids {
        if !is_allowed_purge_id(id) {
            return http::write_json(stream, 403, r#"{"ok":false,"error":"path_not_allowed"}"#, cors);
        }
    }
    let mut freed_bytes = 0u64;
    let mut purged = Vec::new();
    for id in ids {
        match purge_one(&home, &id) {
            Ok(bytes) => {
                freed_bytes = freed_bytes.saturating_add(bytes);
                purged.push(Json::Str(id));
            }
            Err(code) if code == "path_not_allowed" => {
                return http::write_json(stream, 403, r#"{"ok":false,"error":"path_not_allowed"}"#, cors);
            }
            Err(_) => {}
        }
    }
    let resp = Json::Obj(vec![
        ("ok".into(), Json::Bool(true)),
        ("purged".into(), Json::Arr(purged)),
        ("freedGb".into(), Json::Num(round2(freed_bytes as f64 / (1024.0 * 1024.0 * 1024.0)))),
    ]);
    http::write_json(stream, 200, &resp.to_json_string(), cors)
}

/// Validate and purge ONLY allowlisted dev cache contents or move safe Downloads installers to Trash.
pub fn purge_one(home: &Path, id: &str) -> Result<u64, &'static str> {
    if let Some(target) = SAFE_CACHES.iter().find(|t| t.id == id) {
        let dir = home.join(target.rel_home);
        if !dir.exists() { return Ok(0); }
        let canon_home = fs::canonicalize(home).map_err(|_| "path_not_allowed")?;
        let canon_dir = fs::canonicalize(&dir).map_err(|_| "path_not_allowed")?;
        if !canon_dir.starts_with(&canon_home) || canon_dir == canon_home {
            return Err("path_not_allowed");
        }
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(600);
        let (before, _) = dir_size_bounded(&canon_dir, deadline, 4);
        clear_dir_contents(&canon_dir);
        return Ok(before);
    }
    if let Some(fname) = id.strip_prefix("dl:") {
        if !is_safe_download_installer(fname) {
            return Err("path_not_allowed");
        }
        let dl_dir = fs::canonicalize(home.join("Downloads")).map_err(|_| "path_not_allowed")?;
        let file = fs::canonicalize(dl_dir.join(fname)).map_err(|_| "not_found")?;
        if !file.starts_with(&dl_dir) || !file.is_file() {
            return Err("path_not_allowed");
        }
        let sz = fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
        if move_to_trash(home, &file, fname) {
            return Ok(sz);
        }
        return Err("trash_failed");
    }
    Err("path_not_allowed")
}

pub fn is_allowed_purge_id(id: &str) -> bool {
    if SAFE_CACHES.iter().any(|t| t.id == id) {
        return true;
    }
    id.strip_prefix("dl:").is_some_and(is_safe_download_installer)
}

pub fn is_safe_download_installer(fname: &str) -> bool {
    if fname.is_empty() || fname.contains('/') || fname.contains('\\') || fname.contains("..") {
        return false;
    }
    let ext = fname.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(ext.as_str(), "dmg" | "pkg" | "iso" | "zip" | "msi")
}

fn clear_dir_contents(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_symlink() || p.is_file() {
            let _ = fs::remove_file(&p);
        } else if p.is_dir() {
            let _ = fs::remove_dir_all(&p);
        }
    }
}

fn move_to_trash(home: &Path, file: &Path, fname: &str) -> bool {
    #[cfg(target_os = "macos")]
    {
        let trash = home.join(".Trash");
        let mut dest = trash.join(fname);
        if dest.exists() {
            let ts = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            dest = trash.join(format!("{ts}-{fname}"));
        }
        fs::rename(file, dest).is_ok()
    }
    #[cfg(target_os = "windows")]
    {
        let _ = (home, fname);
        let escaped = file.to_string_lossy().replace('\'', "''");
        let script = format!(
            "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('{escaped}', 'OnlyErrorDialogs', 'SendToRecycleBin')"
        );
        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", &script]);
        hide_console(&mut cmd);
        cmd.status().map(|s| s.success()).unwrap_or(false)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (home, file, fname);
        false
    }
}

fn volume_stats() -> (&'static str, String, f64, f64, f64) {
    #[cfg(target_os = "macos")]
    {
        let target = if Path::new("/System/Volumes/Data").exists() { "/System/Volumes/Data" } else { "/" };
        let mut cmd = Command::new("df");
        cmd.args(["-kP", target]);
        let (total, used, free) = cmd
            .output()
            .ok()
            .filter(|o| o.status.success())
            .and_then(|o| parse_df_kp(&String::from_utf8_lossy(&o.stdout)))
            .unwrap_or((500.0, 320.0, 180.0));
        let vol = fs::read_dir("/Volumes")
            .ok()
            .and_then(|rd| {
                rd.flatten().find_map(|e| {
                    fs::read_link(e.path()).ok().filter(|t| t == Path::new("/")).map(|_| e.file_name().to_string_lossy().into_owned())
                })
            })
            .unwrap_or_else(|| "Macintosh HD".to_string());
        ("macos", vol, total, used, free)
    }
    #[cfg(target_os = "windows")]
    {
        let script = r#"[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; $drv = if ($env:SystemDrive) { $env:SystemDrive } else { 'C:' }; $d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$drv'"; $vol = if ($d -and $d.VolumeName) { "$($d.VolumeName) ($drv)" } else { "Local Disk ($drv)" }; $tot = if ($d -and $d.Size) { [math]::Round([double]$d.Size/1GB,2) } else { 0 }; $free = if ($d -and $d.FreeSpace) { [math]::Round([double]$d.FreeSpace/1GB,2) } else { 0 }; [pscustomobject]@{ volume = $vol; totalGb = $tot; freeGb = $free } | ConvertTo-Json -Compress"#;
        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", script]);
        hide_console(&mut cmd);
        let parsed = cmd.output().ok().filter(|o| o.status.success())
            .and_then(|o| parse_win_disk_json(&String::from_utf8_lossy(&o.stdout)));
        let (vol, total, used, free) = parsed.unwrap_or(("Local Disk (C:)".into(), 512.0, 320.0, 192.0));
        ("windows", vol, total, used, free)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        ("linux", "Root (/)".into(), 512.0, 260.0, 252.0)
    }
}

fn node_to_json(n: &DiskNode) -> Json {
    let mut fields = vec![
        ("id".into(), Json::Str(n.id.clone())),
        ("name".into(), Json::Str(n.name.clone())),
        ("brand".into(), Json::Str(n.brand.clone())),
        ("tone".into(), Json::Str(n.tone.clone())),
        ("gb".into(), Json::Num(n.gb)),
        ("locked".into(), Json::Bool(n.locked)),
    ];
    if let Some(pid) = &n.purge_id {
        fields.push(("purgeId".into(), Json::Str(pid.clone())));
    }
    if let Some(key) = &n.icon_key {
        fields.push(("iconKey".into(), Json::Str(key.clone())));
    }
    if !n.children.is_empty() {
        fields.push(("children".into(), Json::Arr(n.children.iter().map(node_to_json).collect())));
    }
    Json::Obj(fields)
}

fn reclaim_to_json(r: &ReclaimItem) -> Json {
    Json::Obj(vec![
        ("id".into(), Json::Str(r.id.clone())),
        ("name".into(), Json::Str(r.name.clone())),
        ("brand".into(), Json::Str(r.brand.clone())),
        ("path".into(), Json::Str(r.display_path.clone())),
        ("gb".into(), Json::Num(r.gb)),
        ("action".into(), Json::Str(r.action.to_string())),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::disk_scan::{assemble_top_nodes, TopBuckets};

    #[test]
    fn rejects_path_traversal_and_unsafe_purge_ids() {
        assert!(!is_safe_download_installer("../secret.dmg"));
        assert!(!is_safe_download_installer("sub/file.dmg"));
        assert!(!is_safe_download_installer("document.pdf"));
        assert!(is_safe_download_installer("Xcode_16.dmg"));
        let fake_home = std::path::PathBuf::from("/tmp");
        assert_eq!(purge_one(&fake_home, "../../etc/passwd"), Err("path_not_allowed"));
        assert_eq!(purge_one(&fake_home, "dl:../foo.dmg"), Err("path_not_allowed"));
    }

    #[test]
    fn localizes_disk_tree_top_labels_for_fr_and_en() {
        let mk = |q: Option<&str>| assemble_top_nodes(
            TopBuckets { media: (40.0, vec![]), docs: (15.0, vec![]), apps: (30.0, vec![]), caches: (8.0, vec![]), downloads: (5.0, vec![], false), mail_locked: false, used_gb: 120.0 },
            DiskLang::from_query(q).labels(),
        ).into_iter().map(|n| (n.id, n.name)).collect::<Vec<_>>();
        let (en, fr) = (mk(Some("lang=en")), mk(Some("lang=fr")));
        assert_eq!(mk(None), en);
        let check = |got: &[(String, String)], exp: [(&str, &str); 6]| {
            for (id, label) in exp { assert!(got.contains(&(id.to_string(), label.to_string())), "missing {id}={label}"); }
        };
        check(&en, [("media", "Media"), ("docs", "Desktop & Docs"), ("apps", "Applications"), ("caches", "Dev Caches"), ("downloads", "Downloads"), ("system", DiskLang::En.labels().system_label())]);
        check(&fr, [("media", "Médias"), ("docs", "Bureau & Docs"), ("apps", "Applications"), ("caches", "Caches Dev"), ("downloads", "Téléchargements"), ("system", DiskLang::Fr.labels().system_label())]);
    }
}

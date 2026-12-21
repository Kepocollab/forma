//! Diagnostics + native reveal cover: PNG snapshots of our own webviews (no Screen Recording
//! permission needed) and the main-app snapshot handed to the overlay before it hides main.

use std::path::{Component, Path, PathBuf};
use serde_json::{json, Value};

#[cfg(target_os = "macos")]
#[path = "snapshot_mac.rs"]
mod mac;
#[cfg(target_os = "macos")]
pub use mac::capture_image;

#[cfg(not(target_os = "macos"))]
pub async fn capture_image(_app: &tauri::AppHandle, _label: &str, _timeout_ms: u64, _file_type: usize) -> Result<Vec<u8>, String> {
    Err("snapshot is macOS-only".to_string())
}

/// Validates a diagnostics snapshot output path: flat `forma-live-*.png` directly inside `temp_dir()`.
pub fn validate_snapshot_path(raw: &str) -> Result<PathBuf, String> {
    const PREFIX: &str = "forma-live-";
    const SUFFIX: &str = ".png";
    if raw.is_empty() || raw.bytes().any(|b| b == 0) || raw.ends_with('/') || raw.ends_with('\\') {
        return Err("invalid_snapshot_path".into());
    }
    let path = Path::new(raw);
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("invalid_snapshot_path".into());
    }
    let file_name = path.file_name().and_then(|s| s.to_str()).ok_or("invalid_snapshot_name")?;
    let name_ok = !file_name.contains(['/', '\\'])
        && file_name.starts_with(PREFIX)
        && file_name.ends_with(SUFFIX)
        && file_name.len() > PREFIX.len() + SUFFIX.len()
        && file_name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'));
    if !name_ok { return Err("invalid_snapshot_name".into()); }
    let parent = path.parent().filter(|p| !p.as_os_str().is_empty()).ok_or("invalid_snapshot_dir")?;
    let canon_parent = std::fs::canonicalize(parent).map_err(|_| "invalid_snapshot_dir")?;
    let canon_temp = std::fs::canonicalize(std::env::temp_dir()).map_err(|_| "invalid_snapshot_dir")?;
    if canon_parent != canon_temp { return Err("snapshot_outside_temp".into()); }
    Ok(canon_parent.join(file_name))
}

/// Diagnostics only: captures the overlay webview into a validated temp PNG file.
pub async fn snapshot(app: &tauri::AppHandle, path: String) -> Result<(), String> {
    if std::env::var("FORMA_LIVE_SNAPSHOTS").as_deref() != Ok("1") {
        return Err("diag_snapshot_disabled".into());
    }
    let target = validate_snapshot_path(&path)?;
    let bytes = capture_image(app, crate::overlay::OVERLAY_LABEL, 4000, 4).await?;
    std::fs::write(&target, bytes).map_err(|e| e.to_string())
}

/// Snapshot of the real app window + its rect in overlay CSS pixels (top-left origin).
#[derive(Clone)]
pub struct Cover {
    pub png: Vec<u8>, pub mime: &'static str,
    pub x: f64, pub y: f64, pub w: f64, pub h: f64,
    pub trait_x: Option<f64>, pub trait_y: Option<f64>,
}

impl Cover {
    pub fn to_json(&self) -> Value {
        let mut out = json!({ "png": base64_encode(&self.png), "mime": self.mime, "x": self.x, "y": self.y, "w": self.w, "h": self.h });
        if let (Some(tx), Some(ty), Some(map)) = (self.trait_x, self.trait_y, out.as_object_mut()) {
            map.insert("traitX".into(), json!(tx));
            map.insert("traitY".into(), json!(ty));
        }
        out
    }
}

/// Captures `main` while it is still visible as fast JPEG (`3`) and maps its rect into overlay CSS px.
pub async fn capture_main_cover(app: &tauri::AppHandle) -> Option<Cover> {
    use tauri::Manager;
    let main = app.get_webview_window(crate::overlay::MAIN_LABEL)?;
    if main.is_visible().ok() == Some(false) { eprintln!("[snapshot] main hidden"); return None; }
    let bytes = match capture_image(app, crate::overlay::MAIN_LABEL, 2000, 3).await {
        Ok(bytes) if !bytes.is_empty() => bytes,
        Ok(_) => { eprintln!("[snapshot] empty main image"); return None; }
        Err(err) => { eprintln!("[snapshot] main image error: {err}"); return None; }
    };
    let app_rect = app.clone();
    let (x, y, w, h) = tauri::async_runtime::spawn_blocking(move || cover_rect(&app_rect)).await.ok().flatten()?;
    Some(Cover { png: bytes, mime: "image/jpeg", x, y, w, h, trait_x: None, trait_y: None })
}

fn compute_cover_rect(
    pos: (i32, i32), size: (u32, u32), origin: (i32, i32),
    overlay_scale: f64, main_scale: f64, physical_space: bool,
) -> Option<(f64, f64, f64, f64)> {
    if !overlay_scale.is_finite() || overlay_scale <= 0.0
        || !main_scale.is_finite() || main_scale <= 0.0
        || size.0 < 8 || size.1 < 8 { return None; }
    let (x, y, w, h) = if physical_space {
        ((pos.0 as f64 - origin.0 as f64) / overlay_scale, (pos.1 as f64 - origin.1 as f64) / overlay_scale,
         size.0 as f64 / overlay_scale, size.1 as f64 / overlay_scale)
    } else {
        (pos.0 as f64 / main_scale - origin.0 as f64 / overlay_scale, pos.1 as f64 / main_scale - origin.1 as f64 / overlay_scale,
         size.0 as f64 / main_scale, size.1 as f64 / main_scale)
    };
    (w >= 8.0 && h >= 8.0 && [x, y, w, h].iter().all(|v| v.is_finite())).then_some((x, y, w, h))
}

/// Atomically reads `main` content bounds + cached `overlay` viewport on the main thread (zero off-main AppKit calls).
fn cover_rect(app: &tauri::AppHandle) -> Option<(f64, f64, f64, f64)> {
    use std::time::Duration;
    use tauri::Manager;
    let (tx, rx) = std::sync::mpsc::sync_channel::<Option<(f64, f64, f64, f64)>>(1);
    let app_m = app.clone();
    if app.run_on_main_thread(move || {
        let computed = (|| {
            let main = app_m.get_webview_window(crate::overlay::MAIN_LABEL)?;
            let overlay = app_m.get_webview_window(crate::overlay::OVERLAY_LABEL)?;
            let state = app_m.try_state::<crate::OverlayState>()?;
            let v = state.hit.viewport().or_else(|| {
                crate::windows::cache_geometry_on_main(&app_m, &overlay);
                state.hit.viewport()
            })?;
            let (pos, size) = (main.inner_position().ok()?, main.inner_size().ok()?);
            let main_scale = main.scale_factor().ok().filter(|s| *s > 0.0)?;
            let rect = compute_cover_rect(
                (pos.x, pos.y), (size.width, size.height), (v.x.round() as i32, v.y.round() as i32),
                v.scale, main_scale, cfg!(not(target_os = "macos")),
            );
            if rect.is_none() { eprintln!("[snapshot] bad rect for main {}x{}", size.width, size.height); }
            rect
        })();
        let _ = tx.send(computed);
    }).is_err() {
        return None;
    }
    rx.recv_timeout(Duration::from_millis(120)).ok().flatten()
}

/// Waits briefly for the in-flight capture (`seq`) and returns its cover JSON for the overlay.
pub fn read_cover(app: &tauri::AppHandle, seq: Option<u64>) -> Option<Value> {
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};
    use tauri::Manager;

    let state = app.try_state::<crate::OverlayState>()?;
    let current = state.enter_seq.load(Ordering::SeqCst);
    let target = seq.unwrap_or(current);
    if target == 0 || target != current { return None; }
    let deadline = Instant::now() + Duration::from_millis(1800);
    while state.capture_done.load(Ordering::SeqCst) < target {
        if state.enter_seq.load(Ordering::SeqCst) != target || Instant::now() >= deadline { return None; }
        std::thread::sleep(Duration::from_millis(6));
    }
    let json = state.cover.lock().ok()?.as_ref().map(Cover::to_json);
    json
}

/// Sends the queued launch payload to the overlay page as a `forma-launch` CustomEvent.
pub fn dispatch_launch(app: &tauri::AppHandle, payload: &Value) {
    if let Some(window) = crate::overlay::overlay_window(app) {
        let raw = payload.to_string().replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029");
        let script = format!("window.dispatchEvent(new CustomEvent('forma-launch',{{detail:{raw}}}));");
        if let Err(err) = window.eval(&script) { eprintln!("[overlay] launch dispatch failed: {err}"); }
    }
}

pub fn cover_event_script(seq: u64) -> String {
    format!("window.dispatchEvent(new CustomEvent('forma-cover',{{detail:{{seq:{seq}}}}}));")
}

pub fn with_cover_seq(mut payload: Value, seq: u64) -> Value {
    if let Some(map) = payload.as_object_mut() { map.insert("coverSeq".into(), json!(seq)); payload }
    else { json!({ "coverSeq": seq }) }
}

pub fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let n = ((chunk[0] as u32) << 16)
            | ((*chunk.get(1).unwrap_or(&0) as u32) << 8)
            | (*chunk.get(2).unwrap_or(&0) as u32);
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{base64_encode, compute_cover_rect, validate_snapshot_path};

    #[test]
    fn encodes_cover_payloads() {
        assert_eq!(base64_encode(b"PNG"), "UE5H");
        assert_eq!(base64_encode(b"hi"), "aGk=");
        assert_eq!(base64_encode(b""), "");
    }

    #[test]
    fn validates_snapshot_paths_strictly() {
        let dir = std::env::temp_dir();
        let canon = std::fs::canonicalize(&dir).unwrap();
        let ok = dir.join("forma-live-run1-burn.png");
        assert_eq!(validate_snapshot_path(ok.to_str().unwrap()).unwrap(), canon.join("forma-live-run1-burn.png"));
        assert!(validate_snapshot_path("").is_err());
        assert!(validate_snapshot_path("/tmp/forma-live-a\0.png").is_err());
        assert!(validate_snapshot_path(&format!("{}/../forma-live-x.png", dir.display())).is_err());
        assert!(validate_snapshot_path(std::env::current_dir().unwrap().join("forma-live-x.png").to_str().unwrap()).is_err());
        for bad in ["other-1.png", "forma-live-1.jpg", "forma-live-.png", "forma-live-a b.png"] {
            assert!(validate_snapshot_path(dir.join(bad).to_str().unwrap()).is_err(), "{bad}");
        }
        let sub = dir.join(format!("forma-snap-sub-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&sub);
        let nested = validate_snapshot_path(sub.join("forma-live-sub.png").to_str().unwrap());
        let _ = std::fs::remove_dir(&sub);
        assert!(nested.is_err());
    }

    #[test]
    fn computes_mixed_dpi_cover_rects() {
        // Windows physical_space=true: main on 1.5x monitor at x=1920, overlay on 1.5x or 1.0x.
        assert_eq!(compute_cover_rect((1920, 150), (1800, 1200), (1920, 0), 1.5, 1.5, true), Some((0.0, 100.0, 1200.0, 800.0)));
        assert_eq!(compute_cover_rect((1920, 150), (1800, 1200), (0, 0), 1.0, 1.5, true), Some((1920.0, 150.0, 1800.0, 1200.0)));
        // macOS physical_space=false: Tauri scales each window by its own scale factor (2.0x vs 1.0x).
        assert_eq!(compute_cover_rect((300, 160), (2400, 1600), (100, 20), 1.0, 2.0, false), Some((50.0, 60.0, 1200.0, 800.0)));
        assert_eq!(compute_cover_rect((0, 0), (4, 100), (0, 0), 1.0, 1.0, true), None);
        assert_eq!(compute_cover_rect((0, 0), (100, 100), (0, 0), 0.0, 1.0, false), None);
    }
}

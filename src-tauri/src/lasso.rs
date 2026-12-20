//! Native real-desktop Lasso capture commands (`set_lasso_armed`, `capture_lasso_region`).
//! RAM-only pipeline: zero temp files, strict `<= 1500 ms` timeout, `>= 20%` block overlap,
//! and mandatory image omission whenever any private/secure region or sensitive window is hit.
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::input::Viewport;
use crate::OverlayState;

pub const MIN_REGION_PX: f64 = 24.0;
pub const MAX_IMAGE_DIM: usize = 1280;
pub const MAX_JPEG_BYTES: usize = 358_400; // 350 KiB
pub const MIN_BLOCK_OVERLAP: f64 = 0.20;
pub const MAX_BLOCKS: usize = 60;
pub const MAX_CHARS: usize = 6000;
pub const CAPTURE_TIMEOUT_MS: u64 = 1500;
const WORKER_BUDGET_MS: u64 = 1350;
const MAX_IN_FLIGHT: usize = 2;

static IN_FLIGHT: AtomicUsize = AtomicUsize::new(0);

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct LassoRect { pub x: f64, pub y: f64, pub w: f64, pub h: f64 }

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LassoBlock { pub id: String, pub text: String, pub rect: LassoRect, pub role: String }

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LassoWindowMeta { pub app: String, pub title: String, pub pid: i64, pub window_id: i64 }

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LassoCaptureResult {
    pub ok: bool, pub image_data_url: Option<String>, pub mime: Option<&'static str>,
    pub width: u32, pub height: u32, pub blocks: Vec<LassoBlock>,
    pub window: Option<LassoWindowMeta>, pub private_hit: bool, pub reason: Option<String>,
}

pub struct RawCapture {
    pub jpeg_bytes: Option<Vec<u8>>, pub width: u32, pub height: u32, pub blocks: Vec<LassoBlock>,
    pub window: Option<LassoWindowMeta>, pub private_hit: bool, pub screen_permission_denied: bool, pub reason: Option<String>,
}

pub fn round1(v: f64) -> f64 { (v * 10.0).round() / 10.0 }

pub fn validate_region(x: f64, y: f64, w: f64, h: f64) -> Option<LassoRect> {
    ([x, y, w, h].iter().all(|v| v.is_finite()) && w >= MIN_REGION_PX && h >= MIN_REGION_PX)
        .then_some(LassoRect { x, y, w, h })
}

pub fn clamp_to_viewport(r: LassoRect, v: Viewport) -> Option<LassoRect> {
    if !v.scale.is_finite() || v.scale <= 0.0 || !v.w.is_finite() || !v.h.is_finite() || v.w <= 0.0 || v.h <= 0.0 {
        return None;
    }
    let (vw, vh) = (v.w / v.scale, v.h / v.scale);
    let (x0, y0) = (r.x.clamp(0.0, vw), r.y.clamp(0.0, vh));
    let (x1, y1) = ((r.x + r.w).clamp(0.0, vw), (r.y + r.h).clamp(0.0, vh));
    validate_region(round1(x0), round1(y0), round1(x1 - x0), round1(y1 - y0))
}

pub fn intersection_ratio(block: [f64; 4], region: LassoRect) -> f64 {
    let (bx, by, bw, bh) = (block[0], block[1], block[2], block[3]);
    if ![bx, by, bw, bh].iter().all(|v| v.is_finite()) || bw <= 0.0 || bh <= 0.0 { return 0.0; }
    let iw = ((bx + bw).min(region.x + region.w) - bx.max(region.x)).max(0.0);
    let ih = ((by + bh).min(region.y + region.h) - by.max(region.y)).max(0.0);
    (iw * ih) / (bw * bh)
}

pub fn intersects_region(block: [f64; 4], region: LassoRect) -> bool {
    intersection_ratio(block, region) + 1e-9 >= MIN_BLOCK_OVERLAP
}

pub fn has_any_overlap(rect: [f64; 4], region: LassoRect) -> bool {
    let (rx, ry, rw, rh) = (rect[0], rect[1], rect[2], rect[3]);
    [rx, ry, rw, rh].iter().all(|v| v.is_finite()) && rw > 0.0 && rh > 0.0
        && rx < region.x + region.w && rx + rw > region.x && ry < region.y + region.h && ry + rh > region.y
}

pub fn fit_dimensions(w: usize, h: usize, max_dim: usize) -> (usize, usize) {
    if w == 0 || h == 0 || max_dim == 0 { return (0, 0); }
    let longest = w.max(h);
    if longest <= max_dim { return (w, h); }
    let scale = max_dim as f64 / longest as f64;
    (((w as f64 * scale).round() as usize).clamp(1, max_dim), ((h as f64 * scale).round() as usize).clamp(1, max_dim))
}

const SENSITIVE_VAULT_TERMS: &[&str] = &[
    "1password", "bitwarden", "keychain", "trousseau", "keepass", "lastpass",
    "dashlane", "nordpass", "proton pass", "protonpass", "enpass",
    "securityagent", "credential manager",
];

fn is_sensitive_token(raw: &str) -> bool {
    let tok = raw.trim_matches(|c: char| matches!(c, '-' | '·' | '*'));
    if tok.is_empty() { return false; }
    if tok == ".env" { return true; }
    if tok.starts_with(".env.") {
        return !(tok.ends_with(".example") || tok.ends_with(".sample") || tok.ends_with(".template") || tok.ends_with(".dist"));
    }
    if [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"].iter().any(|ext| tok.ends_with(ext)) { return true; }
    matches!(
        tok,
        "id_rsa" | "id_dsa" | "id_ecdsa" | "id_ed25519" | ".npmrc" | ".netrc" | ".pypirc" | ".pgpass"
            | "credentials.json" | "secret.json" | "secrets.json" | "secret.yaml" | "secrets.yaml"
            | "secret.yml" | "secrets.yml" | "secret.toml" | "secrets.toml" | "secret.env" | "secrets.env"
    )
}

pub fn is_sensitive_window(app: &str, title: &str) -> bool {
    let (app_l, title_l) = (app.trim().to_ascii_lowercase(), title.trim().to_ascii_lowercase());
    if matches!(app_l.as_str(), "passwords" | "mots de passe") { return true; }
    if SENSITIVE_VAULT_TERMS.iter().any(|k| app_l.contains(k) || title_l.contains(k)) { return true; }
    title_l
        .split(|c: char| c.is_whitespace() || matches!(c, '/' | '\\' | ':' | ';' | ',' | '(' | ')' | '[' | ']' | '{' | '}' | '"' | '\'' | '—' | '–'))
        .any(is_sensitive_token)
}

fn empty_result(ok: bool, blocks: Vec<LassoBlock>, window: Option<LassoWindowMeta>, private_hit: bool, reason: Option<String>) -> LassoCaptureResult {
    LassoCaptureResult { ok, image_data_url: None, mime: None, width: 0, height: 0, blocks, window, private_hit, reason }
}

fn error_result(reason: &str) -> LassoCaptureResult { empty_result(false, Vec::new(), None, false, Some(reason.into())) }

pub fn finalize_capture(mut raw: RawCapture) -> LassoCaptureResult {
    let private_hit = raw.private_hit || raw.window.as_ref().is_some_and(|w| is_sensitive_window(&w.app, &w.title));
    raw.blocks.sort_by(|a, b| {
        ((a.rect.y / 8.0).floor() as i64).cmp(&((b.rect.y / 8.0).floor() as i64)).then_with(|| a.rect.x.total_cmp(&b.rect.x))
    });
    let (mut blocks, mut chars) = (Vec::new(), 0usize);
    for mut b in raw.blocks {
        if blocks.len() >= MAX_BLOCKS || chars >= MAX_CHARS { break; }
        let len = b.text.chars().count();
        if len == 0 || chars + len > MAX_CHARS { continue; }
        chars += len;
        b.id = format!("b{}", blocks.len() + 1);
        blocks.push(b);
    }
    if private_hit { return empty_result(true, blocks, raw.window, true, Some("private_region".into())); }
    if raw.screen_permission_denied { return empty_result(true, blocks, raw.window, false, Some("screen_permission_denied".into())); }
    if let Some(bytes) = raw.jpeg_bytes.filter(|b| !b.is_empty() && b.len() <= MAX_JPEG_BYTES && raw.width > 0 && raw.height > 0) {
        return LassoCaptureResult {
            ok: true, image_data_url: Some(format!("data:image/jpeg;base64,{}", crate::snapshot::base64_encode(&bytes))),
            mime: Some("image/jpeg"), width: raw.width, height: raw.height, blocks, window: raw.window, private_hit: false, reason: raw.reason,
        };
    }
    empty_result(true, blocks, raw.window, false, raw.reason.or_else(|| Some("capture_unavailable".into())))
}

fn overlay_viewport(app: &AppHandle) -> Option<Viewport> {
    let overlay = crate::overlay::overlay_window(app)?;
    if let Some(v) = app.try_state::<OverlayState>().and_then(|s| s.hit.viewport()) { return Some(v); }
    let (pos, size, scale) = (overlay.outer_position().ok()?, overlay.outer_size().ok()?, overlay.scale_factor().ok()?);
    if !scale.is_finite() || scale <= 0.0 || size.width == 0 || size.height == 0 { return None; }
    let v = Viewport { x: pos.x as f64, y: pos.y as f64, w: size.width as f64, h: size.height as f64, scale };
    if let Some(state) = app.try_state::<OverlayState>() { state.hit.set_geometry(v.x, v.y, v.w, v.h, v.scale); }
    Some(v)
}

fn capture_platform(app: &AppHandle, region: LassoRect, viewport: Viewport, deadline: Instant) -> RawCapture {
    #[cfg(target_os = "macos")]
    { let _ = app; crate::lasso_capture_mac::capture_region(region, viewport, deadline) }
    #[cfg(target_os = "windows")]
    { crate::lasso_capture_win::capture_region(app, region, viewport, deadline) }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, region, viewport, deadline);
        RawCapture { jpeg_bytes: None, width: 0, height: 0, blocks: Vec::new(), window: None, private_hit: false, screen_permission_denied: false, reason: Some("unsupported".into()) }
    }
}

struct InFlightGuard;
impl InFlightGuard {
    fn acquire() -> Option<Self> {
        let mut cur = IN_FLIGHT.load(Ordering::Acquire);
        while cur < MAX_IN_FLIGHT {
            match IN_FLIGHT.compare_exchange(cur, cur + 1, Ordering::AcqRel, Ordering::Acquire) {
                Ok(_) => return Some(Self),
                Err(next) => cur = next,
            }
        }
        None
    }
}
impl Drop for InFlightGuard { fn drop(&mut self) { IN_FLIGHT.fetch_sub(1, Ordering::AcqRel); } }

#[tauri::command]
pub fn set_lasso_armed(app: AppHandle, armed: bool) -> Result<(), String> {
    let state = app.try_state::<OverlayState>().ok_or_else(|| "overlay state unavailable".to_string())?;
    let allow = armed && state.visible.load(Ordering::Relaxed) && !state.ret.busy();
    state.hit.set_lasso_armed(allow);
    if allow {
        if let Some(win) = crate::overlay::overlay_window(&app) {
            if win.set_ignore_cursor_events(false).is_ok() { state.hit.ignoring.store(false, Ordering::Relaxed); }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn capture_lasso_region(app: AppHandle, x: f64, y: f64, w: f64, h: f64) -> Value {
    let to_val = |res: LassoCaptureResult| serde_json::to_value(res).unwrap_or_else(|_| json!({ "ok": false, "reason": "serialize_error", "blocks": [], "privateHit": false }));
    let Some(raw_rect) = validate_region(x, y, w, h) else { return to_val(error_result("invalid_region")); };
    let Some(viewport) = overlay_viewport(&app) else { return to_val(error_result("overlay_missing")); };
    let Some(region) = clamp_to_viewport(raw_rect, viewport) else { return to_val(error_result("invalid_region")); };
    let Some(guard) = InFlightGuard::acquire() else { return to_val(error_result("capture_busy")); };
    let app_h = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        let (tx, rx) = std::sync::mpsc::sync_channel::<RawCapture>(1);
        std::thread::spawn(move || {
            let _guard = guard;
            let _ = tx.send(capture_platform(&app_h, region, viewport, Instant::now() + Duration::from_millis(WORKER_BUDGET_MS)));
        });
        match rx.recv_timeout(Duration::from_millis(CAPTURE_TIMEOUT_MS)) {
            Ok(raw) => finalize_capture(raw),
            Err(_) => error_result("capture_timeout"),
        }
    }).await.unwrap_or_else(|_| error_result("join_error"));
    to_val(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::input::HitState;

    #[test]
    fn validates_clamps_and_computes_overlap() {
        assert!(validate_region(0.0, 0.0, 23.9, 40.0).is_none());
        assert!(validate_region(0.0, 0.0, 40.0, f64::NAN).is_none());
        let vp = Viewport { x: 0.0, y: 0.0, w: 400.0, h: 300.0, scale: 2.0 };
        let r = validate_region(10.0, 20.0, 100.0, 100.0).unwrap();
        assert_eq!(clamp_to_viewport(r, vp), Some(LassoRect { x: 10.0, y: 20.0, w: 100.0, h: 100.0 }));
        assert!(clamp_to_viewport(LassoRect { x: 185.0, y: 0.0, w: 50.0, h: 50.0 }, vp).is_none());
        assert!(!intersects_region([0.0, 20.0, 100.0, 50.0], LassoRect { x: 81.0, y: 20.0, w: 100.0, h: 50.0 })); // 19%
        assert!(intersects_region([0.0, 20.0, 100.0, 50.0], LassoRect { x: 80.0, y: 20.0, w: 100.0, h: 50.0 })); // 20%
        assert!(has_any_overlap([0.0, 0.0, 10.0, 10.0], LassoRect { x: 9.5, y: 9.5, w: 30.0, h: 30.0 }));
        assert_eq!(fit_dimensions(2560, 1280, MAX_IMAGE_DIM), (1280, 640));
        assert_eq!(fit_dimensions(640, 420, MAX_IMAGE_DIM), (640, 420));
    }

    #[test]
    fn detects_sensitive_windows_and_omits_private_images() {
        for (a, t) in [("1Password", "Vault"), ("Keychain Access", "login"), ("Chrome", "Bitwarden Web Vault"), ("Code", ".env — forma"), ("Code", ".env.local"), ("Terminal", "cat server.pem")] {
            assert!(is_sensitive_window(a, t), "{a} / {t}");
        }
        assert!(!is_sensitive_window("Code", ".env.example — forma") && !is_sensitive_window("TextEdit", "notes.txt"));
        let make = |private_hit: bool, app: &str, title: &str, denied: bool, bytes: Option<Vec<u8>>| RawCapture {
            jpeg_bytes: bytes, width: 320, height: 200,
            blocks: vec![LassoBlock { id: "x".into(), text: "Hello".into(), rect: LassoRect { x: 10.0, y: 20.0, w: 80.0, h: 20.0 }, role: "AXStaticText".into() }],
            window: Some(LassoWindowMeta { app: app.into(), title: title.into(), pid: 42, window_id: 7 }),
            private_hit, screen_permission_denied: denied, reason: None,
        };
        let p = finalize_capture(make(true, "TextEdit", "notes.txt", false, Some(vec![0xFF, 0xD8, 0xFF])));
        assert!(p.ok && p.private_hit && p.image_data_url.is_none() && p.blocks.len() == 1);
        assert!(finalize_capture(make(false, "Code", ".env", false, Some(vec![0xFF, 0xD8, 0xFF]))).image_data_url.is_none());
        let d = finalize_capture(make(false, "TextEdit", "notes.txt", true, None));
        assert!(d.ok && !d.private_hit && d.image_data_url.is_none() && d.reason.as_deref() == Some("screen_permission_denied"));
        let ok = finalize_capture(make(false, "TextEdit", "notes.txt", false, Some(vec![0xFF, 0xD8, 0xFF])));
        assert!(ok.ok && !ok.private_hit && ok.image_data_url.as_deref() == Some("data:image/jpeg;base64,/9j/"));
        assert!(finalize_capture(make(false, "TextEdit", "notes.txt", false, Some(vec![1u8; MAX_JPEG_BYTES + 1]))).image_data_url.is_none());
    }

    #[test]
    fn hit_state_resets_lasso_armed_on_pause_and_clear() {
        let hit = HitState::default();
        assert!(!hit.lasso_armed.load(Ordering::Relaxed));
        hit.set_lasso_armed(true);
        assert!(hit.lasso_armed.load(Ordering::Relaxed));
        hit.pause_regions();
        assert!(!hit.lasso_armed.load(Ordering::Relaxed));
        hit.set_lasso_armed(true);
        hit.clear_all_regions();
        assert!(!hit.lasso_armed.load(Ordering::Relaxed));
    }
}

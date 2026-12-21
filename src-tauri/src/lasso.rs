//! Native real-desktop Lasso capture commands (`set_lasso_armed`, `capture_lasso_region`).
//! RAM-only pipeline: zero temp files, strict `<= 1500 ms` timeout, `>= 20%` block overlap
//! (plus wide-line Terminal rule), and mandatory image omission on private/secure regions.
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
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

/// Block intersection aligned with Web DOM: `>= 20%` ratio, wide single lines (`h <= 40`,
/// `w > region.w * 1.35`, vertical `>= 50%`, horizontal `>= min(24px, w * 20%)`), or `>= 40%`
/// of `region` falling inside a large (`h > 40`) editor/terminal container.
pub fn intersects_lasso_block(block: [f64; 4], region: LassoRect) -> bool {
    if intersects_region(block, region) { return true; }
    let (bx, by, bw, bh) = (block[0], block[1], block[2], block[3]);
    if ![bx, by, bw, bh].iter().all(|v| v.is_finite()) || bw <= 0.0 || bh <= 0.0 { return false; }
    let iw = ((bx + bw).min(region.x + region.w) - bx.max(region.x)).max(0.0);
    let ih = ((by + bh).min(region.y + region.h) - by.max(region.y)).max(0.0);
    if iw <= 0.0 || ih <= 0.0 { return false; }
    if bh <= 40.0 && bw > region.w * 1.35 && ih / bh + 1e-9 >= 0.50 && iw + 1e-9 >= 24.0_f64.min(bw * 0.20) {
        return true;
    }
    bh > 40.0 && (iw * ih) / (region.w * region.h).max(1.0) + 1e-9 >= 0.40
}

pub fn has_any_overlap(rect: [f64; 4], region: LassoRect) -> bool {
    let (rx, ry, rw, rh) = (rect[0], rect[1], rect[2], rect[3]);
    [rx, ry, rw, rh].iter().all(|v| v.is_finite()) && rw > 0.0 && rh > 0.0
        && rx < region.x + region.w && rx + rw > region.x && ry < region.y + region.h && ry + rh > region.y
}

/// Exact rectangle subtraction (`base \ cut`), returning `0..4` disjoint pieces.
pub fn subtract_rect(base: LassoRect, cut: LassoRect) -> Vec<LassoRect> {
    let (ix0, iy0) = (base.x.max(cut.x), base.y.max(cut.y));
    let (ix1, iy1) = ((base.x + base.w).min(cut.x + cut.w), (base.y + base.h).min(cut.y + cut.h));
    if ix1 <= ix0 || iy1 <= iy0 { return vec![base]; }
    let mut out = Vec::with_capacity(4);
    if iy0 > base.y { out.push(LassoRect { x: base.x, y: base.y, w: base.w, h: iy0 - base.y }); }
    if iy1 < base.y + base.h { out.push(LassoRect { x: base.x, y: iy1, w: base.w, h: base.y + base.h - iy1 }); }
    if ix0 > base.x { out.push(LassoRect { x: base.x, y: iy0, w: ix0 - base.x, h: iy1 - iy0 }); }
    if ix1 < base.x + base.w { out.push(LassoRect { x: ix1, y: iy0, w: base.x + base.w - ix1, h: iy1 - iy0 }); }
    out
}

/// Exact visible non-occluded area of `win ∩ region` after subtracting all higher-z `above` rects.
pub fn visible_overlap_area(win: [f64; 4], above: &[[f64; 4]], region: LassoRect) -> f64 {
    if !has_any_overlap(win, region) { return 0.0; }
    let (x0, y0) = (win[0].max(region.x), win[1].max(region.y));
    let (x1, y1) = ((win[0] + win[2]).min(region.x + region.w), (win[1] + win[3]).min(region.y + region.h));
    let mut pieces = vec![LassoRect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }];
    for occ in above {
        if pieces.is_empty() { return 0.0; }
        let cut = LassoRect { x: occ[0], y: occ[1], w: occ[2], h: occ[3] };
        let mut next = Vec::with_capacity(pieces.len());
        for p in pieces {
            if next.len() >= 128 { break; }
            next.extend(subtract_rect(p, cut));
        }
        pieces = next;
    }
    pieces.iter().map(|p| p.w * p.h).sum()
}

/// Selects the primary front-to-back window: if the frontmost visibly-overlapping window is
/// mostly enclosed (`>= 60%` of its own area & `>= 15%` of `region`), pick it; else max visible overlap.
pub fn select_primary_window_idx(windows: &[[f64; 4]], region: LassoRect) -> Option<usize> {
    let reg_area = (region.w * region.h).max(1.0);
    let (mut best, mut saw_overlapping): (Option<(usize, f64)>, bool) = (None, false);
    for (idx, &win) in windows.iter().enumerate() {
        let vis = visible_overlap_area(win, &windows[..idx], region);
        if vis <= 0.0 { continue; }
        if !saw_overlapping {
            saw_overlapping = true;
            if vis / (win[2] * win[3]).max(1.0) + 1e-9 >= 0.60 && vis / reg_area + 1e-9 >= 0.15 { return Some(idx); }
        }
        if best.is_none_or(|(_, a)| vis > a) { best = Some((idx, vis)); }
    }
    best.map(|(idx, _)| idx)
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
        return !matches!(tok.rsplit_once('.'), Some((_, "example" | "sample" | "template" | "dist")));
    }
    if [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"].iter().any(|ext| tok.ends_with(ext)) { return true; }
    matches!(tok, "id_rsa" | "id_dsa" | "id_ecdsa" | "id_ed25519" | ".npmrc" | ".netrc" | ".pypirc" | ".pgpass"
        | "credentials.json" | "secret.json" | "secrets.json" | "secret.yaml" | "secrets.yaml"
        | "secret.yml" | "secrets.yml" | "secret.toml" | "secrets.toml" | "secret.env" | "secrets.env")
}

pub fn is_sensitive_window(app: &str, title: &str) -> bool {
    let (app_l, title_l) = (app.trim().to_ascii_lowercase(), title.trim().to_ascii_lowercase());
    if matches!(app_l.as_str(), "passwords" | "mots de passe") { return true; }
    if SENSITIVE_VAULT_TERMS.iter().any(|k| app_l.contains(k) || title_l.contains(k)) { return true; }
    title_l.split(|c: char| c.is_whitespace() || matches!(c, '/' | '\\' | ':' | ';' | ',' | '(' | ')' | '[' | ']' | '{' | '}' | '"' | '\'' | '—' | '–')).any(is_sensitive_token)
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

fn capture_platform(app: &AppHandle, region: LassoRect, viewport: Viewport, deadline: Instant, cancel: &Arc<AtomicBool>) -> RawCapture {
    #[cfg(target_os = "macos")]
    {
        let overlay_wid = crate::overlay_macos::cached_overlay_window_number().or_else(|| {
            let (tx, rx) = std::sync::mpsc::sync_channel(1);
            let app_m = app.clone();
            if app.run_on_main_thread(move || {
                let wid = crate::overlay::overlay_window(&app_m).and_then(|w| crate::overlay_macos::overlay_cg_window_number(&w));
                let _ = tx.send(wid);
            }).is_ok() { rx.recv_timeout(Duration::from_millis(80)).ok().flatten() } else { None }
        });
        crate::lasso_capture_mac::capture_region(region, viewport, overlay_wid, deadline, cancel)
    }
    #[cfg(target_os = "windows")]
    { crate::lasso_capture_win::capture_region(app, region, viewport, deadline, cancel) }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, region, viewport, deadline, cancel);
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
    if let Some(win) = crate::overlay::overlay_window(&app) {
        if allow {
            if win.set_ignore_cursor_events(false).is_ok() { state.hit.ignoring.store(false, Ordering::Relaxed); }
        } else if !state.hit.over_hit.load(Ordering::Relaxed) {
            if win.set_ignore_cursor_events(true).is_ok() { state.hit.ignoring.store(true, Ordering::Relaxed); }
        }
    }
    state.hit.wake();
    Ok(())
}

#[tauri::command]
pub async fn capture_lasso_region(app: AppHandle, x: f64, y: f64, w: f64, h: f64) -> Value {
    let to_val = |res: LassoCaptureResult| serde_json::to_value(res).unwrap_or_else(|_| json!({ "ok": false, "reason": "serialize_error", "blocks": [], "privateHit": false }));
    let Some(raw_rect) = validate_region(x, y, w, h) else { return to_val(error_result("invalid_region")); };
    let Some(viewport) = crate::windows::overlay_viewport(&app) else { return to_val(error_result("overlay_missing")); };
    let Some(region) = clamp_to_viewport(raw_rect, viewport) else { return to_val(error_result("invalid_region")); };
    let Some(guard) = InFlightGuard::acquire() else { return to_val(error_result("capture_busy")); };
    let app_h = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        let cancel = Arc::new(AtomicBool::new(false));
        let cancel_w = Arc::clone(&cancel);
        let (tx, rx) = std::sync::mpsc::sync_channel::<RawCapture>(1);
        std::thread::spawn(move || {
            let _guard = guard;
            let _ = tx.send(capture_platform(&app_h, region, viewport, Instant::now() + Duration::from_millis(WORKER_BUDGET_MS), &cancel_w));
        });
        match rx.recv_timeout(Duration::from_millis(CAPTURE_TIMEOUT_MS)) {
            Ok(raw) => finalize_capture(raw),
            Err(_) => { cancel.store(true, Ordering::Relaxed); error_result("capture_timeout") }
        }
    }).await.unwrap_or_else(|_| error_result("join_error"));
    to_val(res)
}

#[cfg(test)]
#[path = "lasso_tests.rs"]
mod tests;

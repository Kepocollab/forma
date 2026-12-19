//! Two-window native shell: the normal Forma app window ("main") and the on-demand transparent
//! real-desktop overlay ("overlay", loading overlay.html). Entering the real desktop snapshots the
//! live app webview, shows the transparent overlay, paints that snapshot as the burning cover and
//! only then hides main; "Masquer" returns to the app.
use std::sync::atomic::Ordering;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::input;
use crate::snapshot::{cover_event_script, dispatch_launch, with_cover_seq};
use crate::windows::{ensure_overlay_window, show_overlay_surface};
use crate::OverlayState;

pub const MAIN_LABEL: &str = "main";
pub const OVERLAY_LABEL: &str = "overlay";

const PREFETCH_WAIT_MS: u64 = 900;
const HANDOFF_WAIT_MS: u64 = 180;
// Longer than the overlay's cover wait (1800ms) + paint/fire wait so JS always wins the race.
const ACK_WAIT_MS: u64 = 2400;
const ACK_NOTREADY_MS: u64 = 4000;

pub fn main_window(app: &AppHandle) -> Option<WebviewWindow> { app.get_webview_window(MAIN_LABEL) }
pub fn overlay_window(app: &AppHandle) -> Option<WebviewWindow> { app.get_webview_window(OVERLAY_LABEL) }
/// Shows the normal app window and puts the overlay back to sleep (curtain only).
pub fn show_app(app: &AppHandle) { crate::return_app::show_app(app); }

/// Hides main now that the overlay has painted the cover snapshot (or the flat paper fallback).
pub fn commit_reveal(app: &AppHandle, seq: u64) -> bool {
    let Some(state) = app.try_state::<OverlayState>() else { return false; };
    if seq == 0 || state.enter_seq.load(Ordering::SeqCst) != seq { return false; }
    if state.visible.swap(true, Ordering::SeqCst) { return true; }
    if let Some(main) = main_window(app) { let _ = main.hide(); }
    crate::windows::reassert_overlay_front(app);
    if state.enter_seq.load(Ordering::SeqCst) == seq {
        if let Ok(mut slot) = state.cover.lock() { *slot = None; }
    }
    input::start(app.clone());
    true
}

/// JS ack: the snapshot (or paper curtain) is on screen in the overlay, main can disappear.
pub fn cover_painted(app: &AppHandle, seq: Option<u64>) {
    let Some(state) = app.try_state::<OverlayState>() else { return; };
    let target = seq.unwrap_or_else(|| state.enter_seq.load(Ordering::SeqCst));
    if commit_reveal(app, target) && state.enter_seq.load(Ordering::SeqCst) == target {
        if let Ok(mut slot) = state.cover.lock() { *slot = None; }
    }
}

/// JS ack: the snapshot was fetched/decoded ahead of the reveal, dispatch the launch event now.
pub fn cover_preloaded(app: &AppHandle, seq: u64) {
    let Some(state) = app.try_state::<OverlayState>() else { return; };
    if state.enter_seq.load(Ordering::SeqCst) != seq || state.visible.load(Ordering::SeqCst) {
        return;
    }
    if state.launched.load(Ordering::SeqCst) == seq {
        return;
    }
    deliver_launch(app, seq);
}

fn spawn_ack_watchdog(app: AppHandle, seq: u64, wait_ms: u64) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(wait_ms));
        let Some(state) = app.try_state::<OverlayState>() else { return; };
        if state.enter_seq.load(Ordering::SeqCst) == seq && !state.visible.load(Ordering::SeqCst) {
            commit_reveal(&app, seq);
        }
    });
}

fn spawn_prefetch_watchdog(app: AppHandle, seq: u64) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(PREFETCH_WAIT_MS));
        let Some(state) = app.try_state::<OverlayState>() else { return; };
        if state.enter_seq.load(Ordering::SeqCst) == seq
            && !state.visible.load(Ordering::SeqCst)
            && state.launched.load(Ordering::SeqCst) != seq
        {
            deliver_launch(&app, seq);
        }
    });
}

fn deliver_launch(app: &AppHandle, seq: u64) {
    let Some(state) = app.try_state::<OverlayState>() else { return; };
    if state.enter_seq.load(Ordering::SeqCst) != seq || state.visible.load(Ordering::SeqCst) {
        return;
    }
    if state.launched.swap(seq, Ordering::SeqCst) == seq {
        return;
    }
    let payload = state.pending.lock().ok().and_then(|mut slot| slot.take());
    let Some(payload) = payload else { return; };
    let Some(window) = overlay_window(app) else { return; };
    show_overlay_surface(app, &window);
    dispatch_launch(app, &payload);
    spawn_ack_watchdog(app.clone(), seq, ACK_WAIT_MS);
}

/// Main-window ack: Home Trait hidden for snapshot capture + its viewport center for handoff.
pub fn main_handoff(app: &AppHandle, seq: u64, trait_x: Option<f64>, trait_y: Option<f64>) {
    let Some(state) = app.try_state::<OverlayState>() else { return; };
    if seq == 0 || state.enter_seq.load(Ordering::SeqCst) != seq { return; }
    if let (Some(tx), Some(ty)) = (trait_x.filter(|v| v.is_finite()), trait_y.filter(|v| v.is_finite())) {
        if let Ok(mut slot) = state.handoff_trait.lock() { *slot = Some((seq, tx, ty)); }
        if let Ok(mut slot) = state.pending.lock() {
            if let Some(map) = slot.as_mut().and_then(|v| v.as_object_mut()) {
                map.entry("traitX").or_insert_with(|| json!(tx));
                map.entry("traitY").or_insert_with(|| json!(ty));
            }
        }
    }
    state.handoff_done.store(seq, Ordering::SeqCst);
}

fn spawn_capture(app: AppHandle, seq: u64, pre_handed_off: bool) {
    tauri::async_runtime::spawn(async move {
        if !pre_handed_off {
            if let Some(main) = main_window(&app).filter(|m| m.is_visible().ok() == Some(true)) {
                let _ = main.eval(&format!("window.dispatchEvent(new CustomEvent('forma-prep-cover',{{detail:{{seq:{seq}}}}}));"));
                let app_wait = app.clone();
                let _ = tauri::async_runtime::spawn_blocking(move || {
                    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(HANDOFF_WAIT_MS);
                    while std::time::Instant::now() < deadline {
                        let Some(st) = app_wait.try_state::<OverlayState>() else { break; };
                        if st.enter_seq.load(Ordering::SeqCst) != seq || st.handoff_done.load(Ordering::SeqCst) >= seq { break; }
                        std::thread::sleep(std::time::Duration::from_millis(5));
                    }
                }).await;
            }
        }
        let mut cover = crate::snapshot::capture_main_cover(&app).await;
        let Some(state) = app.try_state::<OverlayState>() else { return; };
        if state.enter_seq.load(Ordering::SeqCst) != seq { return; }
        if let Some(ref mut c) = cover {
            if let Ok(slot) = state.handoff_trait.lock() {
                if let Some((s, tx, ty)) = *slot { if s == seq { c.trait_x = Some(tx); c.trait_y = Some(ty); } }
            }
        }
        let has_cover = cover.is_some();
        if !has_cover { eprintln!("[overlay] main snapshot unavailable; paper cover fallback"); }
        let stored = state.cover.lock().is_ok_and(|mut slot| {
            if state.enter_seq.load(Ordering::SeqCst) != seq { return false; }
            *slot = cover;
            true
        });
        if !stored { return; }
        state.capture_done.store(seq, Ordering::SeqCst);
        if state.visible.load(Ordering::SeqCst) || state.launched.load(Ordering::SeqCst) == seq || !state.ready.load(Ordering::SeqCst) { return; }
        let Some(window) = overlay_window(&app) else { return; };
        show_overlay_surface(&app, &window);
        if has_cover {
            let _ = window.eval(&cover_event_script(seq));
            spawn_prefetch_watchdog(app.clone(), seq);
        } else {
            deliver_launch(&app, seq);
        }
    });
}

/// Builds the hidden overlay window at startup so overlay.html, the WebGL fire program and the
/// curtain are ready before the first "Tester en réel" click (smooth flame, zero load gap).
pub fn prewarm(app: &AppHandle) { let _ = ensure_overlay_window(app); }

/// Enters the real-desktop overlay mode: snapshots main, shows the overlay cover, then hides main
/// once the overlay painted it (`cover_painted`). `overlay_ready` handles the cold-start path.
pub fn enter_overlay(app: &AppHandle, payload: Value) {
    let Some(state) = app.try_state::<OverlayState>() else { return; };
    let canceled_return = crate::return_app::cancel_return(app, &state);
    let Some(window) = ensure_overlay_window(app) else { return; };
    let pre_handed_off = payload.get("handoff").and_then(|v| v.as_bool()) == Some(true);
    let seq = {
        let Ok(mut pending) = state.pending.lock() else { return; };
        if state.visible.load(Ordering::SeqCst) {
            if canceled_return {
                state.hit.set_regions(Vec::new());
                state.hit.ignoring.store(true, Ordering::Relaxed);
                state.hit.over_hit.store(false, Ordering::Relaxed);
            }
            drop(pending);
            show_overlay_surface(app, &window);
            dispatch_launch(app, &payload);
            return;
        }
        let current = state.enter_seq.load(Ordering::SeqCst);
        if current != 0 && state.launched.load(Ordering::SeqCst) == current {
            drop(pending);
            dispatch_launch(app, &payload);
            return;
        }
        if current != 0 && pending.is_some() {
            *pending = Some(with_cover_seq(payload, current));
            return;
        }
        let seq = state.enter_seq.fetch_add(1, Ordering::SeqCst).saturating_add(1);
        let initial_trait = match (
            payload.get("traitX").and_then(|v| v.as_f64()).filter(|v| v.is_finite()),
            payload.get("traitY").and_then(|v| v.as_f64()).filter(|v| v.is_finite()),
        ) { (Some(tx), Some(ty)) => Some((seq, tx, ty)), _ => None };
        state.launched.store(0, Ordering::SeqCst);
        state.capture_done.store(0, Ordering::SeqCst);
        state.handoff_done.store(if pre_handed_off { seq } else { 0 }, Ordering::SeqCst);
        if let Ok(mut slot) = state.handoff_trait.lock() { *slot = initial_trait; }
        if let Ok(mut slot) = state.cover.lock() { *slot = None; }
        *pending = Some(with_cover_seq(payload, seq));
        seq
    };
    crate::windows::fit_to_work_area(app, &window);
    if !state.ready.load(Ordering::SeqCst) {
        // Show the styled transparent overlay in both modes so WKWebView boots overlay.html.
        show_overlay_surface(app, &window);
    }
    spawn_capture(app.clone(), seq, pre_handed_off);
}

/// Called by overlay.html once the launch curtain is mounted. Returns the pending launch payload
/// (with its capture sequence) or null when nobody asked for the real desktop.
pub fn overlay_ready(app: &AppHandle, state: &OverlayState) -> Option<Value> {
    let pending = {
        let Ok(mut slot) = state.pending.lock() else { return None; };
        state.ready.store(true, Ordering::SeqCst);
        slot.take()
    };
    input::start(app.clone());
    if pending.is_some() {
        let seq = state.enter_seq.load(Ordering::SeqCst);
        if !state.visible.load(Ordering::SeqCst) && state.launched.load(Ordering::SeqCst) != seq {
            state.launched.store(seq, Ordering::SeqCst);
            if let Some(window) = overlay_window(app) { show_overlay_surface(app, &window); }
            spawn_ack_watchdog(app.clone(), seq, ACK_NOTREADY_MS);
        }
    }
    pending
}

pub fn diag(app: &AppHandle) -> Value {
    let Some(state) = app.try_state::<OverlayState>() else { return json!({ "ok": false }); };
    let overlay = overlay_window(app);
    let main = main_window(app);
    let visible = overlay.as_ref().and_then(|w| w.is_visible().ok()).unwrap_or(false);
    let app_visible = main.as_ref().and_then(|w| w.is_visible().ok()).unwrap_or(false);
    let cursor = state.hit.cursor.lock().ok().and_then(|slot| *slot);
    let bounds = overlay.as_ref().and_then(|w| {
        if let Some(v) = state.hit.viewport() {
            return Some(json!({ "x": v.x.round() as i64, "y": v.y.round() as i64, "w": v.w.round() as i64, "h": v.h.round() as i64, "scale": v.scale }));
        }
        let pos = w.outer_position().ok()?;
        let size = w.outer_size().ok()?;
        let scale = w.scale_factor().ok()?;
        Some(json!({ "x": pos.x, "y": pos.y, "w": size.width, "h": size.height, "scale": scale }))
    });
    json!({
        "ok": true,
        "visible": visible,
        "appVisible": app_visible,
        "ready": state.ready.load(Ordering::SeqCst),
        "ignoring": state.hit.ignoring.load(Ordering::Relaxed),
        "overHit": state.hit.over_hit.load(Ordering::Relaxed),
        "regions": state.hit.region_count(),
        "changes": state.hit.changes.load(Ordering::Relaxed),
        "cursor": cursor,
        "bounds": bounds,
        "engine": crate::engine::listening(),
        "jsPhase": state.phase_code(),
    })
}

pub fn launch_payload_from(
    lang: Option<String>,
    theme: Option<String>,
    trait_x: Option<f64>,
    trait_y: Option<f64>,
    burn_x: Option<f64>,
    burn_y: Option<f64>,
    handoff: Option<bool>,
) -> Value {
    let mut out = serde_json::Map::new();
    if let Some(lang) = lang.filter(|value| value == "fr" || value == "en") { out.insert("lang".into(), json!(lang)); }
    if let Some(theme) = theme.filter(|value| value == "light" || value == "dark") { out.insert("theme".into(), json!(theme)); }
    if let Some(v) = trait_x.filter(|v| v.is_finite()) { out.insert("traitX".into(), json!(v)); }
    if let Some(v) = trait_y.filter(|v| v.is_finite()) { out.insert("traitY".into(), json!(v)); }
    if let Some(v) = burn_x.filter(|v| v.is_finite()) { out.insert("burnX".into(), json!(v)); }
    if let Some(v) = burn_y.filter(|v| v.is_finite()) { out.insert("burnY".into(), json!(v)); }
    if handoff == Some(true) { out.insert("handoff".into(), json!(true)); }
    Value::Object(out)
}

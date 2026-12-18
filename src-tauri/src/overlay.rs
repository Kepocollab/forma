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
// Longer than the overlay's cover wait (900ms) + paint wait (140ms) so JS always wins the race.
const ACK_WAIT_MS: u64 = 1600;
const ACK_NOTREADY_MS: u64 = 3600;

pub fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN_LABEL)
}

pub fn overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(OVERLAY_LABEL)
}

/// Shows the normal app window and puts the overlay back to sleep (curtain only).
pub fn show_app(app: &AppHandle) {
    crate::return_app::show_app(app);
}

/// Hides main now that the overlay has painted the cover snapshot (or the flat paper fallback).
pub fn commit_reveal(app: &AppHandle, seq: u64) -> bool {
    let Some(state) = app.try_state::<OverlayState>() else {
        return false;
    };
    if seq == 0 || state.enter_seq.load(Ordering::SeqCst) != seq {
        return false;
    }
    if state.visible.swap(true, Ordering::SeqCst) {
        return true;
    }
    if let Some(main) = main_window(app) {
        let _ = main.hide();
    }
    input::start(app.clone());
    true
}

/// JS ack: the snapshot (or paper curtain) is on screen in the overlay, main can disappear.
pub fn cover_painted(app: &AppHandle, seq: Option<u64>) {
    let Some(state) = app.try_state::<OverlayState>() else { return; };
    let target = seq.unwrap_or_else(|| state.enter_seq.load(Ordering::SeqCst));
    commit_reveal(app, target);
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
    let Some(payload) = payload else {
        return;
    };
    let Some(window) = overlay_window(app) else { return; };
    show_overlay_surface(app, &window);
    dispatch_launch(app, &payload);
    spawn_ack_watchdog(app.clone(), seq, ACK_WAIT_MS);
}

fn spawn_capture(app: AppHandle, seq: u64) {
    tauri::async_runtime::spawn(async move {
        let cover = crate::snapshot::capture_main_cover(&app).await;
        let has_cover = cover.is_some();
        let Some(state) = app.try_state::<OverlayState>() else { return; };
        if state.enter_seq.load(Ordering::SeqCst) != seq {
            return;
        }
        if let Ok(mut slot) = state.cover.lock() { *slot = cover; }
        state.capture_done.store(seq, Ordering::SeqCst);
        if state.visible.load(Ordering::SeqCst)
            || state.launched.load(Ordering::SeqCst) == seq
            || !state.ready.load(Ordering::SeqCst)
        {
            return;
        }
        let Some(window) = overlay_window(&app) else { return; };
        show_overlay_surface(&app, &window);
        if has_cover {
            let _ = window.eval(&cover_event_script(seq));
            spawn_prefetch_watchdog(app.clone(), seq);
        } else {
            eprintln!("[overlay] main snapshot unavailable; paper cover fallback");
            deliver_launch(&app, seq);
        }
    });
}

/// Builds the hidden overlay window at startup so overlay.html, the WebGL fire program and the
/// curtain are ready before the first "Tester en réel" click (smooth flame, zero load gap).
pub fn prewarm(app: &AppHandle) {
    let _ = ensure_overlay_window(app);
}

/// Enters the real-desktop overlay mode: snapshots main, shows the overlay cover, then hides main
/// once the overlay painted it (`cover_painted`). `overlay_ready` handles the cold-start path.
pub fn enter_overlay(app: &AppHandle, payload: Value) {
    let Some(state) = app.try_state::<OverlayState>() else { return; };
    crate::return_app::cancel_return(app, &state);
    let Some(window) = ensure_overlay_window(app) else {
        return;
    };
    if state.visible.load(Ordering::SeqCst) {
        show_overlay_surface(app, &window);
        dispatch_launch(app, &payload);
        return;
    }
    let current = state.enter_seq.load(Ordering::SeqCst);
    if current != 0 && state.launched.load(Ordering::SeqCst) == current {
        dispatch_launch(app, &payload);
        return;
    }
    let pending_active = state.pending.lock().map(|slot| slot.is_some()).unwrap_or(false);
    if current != 0 && pending_active {
        if let Ok(mut slot) = state.pending.lock() {
            if slot.is_some() { *slot = Some(with_cover_seq(payload, current)); }
        }
        return;
    }
    let seq = current.saturating_add(1);
    state.enter_seq.store(seq, Ordering::SeqCst);
    state.launched.store(0, Ordering::SeqCst);
    state.capture_done.store(0, Ordering::SeqCst);
    if let Ok(mut slot) = state.cover.lock() { *slot = None; }
    if let Ok(mut slot) = state.pending.lock() { *slot = Some(with_cover_seq(payload, seq)); }
    if !state.ready.load(Ordering::SeqCst) {
        // A hidden background WKWebView may defer loading overlay.html; show the transparent,
        // click-through window so the page boots and calls overlay_ready.
        if crate::env_flag("FORMA_NO_FOCUS") {
            show_overlay_surface(app, &window);
        } else {
            let _ = window.show();
        }
    }
    spawn_capture(app.clone(), seq);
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
    if let Some(payload) = pending.as_ref() {
        let seq = state.enter_seq.load(Ordering::SeqCst);
        if !state.visible.load(Ordering::SeqCst) && state.launched.load(Ordering::SeqCst) != seq {
            state.launched.store(seq, Ordering::SeqCst);
            if let Some(window) = overlay_window(app) { show_overlay_surface(app, &window); }
            spawn_ack_watchdog(app.clone(), seq, ACK_NOTREADY_MS);
        }
        let _ = payload;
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

pub fn launch_payload_from(lang: Option<String>, theme: Option<String>) -> Value {
    let mut out = serde_json::Map::new();
    if let Some(lang) = lang.filter(|value| value == "fr" || value == "en") {
        out.insert("lang".into(), json!(lang));
    }
    if let Some(theme) = theme.filter(|value| value == "light" || value == "dark") {
        out.insert("theme".into(), json!(theme));
    }
    Value::Object(out)
}

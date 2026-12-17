//! Two-window native shell: the normal Forma app window ("main") and the on-demand transparent
//! real-desktop overlay ("overlay", loading overlay.html). Launching a real desktop hides the
//! app window and reveals the overlay with the twin-flame curtain; "Masquer" returns to the app.
use std::sync::atomic::Ordering;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::input;
use crate::OverlayState;

pub const MAIN_LABEL: &str = "main";
pub const OVERLAY_LABEL: &str = "overlay";

pub fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN_LABEL)
}

pub fn overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(OVERLAY_LABEL)
}

fn fit_to_work_area(window: &WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else {
        return;
    };
    let area = monitor.work_area();
    let _ = window.set_position(PhysicalPosition::new(area.position.x, area.position.y));
    let _ = window.set_size(PhysicalSize::new(area.size.width, area.size.height));
}

/// Shows the normal app window and puts the overlay back to sleep (curtain only).
pub fn show_app(app: &AppHandle) {
    if let Some(overlay) = overlay_window(app) {
        let _ = overlay.set_ignore_cursor_events(true);
        let _ = overlay.hide();
        let _ = overlay.eval("window.dispatchEvent(new CustomEvent('forma-hide'));");
    }
    if let Some(state) = app.try_state::<OverlayState>() {
        state.visible.store(false, Ordering::SeqCst);
        state.hit.ignoring.store(true, Ordering::Relaxed);
        state.hit.over_hit.store(false, Ordering::Relaxed);
    }
    if let Some(window) = main_window(app) {
        let _ = window.unminimize();
        #[cfg(target_os = "macos")]
        let _ = app.show();
        if let Err(err) = window.show() {
            eprintln!("[app] show failed: {err}");
        }
        if let Err(err) = window.set_focus() {
            eprintln!("[app] focus failed: {err}");
        }
    }
}

/// "Masquer" in the overlay dock: hide the real desktop and return to the Forma app window.
pub fn leave_overlay(app: &AppHandle) {
    show_app(app);
}

fn overlay_url() -> WebviewUrl {
    #[cfg(debug_assertions)]
    {
        WebviewUrl::External(
            "http://127.0.0.1:5179/overlay.html"
                .parse()
                .expect("valid dev overlay url"),
        )
    }
    #[cfg(not(debug_assertions))]
    {
        WebviewUrl::App("overlay.html".into())
    }
}

fn ensure_overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(window) = overlay_window(app) {
        return Some(window);
    }
    let built = WebviewWindowBuilder::new(app, OVERLAY_LABEL, overlay_url())
        .title("Forma Desktop")
        .inner_size(800.0, 600.0)
        .position(0.0, 0.0)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .closable(false)
        .visible(false)
        .focused(false)
        .accept_first_mouse(true)
        .visible_on_all_workspaces(true)
        .build();
    let window = match built {
        Ok(window) => window,
        Err(err) => {
            eprintln!("[overlay] window creation failed: {err}");
            return None;
        }
    };
    fit_to_work_area(&window);
    let _ = window.set_ignore_cursor_events(true);
    if let Some(state) = app.try_state::<OverlayState>() {
        state.ready.store(false, Ordering::SeqCst);
    }
    Some(window)
}

fn dispatch_launch(app: &AppHandle, payload: &Value) {
    if let Some(window) = overlay_window(app) {
        // Escape line separators so the JSON literal stays valid in every JS engine.
        let raw = payload
            .to_string()
            .replace('\u{2028}', "\\u2028")
            .replace('\u{2029}', "\\u2029");
        let script = format!("window.dispatchEvent(new CustomEvent('forma-launch',{{detail:{raw}}}));");
        if let Err(err) = window.eval(&script) {
            eprintln!("[overlay] launch dispatch failed: {err}");
        }
    }
}

fn reveal_overlay(app: &AppHandle, window: &WebviewWindow, payload: Option<&Value>) {
    if let Some(main) = main_window(app) {
        let _ = main.hide();
    }
    let _ = window.unminimize();
    let _ = window.set_always_on_top(true);
    #[cfg(target_os = "macos")]
    let _ = app.show();
    if let Err(err) = window.show() {
        eprintln!("[overlay] show failed: {err}");
    }
    if let Err(err) = window.set_focus() {
        eprintln!("[overlay] focus failed: {err}");
    }
    if let Some(state) = app.try_state::<OverlayState>() {
        state.visible.store(true, Ordering::SeqCst);
    }
    input::start(app.clone());
    if let Some(payload) = payload {
        dispatch_launch(app, payload);
    }
}

/// Enters the real-desktop overlay mode: hides the app window, creates the overlay window on
/// demand, and either dispatches the launch payload or parks it until `overlay_ready`.
pub fn enter_overlay(app: &AppHandle, payload: Value) {
    let Some(state) = app.try_state::<OverlayState>() else {
        return;
    };
    let Some(window) = ensure_overlay_window(app) else {
        return;
    };
    {
        let Ok(mut slot) = state.pending.lock() else {
            return;
        };
        if !state.ready.load(Ordering::SeqCst) {
            *slot = Some(payload);
            drop(slot);
            if let Some(main) = main_window(app) {
                let _ = main.hide();
            }
            return;
        }
    }
    reveal_overlay(app, &window, Some(&payload));
}

/// Called by overlay.html once the launch curtain is mounted. Returns the pending payload (or
/// null when nobody asked for the real desktop): null keeps the overlay window hidden.
pub fn overlay_ready(app: &AppHandle, state: &OverlayState) -> Option<Value> {
    let pending = {
        let Ok(mut slot) = state.pending.lock() else {
            return None;
        };
        state.ready.store(true, Ordering::SeqCst);
        slot.take()
    };
    input::start(app.clone());
    if let Some(payload) = pending.as_ref() {
        if let Some(window) = overlay_window(app) {
            reveal_overlay(app, &window, None);
        }
        // The page receives the payload as the return value of `overlay_ready`.
        let _ = payload;
    }
    pending
}

pub fn diag(app: &AppHandle) -> Value {
    let Some(state) = app.try_state::<OverlayState>() else {
        return json!({ "ok": false });
    };
    let overlay = overlay_window(app);
    let main = main_window(app);
    let visible = overlay
        .as_ref()
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    let app_visible = main
        .as_ref()
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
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

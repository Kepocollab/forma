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

fn cache_geometry(app: &AppHandle, window: &WebviewWindow) {
    if let (Ok(pos), Ok(scale)) = (window.outer_position(), window.scale_factor()) {
        if let Some(state) = app.try_state::<OverlayState>() {
            state.hit.set_geometry(pos.x as f64, pos.y as f64, scale);
        }
    }
}

fn fit_to_work_area(app: &AppHandle, window: &WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else {
        return;
    };
    let area = monitor.work_area();
    let _ = window.set_position(PhysicalPosition::new(area.position.x, area.position.y));
    let _ = window.set_size(PhysicalSize::new(area.size.width, area.size.height));
    cache_geometry(app, window);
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
    let no_focus = crate::env_flag("FORMA_NO_FOCUS");
    if let Some(window) = main_window(app) {
        if no_focus {
            let win = window.clone();
            let _ = app.run_on_main_thread(move || {
                let _ = win.unminimize();
                let _ = win.show();
            });
        } else {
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

/// macOS: let the overlay appear over full-screen apps and every Space (CanJoinAllSpaces is
/// already set by Tauri; FullScreenAuxiliary is the missing collection behavior bit).
#[cfg(target_os = "macos")]
fn mark_fullscreen_auxiliary(window: &WebviewWindow) {
    use std::ffi::{c_char, c_void};
    type Id = *mut c_void;
    extern "C" {
        fn sel_registerName(name: *const c_char) -> *mut c_void;
        fn objc_msgSend();
    }
    let Ok(ns_window) = window.ns_window() else {
        return;
    };
    if ns_window.is_null() {
        return;
    }
    const FULL_SCREEN_AUXILIARY: usize = 1 << 8;
    unsafe {
        let get_sel = sel_registerName(b"collectionBehavior\0".as_ptr() as *const c_char);
        let set_sel = sel_registerName(b"setCollectionBehavior:\0".as_ptr() as *const c_char);
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let get: extern "C" fn(Id, *mut c_void) -> usize = std::mem::transmute(msg);
        let set: extern "C" fn(Id, *mut c_void, usize) = std::mem::transmute(msg);
        let current = get(ns_window.cast(), get_sel);
        set(ns_window.cast(), set_sel, current | FULL_SCREEN_AUXILIARY);
    }
}

#[cfg(target_os = "macos")]
fn order_front_without_focus(window: &WebviewWindow) {
    use std::ffi::{c_char, c_void};
    type Id = *mut c_void;
    extern "C" {
        fn sel_registerName(name: *const c_char) -> *mut c_void;
        fn objc_msgSend();
    }
    let Ok(ns_window) = window.ns_window() else {
        return;
    };
    if ns_window.is_null() {
        return;
    }
    const FULL_SCREEN_AUXILIARY: usize = 1 << 8;
    const STATIONARY: usize = 1 << 4;
    const IGNORES_CYCLE: usize = 1 << 6;
    unsafe {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let get: extern "C" fn(Id, *mut c_void) -> usize = std::mem::transmute(msg);
        let set: extern "C" fn(Id, *mut c_void, usize) = std::mem::transmute(msg);
        let ord: extern "C" fn(Id, *mut c_void) = std::mem::transmute(msg);
        let sel_get = sel_registerName(b"collectionBehavior\0".as_ptr() as *const c_char);
        let sel_set = sel_registerName(b"setCollectionBehavior:\0".as_ptr() as *const c_char);
        let current = get(ns_window.cast(), sel_get);
        set(
            ns_window.cast(),
            sel_set,
            current | FULL_SCREEN_AUXILIARY | STATIONARY | IGNORES_CYCLE,
        );
        let sel_level = sel_registerName(b"setLevel:\0".as_ptr() as *const c_char);
        let set_level: extern "C" fn(Id, *mut c_void, isize) = std::mem::transmute(msg);
        set_level(ns_window.cast(), sel_level, 25);
        let sel_order = sel_registerName(b"orderFrontRegardless\0".as_ptr() as *const c_char);
        ord(ns_window.cast(), sel_order);
    }
}

#[cfg(target_os = "macos")]
fn show_without_focus(app: &AppHandle, window: &WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.set_always_on_top(true);
    if let Err(err) = window.show() {
        eprintln!("[overlay] show failed: {err}");
    }
    order_front_without_focus(window);
    cache_geometry(app, window);
}

fn ensure_overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(window) = overlay_window(app) {
        return Some(window);
    }
    let mut builder = WebviewWindowBuilder::new(app, OVERLAY_LABEL, overlay_url())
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
        .visible_on_all_workspaces(true);
    if crate::env_flag("FORMA_NATIVE_DIAG") {
        builder = builder.initialization_script("window.__FORMA_NATIVE_DIAG__ = true;");
        if std::env::var("FORMA_LIVE_SNAPSHOTS").is_ok_and(|v| v == "1") {
            builder = builder.initialization_script("window.__FORMA_NATIVE_SNAPSHOTS__ = true;");
        }
    }
    let built = builder.build();
    let window = match built {
        Ok(window) => window,
        Err(err) => {
            eprintln!("[overlay] window creation failed: {err}");
            return None;
        }
    };
    fit_to_work_area(app, &window);
    #[cfg(target_os = "macos")]
    {
        let win = window.clone();
        let _ = app.run_on_main_thread(move || mark_fullscreen_auxiliary(&win));
    }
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
    let no_focus = crate::env_flag("FORMA_NO_FOCUS");
    if no_focus {
        #[cfg(target_os = "macos")]
        {
            let win = window.clone();
            let app_handle = app.clone();
            let _ = app.run_on_main_thread(move || show_without_focus(&app_handle, &win));
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = window.show();
        }
    } else {
        cache_geometry(app, window);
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
        cache_geometry(app, window);
    }
    // The opaque curtain is already painted: cover the screen before hiding the app window.
    if let Some(main) = main_window(app) {
        let _ = main.hide();
    }
    if let Some(state) = app.try_state::<OverlayState>() {
        state.visible.store(true, Ordering::SeqCst);
    }
    input::start(app.clone());
    if let Some(payload) = payload {
        dispatch_launch(app, payload);
    }
}

/// Builds the hidden overlay window at startup so overlay.html, the WebGL fire program and the
/// curtain are ready before the first "Tester en réel" click (smooth flame, zero load gap).
pub fn prewarm(app: &AppHandle) {
    let _ = ensure_overlay_window(app);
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
            // A hidden background WKWebView may defer loading overlay.html; show the window
            // immediately (transparent, click-through, app stays beneath) so the page boots,
            // paints its curtain and calls overlay_ready, which then reveals and hides the app.
            if let Some(win) = overlay_window(app) {
                if crate::env_flag("FORMA_NO_FOCUS") {
                    #[cfg(target_os = "macos")]
                    {
                        let app_handle = app.clone();
                        let _ = app.run_on_main_thread(move || show_without_focus(&app_handle, &win));
                    }
                    #[cfg(not(target_os = "macos"))]
                    let _ = win.show();
                } else {
                    let _ = win.show();
                }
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

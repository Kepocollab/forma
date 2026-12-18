//! Tauri commands exposing real macOS app windows (CoreGraphics) and their readable content
//! (Accessibility). JavaScript merges them with the overlay's own windows so Trait can link
//! to any real window behind the transparent overlay, not just Forma's simulated ones.
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

#[cfg(target_os = "macos")]
const BLOCKLIST: &[&str] = &[
    "WindowManager", "Dock", "Control Center", "Spotlight", "Notification Center",
    "SystemUIServer", "Window Server", "Wallpaper", "TextInputMenuAgent",
];

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn cache_geometry(app: &AppHandle, window: &tauri::WebviewWindow) {
    if let (Ok(pos), Ok(scale)) = (window.outer_position(), window.scale_factor()) {
        if let Some(state) = app.try_state::<crate::OverlayState>() {
            state.hit.set_geometry(pos.x as f64, pos.y as f64, scale);
        }
    }
}

fn fit_to_work_area(app: &AppHandle, window: &tauri::WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else { return; };
    let area = monitor.work_area();
    let _ = window.set_position(tauri::PhysicalPosition::new(area.position.x, area.position.y));
    let _ = window.set_size(tauri::PhysicalSize::new(area.size.width, area.size.height));
    cache_geometry(app, window);
}

fn overlay_url() -> tauri::WebviewUrl {
    #[cfg(debug_assertions)]
    {
        tauri::WebviewUrl::External("http://127.0.0.1:5179/overlay.html".parse().expect("valid dev overlay url"))
    }
    #[cfg(not(debug_assertions))]
    {
        tauri::WebviewUrl::App("overlay.html".into())
    }
}

#[cfg(target_os = "macos")]
fn show_without_focus(app: &AppHandle, window: &tauri::WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.set_always_on_top(true);
    if let Err(err) = window.show() { eprintln!("[overlay] show failed: {err}"); }
    order_front_without_focus(window);
    cache_geometry(app, window);
}

/// Builds the hidden overlay window on demand (prewarmed at startup).
pub fn ensure_overlay_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(window) = crate::overlay::overlay_window(app) {
        return Some(window);
    }
    let mut builder = tauri::WebviewWindowBuilder::new(app, crate::overlay::OVERLAY_LABEL, overlay_url())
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
    let Ok(window) = builder.build().inspect_err(|err| eprintln!("[overlay] window creation failed: {err}")) else {
        return None;
    };
    fit_to_work_area(app, &window);
    #[cfg(target_os = "macos")]
    {
        let win = window.clone();
        let _ = app.run_on_main_thread(move || mark_fullscreen_auxiliary(&win));
    }
    let _ = window.set_ignore_cursor_events(true);
    if let Some(state) = app.try_state::<crate::OverlayState>() {
        state.ready.store(false, std::sync::atomic::Ordering::SeqCst);
    }
    Some(window)
}

/// Shows/focuses the transparent overlay without hiding main yet: JS paints the cover, then acks.
pub fn show_overlay_surface(app: &AppHandle, window: &tauri::WebviewWindow) {
    if crate::env_flag("FORMA_NO_FOCUS") {
        #[cfg(target_os = "macos")]
        {
            let (win, app_handle) = (window.clone(), app.clone());
            let _ = app.run_on_main_thread(move || show_without_focus(&app_handle, &win));
        }
        #[cfg(not(target_os = "macos"))]
        let _ = window.show();
        return;
    }
    cache_geometry(app, window);
    let _ = window.unminimize();
    let _ = window.set_always_on_top(true);
    #[cfg(target_os = "macos")]
    let _ = app.show();
    if let Err(err) = window.show() { eprintln!("[overlay] show failed: {err}"); }
    if let Err(err) = window.set_focus() { eprintln!("[overlay] focus failed: {err}"); }
    cache_geometry(app, window);
}

#[cfg(target_os = "macos")]
fn overlay_view(app: &AppHandle) -> Option<(f64, f64, f64, f64)> {
    let overlay = crate::overlay::overlay_window(app)?;
    let pos = overlay.outer_position().ok()?;
    let size = overlay.outer_size().ok()?;
    let scale = overlay.scale_factor().ok()?;
    if scale <= 0.0 {
        return None;
    }
    Some((
        pos.x as f64 / scale,
        pos.y as f64 / scale,
        size.width as f64 / scale,
        size.height as f64 / scale,
    ))
}

/// Lists real on-screen app windows in overlay CSS coordinates, clipped to the overlay viewport.
pub fn list(app: &AppHandle) -> Value {
    #[cfg(target_os = "macos")]
    {
        let trusted = crate::ax_read::trusted();
        let Some((ox, oy, vw, vh)) = overlay_view(app) else {
            return json!({ "windows": [], "trusted": trusted });
        };
        let own_pid = std::process::id() as i64;
        let mut windows = Vec::new();
        for w in crate::macos_cf::list_app_windows() {
            if w.pid == own_pid || BLOCKLIST.contains(&w.owner.as_str()) {
                continue;
            }
            let left = (w.x - ox).max(0.0);
            let top = (w.y - oy).max(0.0);
            let right = (w.x + w.w - ox).min(vw);
            let bottom = (w.y + w.h - oy).min(vh);
            let cw = right - left;
            let ch = bottom - top;
            if cw < 120.0 || ch < 80.0 {
                continue;
            }
            windows.push(json!({
                "id": format!("real-{}", w.number),
                "app": w.owner,
                "title": w.name,
                "pid": w.pid,
                "windowId": w.number,
                "x": round1(left),
                "y": round1(top),
                "w": round1(cw),
                "h": round1(ch),
            }));
        }
        json!({ "windows": windows, "trusted": trusted })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        json!({ "windows": [], "trusted": false })
    }
}

/// macOS: lets the overlay appear over full-screen apps and every Space (CanJoinAllSpaces is
/// already set by Tauri; FullScreenAuxiliary is the missing collection behavior bit).
#[cfg(target_os = "macos")]
pub fn mark_fullscreen_auxiliary(window: &tauri::WebviewWindow) {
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

/// macOS: brings the overlay above everything without activating Forma or stealing focus.
#[cfg(target_os = "macos")]
pub fn order_front_without_focus(window: &tauri::WebviewWindow) {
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

/// Reads visible text blocks of one real window via Accessibility, relative to its clipped box.
pub fn read(app: &AppHandle, pid: i64, window_id: i64) -> Value {
    #[cfg(target_os = "macos")]
    {
        let Some(cg) = crate::macos_cf::window_by_id(window_id) else {
            return json!({ "trusted": crate::ax_read::trusted(), "reason": "window_gone", "blocks": [] });
        };
        let res = crate::ax_read::read_window(pid as i32, (cg.x, cg.y, cg.w, cg.h));
        let Some((ox, oy, vw, vh)) = overlay_view(app) else {
            return json!({ "trusted": res.trusted, "reason": "overlay_missing", "blocks": [] });
        };
        let vis_left = (cg.x - ox).max(0.0) + ox;
        let vis_top = (cg.y - oy).max(0.0) + oy;
        let vis_w = ((cg.x + cg.w - ox).min(vw) - (cg.x - ox).max(0.0)).max(0.0);
        let vis_h = ((cg.y + cg.h - oy).min(vh) - (cg.y - oy).max(0.0)).max(0.0);
        let dx = vis_left - cg.x;
        let dy = vis_top - cg.y;
        let mut blocks = Vec::new();
        for (i, b) in res.blocks.iter().enumerate() {
            let x0 = (b.x - dx).max(0.0);
            let y0 = (b.y - dy).max(0.0);
            let x1 = (b.x - dx + b.w).min(vis_w);
            let y1 = (b.y - dy + b.h).min(vis_h);
            if x1 - x0 < 4.0 || y1 - y0 < 4.0 {
                continue;
            }
            blocks.push(json!({
                "id": format!("b{}", i + 1),
                "text": b.text,
                "x": round1(x0),
                "y": round1(y0),
                "w": round1(x1 - x0),
                "h": round1(y1 - y0),
                "role": b.role,
            }));
            if blocks.len() >= 60 {
                break;
            }
        }
        json!({
            "trusted": res.trusted,
            "reason": res.reason,
            "title": res.title,
            "app": cg.owner,
            "windowId": window_id,
            "blocks": blocks,
        })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, pid, window_id);
        json!({ "trusted": false, "reason": "unsupported", "blocks": [] })
    }
}

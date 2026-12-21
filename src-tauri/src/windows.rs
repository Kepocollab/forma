//! Tauri commands exposing real OS app windows (macOS CoreGraphics/AX & Windows Win32) and
//! overlay window lifecycle. JavaScript merges them with the overlay's own windows so Trait can
//! link to any real window behind the transparent overlay, not just Forma's simulated ones.
#[path = "windows_monitor.rs"]
mod monitor;

use std::sync::atomic::Ordering;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

pub(crate) use monitor::{
    cache_geometry_on_main, fit_to_work_area, fit_to_work_area_sync, overlay_viewport, sync_work_area_if_changed,
};

#[cfg(target_os = "macos")]
const BLOCKLIST: &[&str] = &[
    "WindowManager", "Dock", "Control Center", "ControlCenter", "Spotlight", "Notification Center", "NotificationCenter",
    "UserNotificationCenter", "SystemUIServer", "Window Server", "Wallpaper", "TextInputMenuAgent", "loginwindow",
    "CoreServicesUIAgent", "UniversalControl", "TextInputSwitcher", "AutoFill", "OSDUIHelper", "PAH_Extension",
    "screencaptureui", "corespotlightd", "CoreLocationAgent", "CursorUIViewService", "Open and Save Panel Service",
];

#[cfg(target_os = "macos")]
fn round1(v: f64) -> f64 { (v * 10.0).round() / 10.0 }

fn overlay_url() -> tauri::WebviewUrl {
    #[cfg(debug_assertions)]
    { tauri::WebviewUrl::External("http://127.0.0.1:5179/overlay.html".parse().expect("valid dev overlay url")) }
    #[cfg(not(debug_assertions))]
    { tauri::WebviewUrl::App("overlay.html".into()) }
}

/// Builds the hidden overlay window on demand (prewarmed at startup).
pub fn ensure_overlay_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(window) = crate::overlay::overlay_window(app) { return Some(window); }
    let mut builder = tauri::WebviewWindowBuilder::new(app, crate::overlay::OVERLAY_LABEL, overlay_url())
        .title("TRAIT Desktop").inner_size(800.0, 600.0).position(0.0, 0.0).transparent(true).decorations(false)
        .shadow(false).always_on_top(cfg!(not(target_os = "macos"))).skip_taskbar(true).resizable(false).maximizable(false)
        .minimizable(false).closable(false).visible(false).focused(false).accept_first_mouse(true).visible_on_all_workspaces(true);
    if crate::env_flag("FORMA_NATIVE_DIAG") {
        builder = builder.initialization_script("window.__FORMA_NATIVE_DIAG__ = true;");
        if std::env::var("FORMA_LIVE_SNAPSHOTS").is_ok_and(|v| v == "1") {
            builder = builder.initialization_script("window.__FORMA_NATIVE_SNAPSHOTS__ = true;");
            let tmp = std::env::temp_dir();
            if let Ok(dir) = serde_json::to_string(&tmp.to_string_lossy()) {
                builder = builder.initialization_script(format!("window.__FORMA_SNAPSHOT_DIR__ = {dir};"));
            }
        }
    }
    let Ok(window) = builder.build().inspect_err(|err| eprintln!("[overlay] window creation failed: {err}")) else { return None; };
    let (app_m, win) = (app.clone(), window.clone());
    let _ = app.run_on_main_thread(move || {
        monitor::fit_to_work_area_on_main(&app_m, &win);
        #[cfg(target_os = "macos")]
        crate::overlay_macos::apply_overlay_style(&win);
        #[cfg(target_os = "windows")]
        if crate::env_flag("FORMA_NO_FOCUS") { crate::windows_win32::apply_no_activate_style(&win); }
        monitor::cache_geometry_on_main(&app_m, &win);
    });
    let _ = window.set_ignore_cursor_events(true);
    if let Some(state) = app.try_state::<crate::OverlayState>() { state.ready.store(false, Ordering::SeqCst); }
    Some(window)
}

/// Atomically fits, styles (level 25, stationary, hidesOnDeactivate=NO) and shows the overlay.
pub fn show_overlay_surface(app: &AppHandle, window: &tauri::WebviewWindow) {
    let focus = !crate::env_flag("FORMA_NO_FOCUS");
    let (app_m, win) = (app.clone(), window.clone());
    let _ = app.run_on_main_thread(move || {
        monitor::fit_to_work_area_on_main(&app_m, &win);
        #[cfg(target_os = "macos")]
        crate::overlay_macos::show_overlay_front(&win, focus);
        #[cfg(not(target_os = "macos"))]
        {
            let _ = win.unminimize();
            #[cfg(target_os = "windows")]
            if !focus { crate::windows_win32::apply_no_activate_style(&win); }
            let _ = win.set_always_on_top(true);
            if let Err(err) = win.show() { eprintln!("[overlay] show failed: {err}"); }
            if focus { if let Err(err) = win.set_focus() { eprintln!("[overlay] focus failed: {err}"); } }
        }
        monitor::cache_geometry_on_main(&app_m, &win);
    });
}

/// Reasserts level-25 front ordering while the overlay is active (e.g. after `main.hide()`).
pub fn reassert_overlay_front(app: &AppHandle) {
    let Some(window) = crate::overlay::overlay_window(app) else { return; };
    let focus = !crate::env_flag("FORMA_NO_FOCUS");
    let (app_m, win) = (app.clone(), window);
    let _ = app.run_on_main_thread(move || {
        let Some(state) = app_m.try_state::<crate::OverlayState>() else { return; };
        if !state.visible.load(Ordering::SeqCst) || state.ret.busy() { return; }
        monitor::fit_to_work_area_on_main(&app_m, &win);
        #[cfg(target_os = "macos")]
        crate::overlay_macos::show_overlay_front(&win, focus);
        #[cfg(not(target_os = "macos"))]
        {
            #[cfg(target_os = "windows")]
            if !focus { crate::windows_win32::apply_no_activate_style(&win); }
            let _ = win.set_always_on_top(true);
            if focus { let _ = win.set_focus(); }
        }
        monitor::cache_geometry_on_main(&app_m, &win);
    });
}

/// Guarded focus IPC: never steals focus in `FORMA_NO_FOCUS` or resurrects a returning/hidden overlay.
pub fn focus_overlay(app: &AppHandle) {
    if crate::env_flag("FORMA_NO_FOCUS") { return; }
    let Some(state) = app.try_state::<crate::OverlayState>() else { return; };
    if !state.visible.load(Ordering::SeqCst) || state.ret.busy() { return; }
    let Some(window) = crate::overlay::overlay_window(app) else { return; };
    let (app_m, win) = (app.clone(), window);
    let _ = app.run_on_main_thread(move || {
        let Some(state) = app_m.try_state::<crate::OverlayState>() else { return; };
        if !state.visible.load(Ordering::SeqCst) || state.ret.busy() { return; }
        #[cfg(target_os = "macos")]
        crate::overlay_macos::focus_overlay_window(&win);
        #[cfg(not(target_os = "macos"))]
        if !win.is_focused().unwrap_or(false) { let _ = win.set_focus(); }
    });
}

pub fn on_window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    match (window.label(), event) {
        (crate::overlay::MAIN_LABEL, tauri::WindowEvent::CloseRequested { api, .. }) => {
            #[cfg(target_os = "windows")]
            {
                let overlay_visible = window
                    .app_handle()
                    .try_state::<crate::OverlayState>()
                    .is_some_and(|s| s.visible.load(Ordering::SeqCst));
                if !overlay_visible {
                    window.app_handle().exit(0);
                    return;
                }
            }
            api.prevent_close();
            let _ = window.hide();
        }
        (
            crate::overlay::OVERLAY_LABEL,
            tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. },
        ) => {
            let app = window.app_handle();
            if let Some(ow) = crate::overlay::overlay_window(app) { monitor::cache_geometry_on_main(app, &ow); }
        }
        _ => {}
    }
}

#[cfg(target_os = "macos")]
pub fn on_reopen(app: &AppHandle) {
    let keep_overlay = app
        .try_state::<crate::OverlayState>()
        .is_some_and(|s| s.visible.load(Ordering::SeqCst) && !s.ret.busy());
    if keep_overlay { reassert_overlay_front(app); } else { crate::overlay::show_app(app); }
}

/// Lists real on-screen app windows in overlay CSS coordinates, keeping an alive linked window.
pub fn list(app: &AppHandle, linked_id: Option<i64>) -> Value {
    #[cfg(target_os = "macos")]
    {
        let trusted = crate::ax_read::trusted();
        let Some(v) = monitor::overlay_viewport(app) else { return json!({ "windows": [], "trusted": trusted }); };
        let (ox, oy, vw, vh) = (v.x / v.scale, v.y / v.scale, v.w / v.scale, v.h / v.scale);
        let own_pid = std::process::id() as i64;
        let mut windows = Vec::new();
        let mut has_linked = false;
        let mut push_win = |w: &crate::macos_cf::CgWindow, keep_thin: bool| -> bool {
            if w.pid == own_pid || BLOCKLIST.contains(&w.owner.as_str()) { return false; }
            let is_linked = linked_id == Some(w.number);
            if !w.on_screen { return false; }
            let (raw_x, raw_y, raw_w, raw_h) = (w.x - ox, w.y - oy, w.w, w.h);
            let (left, top) = (raw_x.max(0.0), raw_y.max(0.0));
            let (cw, ch) = ((raw_x + raw_w).min(vw) - left, (raw_y + raw_h).min(vh) - top);
            let thin_chrome = w.name.is_empty() && ch < 160.0 && cw > ch * 4.0;
            if !is_linked && (cw < 120.0 || ch < 80.0 || (!keep_thin && (ch < 130.0 || thin_chrome))) { return false; }
            if is_linked && (cw < 40.0 || ch < 40.0) { return false; }
            windows.push(json!({
                "id": format!("real-{}", w.number), "app": w.owner, "title": w.name, "pid": w.pid, "windowId": w.number,
                "x": round1(left), "y": round1(top), "w": round1(cw), "h": round1(ch),
                "rawX": round1(raw_x), "rawY": round1(raw_y), "rawW": round1(raw_w), "rawH": round1(raw_h),
                "onScreen": w.on_screen,
            }));
            is_linked
        };
        for w in crate::macos_cf::list_app_windows() {
            if push_win(&w, linked_id == Some(w.number)) { has_linked = true; }
        }
        if let Some(lid) = linked_id.filter(|_| !has_linked) {
            if let Some(alive) = crate::macos_cf::window_alive(lid) { push_win(&alive, true); }
        }
        json!({ "windows": windows, "trusted": trusted })
    }
    #[cfg(target_os = "windows")]
    {
        let Some(v) = monitor::overlay_viewport(app) else { return json!({ "windows": [], "trusted": true }); };
        crate::windows_win32::list(v, linked_id)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, linked_id);
        json!({ "windows": [], "trusted": false })
    }
}

/// Reads visible text blocks of one real window, relative to its clipped overlay box.
pub fn read(app: &AppHandle, pid: i64, window_id: i64) -> Value {
    #[cfg(target_os = "macos")]
    {
        let Some(cg) = crate::macos_cf::window_by_id(window_id).or_else(|| crate::macos_cf::window_alive(window_id)) else {
            return json!({ "trusted": crate::ax_read::trusted(), "reason": "window_gone", "blocks": [] });
        };
        if pid > 0 && cg.pid != pid {
            return json!({ "trusted": crate::ax_read::trusted(), "reason": "window_gone", "blocks": [] });
        }
        if !cg.on_screen {
            return json!({ "trusted": crate::ax_read::trusted(), "reason": "window_offscreen", "blocks": [] });
        }
        let target_wid = u32::try_from(cg.number).ok().filter(|&n| n > 0);
        let res = crate::ax_read::read_window_for_id(cg.pid as i32, target_wid, (cg.x, cg.y, cg.w, cg.h), &cg.name);
        let Some(v) = monitor::overlay_viewport(app) else {
            return json!({ "trusted": res.trusted, "reason": "overlay_missing", "blocks": [] });
        };
        let (ox, oy, vw, vh) = (v.x / v.scale, v.y / v.scale, v.w / v.scale, v.h / v.scale);
        let (vis_left, vis_top) = ((cg.x - ox).max(0.0) + ox, (cg.y - oy).max(0.0) + oy);
        let vis_w = ((cg.x + cg.w - ox).min(vw) - (cg.x - ox).max(0.0)).max(0.0);
        let vis_h = ((cg.y + cg.h - oy).min(vh) - (cg.y - oy).max(0.0)).max(0.0);
        let (dx, dy) = (vis_left - cg.x, vis_top - cg.y);
        let mut blocks = Vec::new();
        for (i, b) in res.blocks.iter().enumerate() {
            let (x0, y0) = ((b.x - dx).max(0.0), (b.y - dy).max(0.0));
            let (x1, y1) = ((b.x - dx + b.w).min(vis_w), (b.y - dy + b.h).min(vis_h));
            if x1 - x0 < 4.0 || y1 - y0 < 4.0 { continue; }
            blocks.push(json!({
                "id": format!("b{}", i + 1), "text": b.text,
                "x": round1(x0), "y": round1(y0), "w": round1(x1 - x0), "h": round1(y1 - y0), "role": b.role,
            }));
            if blocks.len() >= 60 { break; }
        }
        json!({
            "trusted": res.trusted, "reason": res.reason, "title": res.title, "app": cg.owner,
            "windowId": window_id, "secureHit": res.secure_hit, "blocks": blocks,
        })
    }
    #[cfg(target_os = "windows")]
    {
        let Some(v) = monitor::overlay_viewport(app) else {
            return json!({ "trusted": true, "reason": "overlay_missing", "blocks": [] });
        };
        crate::windows_win32::read_window_win32(window_id, pid, v)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, pid, window_id);
        json!({ "trusted": false, "reason": "unsupported", "blocks": [] })
    }
}

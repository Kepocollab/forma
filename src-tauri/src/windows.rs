//! Tauri commands exposing real macOS app windows (CoreGraphics) and their readable content
//! (Accessibility). JavaScript merges them with the overlay's own windows so Trait can link
//! to any real window behind the transparent overlay, not just Forma's simulated ones.
use std::sync::atomic::Ordering;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

#[cfg(target_os = "macos")]
const BLOCKLIST: &[&str] = &[
    "WindowManager", "Dock", "Control Center", "Spotlight", "Notification Center", "SystemUIServer", "Window Server",
    "Wallpaper", "TextInputMenuAgent", "loginwindow", "CoreServicesUIAgent", "UniversalControl", "TextInputSwitcher", "AutoFill", "OSDUIHelper", "PAH_Extension", "screencaptureui",
];

fn round1(v: f64) -> f64 { (v * 10.0).round() / 10.0 }

fn cache_geometry(app: &AppHandle, window: &tauri::WebviewWindow) {
    if let (Ok(pos), Ok(size), Ok(scale)) = (window.outer_position(), window.outer_size(), window.scale_factor()) {
        if let Some(state) = app.try_state::<crate::OverlayState>() {
            state.hit.set_geometry(pos.x as f64, pos.y as f64, size.width as f64, size.height as f64, scale);
        }
    }
}

pub(crate) fn cache_geometry_on_main(app: &AppHandle, window: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    if let Some((x, y, w, h, scale)) = crate::overlay_macos::read_frame_cached(window) {
        if let Some(state) = app.try_state::<crate::OverlayState>() {
            state.hit.set_geometry(x, y, w, h, scale);
        }
        return;
    }
    cache_geometry(app, window);
}

fn active_monitor(app: &AppHandle, window: &tauri::WebviewWindow) -> Option<tauri::Monitor> {
    let overlay_visible = app.try_state::<crate::OverlayState>().is_some_and(|s| s.visible.load(Ordering::SeqCst));
    let main = crate::overlay::main_window(app);
    let main_visible = main.as_ref().and_then(|m| m.is_visible().ok()).unwrap_or(false);
    // Align the snapshot burn to main's display when entering; follow cursor once overlay is active.
    if !overlay_visible && main_visible {
        if let Some(m) = main.as_ref().and_then(|w| w.current_monitor().ok().flatten()) {
            return Some(m);
        }
    }
    #[cfg(target_os = "macos")]
    if let (Some((cx, cy)), Ok(monitors)) = (crate::overlay_macos::cursor_top_left(), window.available_monitors()) {
        if let Some(found) = monitors.into_iter().find(|m| {
            let s = m.scale_factor();
            if !s.is_finite() || s <= 0.0 { return false; }
            let (px, py) = (m.position().x as f64 / s, m.position().y as f64 / s);
            let (pw, ph) = (m.size().width as f64 / s, m.size().height as f64 / s);
            cx >= px && cx < px + pw && cy >= py && cy < py + ph
        }) {
            return Some(found);
        }
    }
    window.current_monitor().ok().flatten()
        .or_else(|| main.and_then(|m| m.current_monitor().ok().flatten()))
        .or_else(|| window.primary_monitor().ok().flatten())
}

fn fit_to_work_area_on_main(app: &AppHandle, window: &tauri::WebviewWindow) {
    let Some(monitor) = active_monitor(app, window) else { return; };
    let area = monitor.work_area();
    #[cfg(target_os = "macos")]
    {
        let s = monitor.scale_factor();
        let (lx, ly, lw, lh) = (area.position.x as f64 / s, area.position.y as f64 / s, area.size.width as f64 / s, area.size.height as f64 / s);
        if s.is_finite() && s > 0.0 && crate::overlay_macos::fit_frame_to_work_area(window, lx, ly, lw, lh) {
            cache_geometry_on_main(app, window);
            return;
        }
    }
    let _ = window.set_size(tauri::PhysicalSize::new(area.size.width, area.size.height));
    let _ = window.set_position(tauri::PhysicalPosition::new(area.position.x, area.position.y));
    cache_geometry_on_main(app, window);
}

pub(crate) fn fit_to_work_area(app: &AppHandle, window: &tauri::WebviewWindow) {
    let (app_m, win) = (app.clone(), window.clone());
    let _ = app.run_on_main_thread(move || fit_to_work_area_on_main(&app_m, &win));
}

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
        .title("Forma Desktop").inner_size(800.0, 600.0).position(0.0, 0.0).transparent(true).decorations(false)
        .shadow(false).always_on_top(cfg!(not(target_os = "macos"))).skip_taskbar(true).resizable(false).maximizable(false)
        .minimizable(false).closable(false).visible(false).focused(false).accept_first_mouse(true).visible_on_all_workspaces(true);
    if crate::env_flag("FORMA_NATIVE_DIAG") {
        builder = builder.initialization_script("window.__FORMA_NATIVE_DIAG__ = true;");
        if std::env::var("FORMA_LIVE_SNAPSHOTS").is_ok_and(|v| v == "1") {
            builder = builder.initialization_script("window.__FORMA_NATIVE_SNAPSHOTS__ = true;");
        }
    }
    let Ok(window) = builder.build().inspect_err(|err| eprintln!("[overlay] window creation failed: {err}")) else { return None; };
    let (app_m, win) = (app.clone(), window.clone());
    let _ = app.run_on_main_thread(move || {
        fit_to_work_area_on_main(&app_m, &win);
        #[cfg(target_os = "macos")]
        crate::overlay_macos::apply_overlay_style(&win);
        cache_geometry_on_main(&app_m, &win);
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
        fit_to_work_area_on_main(&app_m, &win);
        #[cfg(target_os = "macos")]
        crate::overlay_macos::show_overlay_front(&win, focus);
        #[cfg(not(target_os = "macos"))]
        {
            let _ = win.unminimize();
            let _ = win.set_always_on_top(true);
            if let Err(err) = win.show() { eprintln!("[overlay] show failed: {err}"); }
            if focus { if let Err(err) = win.set_focus() { eprintln!("[overlay] focus failed: {err}"); } }
        }
        cache_geometry_on_main(&app_m, &win);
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
        #[cfg(target_os = "macos")]
        crate::overlay_macos::show_overlay_front(&win, focus);
        #[cfg(not(target_os = "macos"))]
        {
            let _ = win.set_always_on_top(true);
            if focus { let _ = win.set_focus(); }
        }
        cache_geometry_on_main(&app_m, &win);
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
            api.prevent_close();
            let _ = window.hide();
        }
        (
            crate::overlay::OVERLAY_LABEL,
            tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. },
        ) => {
            let app = window.app_handle();
            if let Some(ow) = crate::overlay::overlay_window(app) { cache_geometry_on_main(app, &ow); }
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

#[cfg(target_os = "macos")]
fn overlay_view(app: &AppHandle) -> Option<(f64, f64, f64, f64)> {
    let overlay = crate::overlay::overlay_window(app)?;
    if let Some(v) = app.try_state::<crate::OverlayState>().and_then(|s| s.hit.viewport()) {
        return Some((v.x / v.scale, v.y / v.scale, v.w / v.scale, v.h / v.scale));
    }
    let (pos, size, scale) = (overlay.outer_position().ok()?, overlay.outer_size().ok()?, overlay.scale_factor().ok()?);
    if scale <= 0.0 || size.width == 0 || size.height == 0 { return None; }
    if let Some(state) = app.try_state::<crate::OverlayState>() {
        state.hit.set_geometry(pos.x as f64, pos.y as f64, size.width as f64, size.height as f64, scale);
    }
    Some((pos.x as f64 / scale, pos.y as f64 / scale, size.width as f64 / scale, size.height as f64 / scale))
}

/// Lists real on-screen app windows in overlay CSS coordinates, keeping an alive linked window.
pub fn list(app: &AppHandle, linked_id: Option<i64>) -> Value {
    #[cfg(target_os = "macos")]
    {
        let trusted = crate::ax_read::trusted();
        let Some((ox, oy, vw, vh)) = overlay_view(app) else { return json!({ "windows": [], "trusted": trusted }); };
        let own_pid = std::process::id() as i64;
        let mut windows = Vec::new();
        let mut has_linked = false;
        let mut push_win = |w: &crate::macos_cf::CgWindow, keep_thin: bool| -> bool {
            if w.pid == own_pid || BLOCKLIST.contains(&w.owner.as_str()) { return false; }
            let is_linked = linked_id == Some(w.number);
            if !is_linked && !w.on_screen { return false; }
            let (left, top) = ((w.x - ox).max(0.0), (w.y - oy).max(0.0));
            let (cw, ch) = ((w.x + w.w - ox).min(vw) - left, (w.y + w.h - oy).min(vh) - top);
            let thin_chrome = w.name.is_empty() && ch < 160.0 && cw > ch * 4.0;
            if !is_linked && (cw < 120.0 || ch < 80.0 || (!keep_thin && (ch < 130.0 || thin_chrome))) { return false; }
            let (rx, ry, rw, rh) = if is_linked && (cw < 120.0 || ch < 80.0) {
                (w.x - ox, w.y - oy, w.w, w.h)
            } else {
                (left, top, cw, ch)
            };
            windows.push(json!({
                "id": format!("real-{}", w.number), "app": w.owner, "title": w.name, "pid": w.pid, "windowId": w.number,
                "x": round1(rx), "y": round1(ry), "w": round1(rw), "h": round1(rh), "onScreen": w.on_screen,
            }));
            is_linked
        };
        for w in crate::macos_cf::list_app_windows() {
            if push_win(&w, linked_id == Some(w.number)) { has_linked = true; }
        }
        if let Some(lid) = linked_id {
            if !has_linked {
                if let Some(alive) = crate::macos_cf::window_alive(lid) { push_win(&alive, true); }
            }
        }
        json!({ "windows": windows, "trusted": trusted })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, linked_id);
        json!({ "windows": [], "trusted": false })
    }
}

/// Reads visible text blocks of one real window via Accessibility, relative to its clipped box.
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
        let res = crate::ax_read::read_window_titled(cg.pid as i32, (cg.x, cg.y, cg.w, cg.h), &cg.name);
        let Some((ox, oy, vw, vh)) = overlay_view(app) else {
            return json!({ "trusted": res.trusted, "reason": "overlay_missing", "blocks": [] });
        };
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
        json!({ "trusted": res.trusted, "reason": res.reason, "title": res.title, "app": cg.owner, "windowId": window_id, "blocks": blocks })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, pid, window_id);
        json!({ "trusted": false, "reason": "unsupported", "blocks": [] })
    }
}

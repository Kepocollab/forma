//! Monitor selection, work-area placement, and cached overlay viewport geometry.
//! Extracted from `windows.rs` to keep window commands concise and cross-platform.
use std::sync::atomic::Ordering;
use std::time::Duration;

use tauri::{AppHandle, Manager};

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
    #[cfg(target_os = "windows")]
    if let (Some((cx, cy)), Ok(monitors)) = (crate::windows_win32::cursor_pos_physical(), window.available_monitors()) {
        if let Some(found) = monitors.into_iter().find(|m| {
            let (p, sz) = (m.position(), m.size());
            crate::windows_win32_math::point_in_physical_rect(cx, cy, p.x, p.y, sz.width, sz.height)
        }) {
            return Some(found);
        }
    }
    window.current_monitor().ok().flatten()
        .or_else(|| main.and_then(|m| m.current_monitor().ok().flatten()))
        .or_else(|| window.primary_monitor().ok().flatten())
}

#[cfg(target_os = "macos")]
fn resolve_macos_work_area(app: &AppHandle, window: &tauri::WebviewWindow) -> Option<(f64, f64, f64, f64)> {
    let overlay_visible = app.try_state::<crate::OverlayState>().is_some_and(|s| s.visible.load(Ordering::SeqCst));
    let main = crate::overlay::main_window(app);
    let main_visible = main.as_ref().and_then(|m| m.is_visible().ok()).unwrap_or(false);
    if !overlay_visible && main_visible {
        if let Some(frame) = main.as_ref().and_then(crate::overlay_macos::active_screen_visible_frame) {
            return Some(frame);
        }
    }
    if !overlay_visible {
        if let Some(frame) = crate::overlay_macos::cursor_top_left()
            .and_then(|(cx, cy)| crate::overlay_macos::visible_frame_at_point(cx, cy))
        {
            return Some(frame);
        }
    }
    crate::overlay_macos::active_screen_visible_frame(window)
}

pub(crate) fn fit_to_work_area_on_main(app: &AppHandle, window: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    if let Some((lx, ly, lw, lh)) = resolve_macos_work_area(app, window) {
        if crate::overlay_macos::fit_frame_to_work_area(window, lx, ly, lw, lh) {
            cache_geometry_on_main(app, window);
            return;
        }
    }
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
    #[cfg(target_os = "windows")]
    if crate::windows_win32::set_window_bounds_atomic(window, area.position.x, area.position.y, area.size.width as i32, area.size.height as i32) {
        cache_geometry_on_main(app, window);
        return;
    }
    // Position before size fallback avoids Windows WM_DPICHANGED rescaling when crossing mixed-DPI displays.
    let _ = window.set_position(tauri::PhysicalPosition::new(area.position.x, area.position.y));
    let _ = window.set_size(tauri::PhysicalSize::new(area.size.width, area.size.height));
    cache_geometry_on_main(app, window);
}

pub(crate) fn fit_to_work_area(app: &AppHandle, window: &tauri::WebviewWindow) {
    let (app_m, win) = (app.clone(), window.clone());
    let _ = app.run_on_main_thread(move || fit_to_work_area_on_main(&app_m, &win));
}

/// Synchronously runs `fit_to_work_area_on_main` + `cache_geometry_on_main` (call off main thread only).
pub(crate) fn fit_to_work_area_sync(app: &AppHandle, window: &tauri::WebviewWindow) {
    let (tx, rx) = std::sync::mpsc::sync_channel::<()>(1);
    let (app_m, win) = (app.clone(), window.clone());
    if app.run_on_main_thread(move || { fit_to_work_area_on_main(&app_m, &win); let _ = tx.send(()); }).is_ok() {
        let _ = rx.recv_timeout(Duration::from_millis(120));
    }
}

/// Re-fits the visible overlay whenever macOS `visibleFrame` changes (menu bar/Dock auto-hide, resolution, displays).
pub(crate) fn sync_work_area_if_changed(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let app_m = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(state) = app_m.try_state::<crate::OverlayState>() else { return; };
            if !state.visible.load(Ordering::SeqCst) || state.ret.busy() { return; }
            let Some(win) = crate::overlay::overlay_window(&app_m) else { return; };
            let Some((lx, ly, lw, lh)) = crate::overlay_macos::active_screen_visible_frame(&win) else { return; };
            let changed = state.hit.viewport().is_none_or(|v| {
                (v.x / v.scale - lx).abs() > 0.5 || (v.y / v.scale - ly).abs() > 0.5
                    || (v.w / v.scale - lw).abs() > 0.5 || (v.h / v.scale - lh).abs() > 0.5
            });
            if changed && crate::overlay_macos::fit_frame_to_work_area(&win, lx, ly, lw, lh) {
                cache_geometry_on_main(&app_m, &win);
            }
        });
    }
    #[cfg(target_os = "windows")]
    {
        let app_m = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(state) = app_m.try_state::<crate::OverlayState>() else { return; };
            if !state.visible.load(Ordering::SeqCst) || state.ret.busy() { return; }
            let Some(win) = crate::overlay::overlay_window(&app_m) else { return; };
            let Some(mon) = win.current_monitor().ok().flatten().or_else(|| active_monitor(&app_m, &win)) else { return; };
            let (area, scale) = (mon.work_area(), mon.scale_factor());
            if !scale.is_finite() || scale <= 0.0 || area.size.width == 0 || area.size.height == 0 { return; }
            let changed = state.hit.viewport().is_none_or(|v| {
                (v.x - area.position.x as f64).abs() > 0.5 || (v.y - area.position.y as f64).abs() > 0.5
                    || (v.w - area.size.width as f64).abs() > 0.5 || (v.h - area.size.height as f64).abs() > 0.5
                    || (v.scale - scale).abs() > 0.01
            });
            if changed {
                if !crate::windows_win32::set_window_bounds_atomic(&win, area.position.x, area.position.y, area.size.width as i32, area.size.height as i32) {
                    let _ = win.set_position(tauri::PhysicalPosition::new(area.position.x, area.position.y));
                    let _ = win.set_size(tauri::PhysicalSize::new(area.size.width, area.size.height));
                }
                cache_geometry_on_main(&app_m, &win);
            }
        });
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    { let _ = app; }
}

/// Returns cached overlay viewport, refreshing atomically on the main thread when cold (never calls AppKit off-main).
pub(crate) fn overlay_viewport(app: &AppHandle) -> Option<crate::input::Viewport> {
    if let Some(v) = app.try_state::<crate::OverlayState>().and_then(|s| s.hit.viewport()) {
        return Some(v);
    }
    let overlay = crate::overlay::overlay_window(app)?;
    let (tx, rx) = std::sync::mpsc::sync_channel::<()>(1);
    let (app_m, win) = (app.clone(), overlay);
    if app.run_on_main_thread(move || { cache_geometry_on_main(&app_m, &win); let _ = tx.send(()); }).is_ok() {
        let _ = rx.recv_timeout(Duration::from_millis(100));
    }
    app.try_state::<crate::OverlayState>().and_then(|s| s.hit.viewport())
}

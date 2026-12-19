//! Monitor selection, work-area placement, and cached overlay viewport geometry.
//! Extracted from `windows.rs` to keep window commands concise and cross-platform.
use std::sync::atomic::Ordering;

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

pub(crate) fn fit_to_work_area_on_main(app: &AppHandle, window: &tauri::WebviewWindow) {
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
    // Position before size avoids Windows WM_DPICHANGED rescaling when crossing mixed-DPI displays.
    let _ = window.set_position(tauri::PhysicalPosition::new(area.position.x, area.position.y));
    let _ = window.set_size(tauri::PhysicalSize::new(area.size.width, area.size.height));
    cache_geometry_on_main(app, window);
}

pub(crate) fn fit_to_work_area(app: &AppHandle, window: &tauri::WebviewWindow) {
    let (app_m, win) = (app.clone(), window.clone());
    let _ = app.run_on_main_thread(move || fit_to_work_area_on_main(&app_m, &win));
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub(crate) fn overlay_viewport(app: &AppHandle) -> Option<crate::input::Viewport> {
    let overlay = crate::overlay::overlay_window(app)?;
    if let Some(v) = app.try_state::<crate::OverlayState>().and_then(|s| s.hit.viewport()) {
        return Some(v);
    }
    let (pos, size, scale) = (overlay.outer_position().ok()?, overlay.outer_size().ok()?, overlay.scale_factor().ok()?);
    if !scale.is_finite() || scale <= 0.0 || size.width == 0 || size.height == 0 {
        return None;
    }
    let v = crate::input::Viewport { x: pos.x as f64, y: pos.y as f64, w: size.width as f64, h: size.height as f64, scale };
    if let Some(state) = app.try_state::<crate::OverlayState>() {
        state.hit.set_geometry(v.x, v.y, v.w, v.h, v.scale);
    }
    Some(v)
}

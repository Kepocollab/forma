//! Tauri commands exposing real macOS app windows (CoreGraphics) and their readable content
//! (Accessibility). JavaScript merges them with the overlay's own windows so Trait can link
//! to any real window behind the transparent overlay, not just Forma's simulated ones.
use serde_json::{json, Value};
use tauri::AppHandle;

#[cfg(target_os = "macos")]
const BLOCKLIST: &[&str] = &[
    "WindowManager", "Dock", "Control Center", "Spotlight", "Notification Center",
    "SystemUIServer", "Window Server", "Wallpaper", "TextInputMenuAgent",
];

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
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

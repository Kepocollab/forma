//! macOS Lasso capture orchestrator: visible-overlap primary selection, single-pass region-clipped
//! Accessibility (`AX`) reading with `AXSecureTextField` privacy detection, and RAM-only JPEG capture.
#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn capture_region(_r: crate::lasso::LassoRect, _v: crate::input::Viewport, _w: Option<u32>, _d: std::time::Instant, _c: &std::sync::Arc<std::sync::atomic::AtomicBool>) -> crate::lasso::RawCapture {
    crate::lasso::RawCapture { jpeg_bytes: None, width: 0, height: 0, blocks: Vec::new(), window: None, private_hit: false, screen_permission_denied: false, reason: Some("unsupported".into()) }
}

#[cfg(target_os = "macos")]
#[path = "lasso_capture_mac_img.rs"]
mod img;

#[cfg(target_os = "macos")]
mod mac {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use super::img;
    use crate::ax_read;
    use crate::input::Viewport;
    use crate::lasso::{
        has_any_overlap, intersects_lasso_block, is_sensitive_window, round1,
        select_primary_window_idx, visible_overlap_area, LassoBlock, LassoRect, LassoWindowMeta, RawCapture,
    };
    use crate::macos_cf::{list_app_windows, CgWindow};

    const MAX_SIDE_WINDOWS: usize = 4;

    const BLOCKLIST: &[&str] = &[
        "WindowManager", "Dock", "Control Center", "ControlCenter", "Spotlight", "Notification Center",
        "NotificationCenter", "UserNotificationCenter", "SystemUIServer", "Window Server", "Wallpaper",
        "TextInputMenuAgent", "loginwindow", "CoreServicesUIAgent", "UniversalControl", "TextInputSwitcher",
        "AutoFill", "OSDUIHelper", "PAH_Extension", "screencaptureui", "corespotlightd", "CoreLocationAgent",
        "CursorUIViewService", "Open and Save Panel Service",
    ];

    fn read_ax_bounded(win: &CgWindow, expected_title: &str, screen_rect: LassoRect, budget: Duration, cancel: &Arc<AtomicBool>) -> Option<ax_read::AxRead> {
        if cancel.load(Ordering::Relaxed) || !ax_read::trusted() || budget < Duration::from_millis(40) { return None; }
        let (pid, bounds, title_arg) = (win.pid as i32, (win.x, win.y, win.w, win.h), expected_title.to_string());
        let wid = u32::try_from(win.number).ok().filter(|&n| n > 0);
        let clip = Some((screen_rect.x, screen_rect.y, screen_rect.w, screen_rect.h));
        let cancel_c = Arc::clone(cancel);
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        std::thread::spawn(move || { let _ = tx.send(ax_read::read_window_region(pid, wid, bounds, &title_arg, clip, budget, Some(cancel_c))); });
        rx.recv_timeout(budget + Duration::from_millis(40)).ok()
    }

    pub fn capture_region(region: LassoRect, viewport: Viewport, overlay_wid: Option<u32>, deadline: Instant, cancel: &Arc<AtomicBool>) -> RawCapture {
        let (ox, oy, vw, vh) = (viewport.x / viewport.scale, viewport.y / viewport.scale, viewport.w / viewport.scale, viewport.h / viewport.scale);
        let overlay_bounds = [ox, oy, vw, vh];
        let screen_rect = LassoRect { x: ox + region.x, y: oy + region.y, w: region.w, h: region.h };
        let own_pid = std::process::id() as i64;
        let overlapping: Vec<CgWindow> = list_app_windows()
            .into_iter()
            .filter(|w| w.pid != own_pid && w.on_screen && !BLOCKLIST.contains(&w.owner.as_str()) && has_any_overlap([w.x, w.y, w.w, w.h], screen_rect))
            .collect();
        let rects: Vec<[f64; 4]> = overlapping.iter().map(|w| [w.x, w.y, w.w, w.h]).collect();
        let vis_areas: Vec<f64> = (0..rects.len()).map(|i| visible_overlap_area(rects[i], &rects[..i], screen_rect)).collect();
        let mut private_hit = overlapping
            .iter()
            .enumerate()
            .any(|(i, w)| vis_areas[i] > 0.0 && is_sensitive_window(&w.owner, &w.name));

        let primary_idx = select_primary_window_idx(&rects, screen_rect);
        let mut title = primary_idx.map(|i| overlapping[i].name.clone()).unwrap_or_default();
        let mut blocks = Vec::new();

        if let Some(pidx) = primary_idx {
            let win = &overlapping[pidx];
            let above_primary = &rects[..pidx];
            let rem = deadline.saturating_duration_since(Instant::now());
            let ax_budget = rem.saturating_sub(Duration::from_millis(240)).min(Duration::from_millis(920));
            if let Some(ax) = read_ax_bounded(win, &title, screen_rect, ax_budget, cancel) {
                if title.trim().is_empty() && !ax.title.trim().is_empty() { title = ax.title; }
                if ax.secure_hit || is_sensitive_window(&win.owner, &title) { private_hit = true; }
                for b in ax.blocks {
                    let box_screen = [win.x + b.x, win.y + b.y, b.w, b.h];
                    if !above_primary.is_empty() && visible_overlap_area(box_screen, above_primary, screen_rect) <= 0.0 {
                        continue;
                    }
                    let box_css = [box_screen[0] - ox, box_screen[1] - oy, b.w, b.h];
                    if intersects_lasso_block(box_css, region) {
                        blocks.push(LassoBlock {
                            id: String::new(), text: b.text, role: b.role,
                            rect: LassoRect { x: round1(box_css[0]), y: round1(box_css[1]), w: round1(box_css[2]), h: round1(box_css[3]) },
                        });
                    }
                }
            }
            // Check up to MAX_SIDE_WINDOWS visibly-overlapping side windows for secure fields before pixel capture.
            if !private_hit && !cancel.load(Ordering::Relaxed) {
                let mut side_probed = 0usize;
                for (idx, other) in overlapping.iter().enumerate() {
                    if idx == pidx || vis_areas[idx] <= 0.0 || cancel.load(Ordering::Relaxed) || side_probed >= MAX_SIDE_WINDOWS { continue; }
                    side_probed += 1;
                    let side_rem = deadline.saturating_duration_since(Instant::now()).saturating_sub(Duration::from_millis(220)).min(Duration::from_millis(160));
                    if let Some(ax) = read_ax_bounded(other, &other.name, screen_rect, side_rem, cancel) {
                        if ax.secure_hit || is_sensitive_window(&other.owner, &ax.title) { private_hit = true; break; }
                    }
                }
            }
        }

        let (mut jpeg_bytes, mut img_w, mut img_h, mut perm_denied) = (None, 0u32, 0u32, false);
        if !private_hit && !cancel.load(Ordering::Relaxed) && Instant::now() < deadline {
            match img::capture_jpeg_below_overlay(screen_rect, overlay_wid, overlay_bounds) {
                Ok((b, w, h)) => { jpeg_bytes = Some(b); img_w = w; img_h = h; }
                Err(true) => perm_denied = true,
                Err(false) => {}
            }
        }
        let window = primary_idx.map(|i| {
            let w = &overlapping[i];
            LassoWindowMeta { app: w.owner.clone(), title, pid: w.pid, window_id: w.number }
        });
        RawCapture { jpeg_bytes, width: img_w, height: img_h, blocks, window, private_hit, screen_permission_denied: perm_denied, reason: None }
    }
}

#[cfg(target_os = "macos")]
pub use mac::capture_region;

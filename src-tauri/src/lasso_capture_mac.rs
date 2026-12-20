//! macOS Lasso capture orchestrator: visible-overlap primary selection, single-pass region-clipped
//! Accessibility (`AX`) reading with `AXSecureTextField` privacy detection, and RAM-only JPEG capture.
#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn capture_region(_r: crate::lasso::LassoRect, _v: crate::input::Viewport, _d: std::time::Instant) -> crate::lasso::RawCapture {
    crate::lasso::RawCapture { jpeg_bytes: None, width: 0, height: 0, blocks: Vec::new(), window: None, private_hit: false, screen_permission_denied: false, reason: Some("unsupported".into()) }
}

#[cfg(target_os = "macos")]
#[path = "lasso_capture_mac_img.rs"]
mod img;

#[cfg(target_os = "macos")]
mod mac {
    use std::time::{Duration, Instant};

    use super::img;
    use crate::ax_read;
    use crate::input::Viewport;
    use crate::lasso::{
        has_any_overlap, intersects_lasso_block, is_sensitive_window, round1,
        select_primary_window_idx, visible_overlap_area, LassoBlock, LassoRect, LassoWindowMeta, RawCapture,
    };
    use crate::macos_cf::{list_app_windows, CgWindow};

    const BLOCKLIST: &[&str] = &[
        "WindowManager", "Dock", "Control Center", "Spotlight", "Notification Center", "SystemUIServer",
        "Window Server", "Wallpaper", "TextInputMenuAgent", "loginwindow", "CoreServicesUIAgent",
        "UniversalControl", "TextInputSwitcher", "AutoFill", "OSDUIHelper", "PAH_Extension", "screencaptureui",
    ];

    fn read_ax_bounded(win: &CgWindow, expected_title: &str, screen_rect: LassoRect, budget: Duration) -> Option<ax_read::AxRead> {
        if !ax_read::trusted() || budget < Duration::from_millis(40) { return None; }
        let (pid, bounds, title_arg) = (win.pid as i32, (win.x, win.y, win.w, win.h), expected_title.to_string());
        let clip = Some((screen_rect.x, screen_rect.y, screen_rect.w, screen_rect.h));
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        std::thread::spawn(move || { let _ = tx.send(ax_read::read_window_region(pid, bounds, &title_arg, clip, budget)); });
        rx.recv_timeout(budget + Duration::from_millis(40)).ok()
    }

    pub fn capture_region(region: LassoRect, viewport: Viewport, deadline: Instant) -> RawCapture {
        let (ox, oy) = (viewport.x / viewport.scale, viewport.y / viewport.scale);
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
            if let Some(ax) = read_ax_bounded(win, &title, screen_rect, ax_budget) {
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
            // Check any other visibly-overlapping side window inside `screen_rect` for secure fields before pixel capture.
            if !private_hit {
                for (idx, other) in overlapping.iter().enumerate() {
                    if idx == pidx || vis_areas[idx] <= 0.0 { continue; }
                    let side_rem = deadline.saturating_duration_since(Instant::now()).saturating_sub(Duration::from_millis(220)).min(Duration::from_millis(160));
                    if let Some(ax) = read_ax_bounded(other, &other.name, screen_rect, side_rem) {
                        if ax.secure_hit || is_sensitive_window(&other.owner, &ax.title) { private_hit = true; break; }
                    }
                }
            }
        }

        let (mut jpeg_bytes, mut img_w, mut img_h, mut perm_denied) = (None, 0u32, 0u32, false);
        if !private_hit && Instant::now() < deadline {
            match img::capture_jpeg_below_overlay(screen_rect) {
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

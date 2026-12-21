//! 60 Hz native geometry push for the single linked real window (macOS CoreGraphics & Windows Win32).
use std::time::{Duration, Instant};
use tauri::AppHandle;
use crate::input::Viewport;

pub(crate) const EPS_PX: f64 = 0.15;
pub(crate) const TRAIL_MS: u64 = 320;
pub(crate) const FAST_MS: u64 = 12;
pub(crate) const IDLE_MS: u64 = 120;

/// Clips a raw window rect to overlay CSS bounds and preserves unclipped overlay-relative `[rawX, rawY, rawW, rawH]`.
/// Returns `[x, y, w, h, rawX, rawY, rawW, rawH]` in overlay CSS px, dropping `<40px` slivers.
#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
pub(crate) fn clip_to_overlay_with_raw(raw: [f64; 4], v: Viewport) -> Option<[f64; 8]> {
    if !raw.iter().all(|n| n.is_finite()) || ![v.x, v.y, v.w, v.h, v.scale].iter().all(|n| n.is_finite()) || v.scale <= 0.0 {
        return None;
    }
    let (wx, wy, ww, wh) = (raw[0], raw[1], raw[2], raw[3]);
    let (ox, oy, vw, vh) = (v.x / v.scale, v.y / v.scale, v.w / v.scale, v.h / v.scale);
    let (raw_x, raw_y, raw_w, raw_h) = (wx - ox, wy - oy, ww, wh);
    let (left, top) = (raw_x.max(0.0), raw_y.max(0.0));
    let (cw, ch) = ((raw_x + raw_w).min(vw) - left, (raw_y + raw_h).min(vh) - top);
    if cw < 40.0 || ch < 40.0 || raw_w < 40.0 || raw_h < 40.0 { return None; }
    let r1 = |n: f64| (n * 10.0).round() / 10.0;
    Some([r1(left), r1(top), r1(cw), r1(ch), r1(raw_x), r1(raw_y), r1(raw_w), r1(raw_h)])
}

/// 4-coord clipped wrapper kept compatible with `windows_win32_math` unit tests.
#[allow(dead_code)]
pub(crate) fn clip_to_overlay(raw: [f64; 4], v: Viewport) -> Option<[f64; 4]> {
    clip_to_overlay_with_raw(raw, v).map(|r| [r[0], r[1], r[2], r[3]])
}

#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
pub(crate) fn rect_changed(a: [f64; 8], b: [f64; 8]) -> bool { (0..8).any(|i| (a[i] - b[i]).abs() > EPS_PX) }

#[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
pub(crate) fn push_script(id: i64, r: [f64; 8]) -> Option<String> {
    if id <= 0 || !r.iter().all(|n| n.is_finite()) || r[2] < 40.0 || r[3] < 40.0 || r[6] < 40.0 || r[7] < 40.0 {
        return None;
    }
    Some(format!(
        "window.__formaRealRect && window.__formaRealRect({id},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1},{:.1})",
        r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]
    ))
}

#[derive(Default)]
pub struct RealTracker { last_id: i64, last_rect: Option<[f64; 8]>, last_poll: Option<Instant>, trail_until: Option<Instant> }

impl RealTracker {
    pub fn reset(&mut self) { *self = Self::default(); }

    #[cfg_attr(not(any(target_os = "macos", target_os = "windows")), allow(dead_code))]
    pub(crate) fn step_cadence(&mut self, lid: i64, now: Instant, down: bool, captured: bool, query: impl FnOnce(i64) -> Option<[f64; 8]>) -> (Option<[f64; 8]>, bool) {
        if lid <= 0 {
            if self.last_id != 0 || self.last_rect.is_some() || self.last_poll.is_some() || self.trail_until.is_some() { self.reset(); }
            return (None, false);
        }
        if self.last_id != lid { self.reset(); self.last_id = lid; }
        let fast = (down && !captured) || self.trail_until.is_some_and(|u| now < u);
        let min_gap = Duration::from_millis(if fast { FAST_MS } else { IDLE_MS });
        if self.last_poll.is_some_and(|t| now.saturating_duration_since(t) < min_gap) { return (None, fast); }
        self.last_poll = Some(now);
        let Some(rect) = query(lid) else { return (None, fast); };
        let Some(prev) = self.last_rect else {
            self.last_rect = Some(rect);
            return (Some(rect), fast);
        };
        if rect_changed(prev, rect) {
            self.last_rect = Some(rect);
            self.trail_until = Some(now + Duration::from_millis(TRAIL_MS));
            return (Some(rect), true);
        }
        (None, fast)
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    pub fn tick(&mut self, app: &AppHandle, state: &crate::OverlayState, v: Viewport, down: bool, captured: bool) -> bool {
        use std::sync::atomic::Ordering;
        use tauri::Manager;
        let lid = state.linked_window_id.load(Ordering::Relaxed);
        let (pushed, fast) = self.step_cadence(lid, Instant::now(), down, captured, |id| {
            #[cfg(target_os = "macos")]
            let raw = {
                let w = crate::macos_cf::window_alive(id)?;
                if !w.on_screen { return None; }
                [w.x, w.y, w.w, w.h]
            };
            #[cfg(target_os = "windows")]
            let raw = crate::windows_win32::window_alive_win32(id, v.scale)?;
            clip_to_overlay_with_raw(raw, v)
        });
        if let Some(js) = pushed.and_then(|r| push_script(lid, r)) {
            if let Some(win) = app.get_webview_window(crate::overlay::OVERLAY_LABEL) { let _ = win.eval(&js); }
        }
        fast
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    pub fn tick(&mut self, _app: &AppHandle, _state: &crate::OverlayState, _v: Viewport, _down: bool, _captured: bool) -> bool { false }
}

#[cfg(test)]
#[path = "real_track_tests.rs"]
mod tests;

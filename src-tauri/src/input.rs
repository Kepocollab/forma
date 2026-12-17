//! Native overlay input: the transparent window covers the real desktop, so it must stay
//! click-through everywhere except over interactive UI. JavaScript publishes the hit regions
//! (CSS px, window-relative); a tiny thread polls the global cursor and toggles OS
//! click-through. While a mouse button is held the window stays interactive so drags never
//! fall through. Zero external crates: OS APIs are called directly.
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager};

pub const MAX_REGIONS: usize = 256;
const POLL_MS: u64 = 16;
const IDLE_MS: u64 = 120;

pub struct HitState {
    regions: Mutex<Vec<[f64; 4]>>,
    /// Cached overlay outer position (physical px) + scale; refreshed on show/create only so the
    /// 60 Hz cursor thread never hops to the UI thread (keeps Trait animations smooth).
    geometry: Mutex<Option<(f64, f64, f64)>>,
    pub ignoring: AtomicBool,
    pub over_hit: AtomicBool,
    pub cursor: Mutex<Option<[f64; 2]>>,
    pub changes: AtomicUsize,
}

impl Default for HitState {
    fn default() -> Self {
        Self {
            regions: Mutex::new(Vec::new()),
            geometry: Mutex::new(None),
            ignoring: AtomicBool::new(true),
            over_hit: AtomicBool::new(false),
            cursor: Mutex::new(None),
            changes: AtomicUsize::new(0),
        }
    }
}

impl HitState {
    pub fn set_regions(&self, next: Vec<[f64; 4]>) {
        let clean: Vec<[f64; 4]> = next
            .into_iter()
            .filter(|r| r.iter().all(|v| v.is_finite()))
            .filter(|r| r[2] > r[0] && r[3] > r[1])
            .take(MAX_REGIONS)
            .collect();
        if let Ok(mut slot) = self.regions.lock() {
            *slot = clean;
        }
    }

    fn hit_at(&self, x: f64, y: f64) -> bool {
        let Ok(regions) = self.regions.lock() else {
            return false;
        };
        regions
            .iter()
            .any(|r| x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])
    }

    pub fn region_count(&self) -> usize {
        self.regions.lock().map(|r| r.len()).unwrap_or(0)
    }

    pub fn set_geometry(&self, x: f64, y: f64, scale: f64) {
        if x.is_finite() && y.is_finite() && scale.is_finite() && scale > 0.0 {
            if let Ok(mut slot) = self.geometry.lock() {
                *slot = Some((x, y, scale));
            }
        }
    }

    fn geometry(&self) -> Option<(f64, f64, f64)> {
        self.geometry.lock().ok().and_then(|slot| *slot)
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::c_void;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGPoint {
        x: f64,
        y: f64,
    }
    type CGEventRef = *mut c_void;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventCreate(source: *const c_void) -> CGEventRef;
        fn CGEventGetLocation(event: CGEventRef) -> CGPoint;
        fn CGEventSourceButtonState(state: i32, button: u32) -> bool;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: *const c_void);
    }

    /// Global cursor in screen points (top-left origin), matching `outer_position / scale`.
    pub fn cursor() -> Option<(f64, f64)> {
        unsafe {
            let event = CGEventCreate(std::ptr::null());
            if event.is_null() {
                return None;
            }
            let p = CGEventGetLocation(event);
            CFRelease(event as *const c_void);
            Some((p.x, p.y))
        }
    }

    /// kCGEventSourceStateCombinedSessionState (0), kCGMouseButtonLeft (0).
    pub fn button_down() -> bool {
        unsafe { CGEventSourceButtonState(0, 0) }
    }

    pub const CURSOR_IS_POINTS: bool = true;
}

#[cfg(target_os = "windows")]
mod platform {
    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(point: *mut Point) -> i32;
        fn GetAsyncKeyState(vkey: i32) -> i16;
    }

    /// Global cursor in physical pixels (works in per-monitor DPI aware processes).
    pub fn cursor() -> Option<(f64, f64)> {
        let mut point = Point { x: 0, y: 0 };
        if unsafe { GetCursorPos(&mut point) } == 0 {
            None
        } else {
            Some((point.x as f64, point.y as f64))
        }
    }

    pub fn button_down() -> bool {
        unsafe { (GetAsyncKeyState(0x01) as u16 & 0x8000) != 0 }
    }

    pub const CURSOR_IS_POINTS: bool = false;
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod platform {
    pub fn cursor() -> Option<(f64, f64)> {
        None
    }
    pub fn button_down() -> bool {
        false
    }
    pub const CURSOR_IS_POINTS: bool = true;
}

pub fn start(app: AppHandle) {
    static STARTED: AtomicBool = AtomicBool::new(false);
    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || loop {
        // Poll at 60 Hz only while the overlay is shown; sleep long when hidden.
        let visible = app
            .try_state::<crate::OverlayState>()
            .is_some_and(|state| state.visible.load(Ordering::Relaxed));
        std::thread::sleep(Duration::from_millis(if visible { POLL_MS } else { IDLE_MS }));
        tick(&app);
    });
}

fn tick(app: &AppHandle) {
    let Some(state) = app.try_state::<crate::OverlayState>() else {
        return;
    };
    let hit = &state.hit;
    if !state.visible.load(Ordering::Relaxed) {
        if let Ok(mut slot) = hit.cursor.lock() {
            *slot = None;
        }
        hit.over_hit.store(false, Ordering::Relaxed);
        return;
    }
    let Some((pos_x, pos_y, scale)) = hit.geometry() else {
        return;
    };
    let Some((raw_x, raw_y)) = platform::cursor() else {
        return;
    };
    let cursor = Some(if platform::CURSOR_IS_POINTS {
        (raw_x - pos_x / scale, raw_y - pos_y / scale)
    } else {
        ((raw_x - pos_x) / scale, (raw_y - pos_y) / scale)
    });
    if let Ok(mut slot) = hit.cursor.lock() {
        *slot = cursor.map(|(x, y)| [x, y]);
    }
    let over = cursor.is_some_and(|(x, y)| hit.hit_at(x, y));
    hit.over_hit.store(over, Ordering::Relaxed);
    let ignore = !(over || platform::button_down());
    if hit.ignoring.load(Ordering::Relaxed) != ignore {
        if let Some(window) = app.get_webview_window("overlay") {
            if window.set_ignore_cursor_events(ignore).is_ok() {
                hit.ignoring.store(ignore, Ordering::Relaxed);
                hit.changes.fetch_add(1, Ordering::Relaxed);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stores_only_valid_regions_and_hit_tests_them() {
        let hit = HitState::default();
        hit.set_regions(vec![
            [10.0, 20.0, 110.0, 70.0],
            [f64::NAN, 0.0, 1.0, 1.0],
            [50.0, 50.0, 10.0, 60.0],
        ]);
        assert_eq!(hit.region_count(), 1);
        assert!(hit.hit_at(10.0, 20.0));
        assert!(hit.hit_at(110.0, 70.0));
        assert!(!hit.hit_at(9.9, 20.0));
        assert!(!hit.hit_at(60.0, 70.1));
    }

    #[test]
    fn caps_region_count() {
        let hit = HitState::default();
        let many = (0..300).map(|i| [0.0, i as f64, 10.0, i as f64 + 1.0]).collect();
        hit.set_regions(many);
        assert_eq!(hit.region_count(), MAX_REGIONS);
    }
}

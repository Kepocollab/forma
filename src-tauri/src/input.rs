//! Native overlay input: the transparent window covers the real desktop, so it must stay
//! click-through everywhere except over interactive UI. JavaScript publishes the hit regions
//! (CSS px, window-relative); a tiny thread polls the global cursor and toggles OS
//! click-through. A drag stays interactive only when the press began over a hit region.
//! Region/geometry updates wake the thread immediately via a Condvar. Zero external crates.
#[path = "input_pacer.rs"]
mod input_pacer;

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use input_pacer::{PollPacer, WakeSignal, IDLE_MS};

pub const MAX_REGIONS: usize = 256;
const LASSO_ARMED_POLL_MS: u64 = 8; // 125 Hz cursor tracking only while Lasso is armed

#[derive(Clone, Copy, Debug)]
pub struct Viewport { pub x: f64, pub y: f64, pub w: f64, pub h: f64, pub scale: f64 }

pub struct HitState {
    regions: Mutex<Vec<[f64; 4]>>,
    stashed: Mutex<Vec<[f64; 4]>>,
    /// Cached overlay outer bounds (physical px) + scale; refreshed on show/create/resize so
    /// the 60 Hz cursor thread and `real_windows` polls never hop synchronously to the UI thread.
    geometry: Mutex<Option<Viewport>>,
    wake: WakeSignal,
    pub ignoring: AtomicBool,
    pub over_hit: AtomicBool,
    pub lasso_armed: AtomicBool,
    pub cursor: Mutex<Option<[f64; 2]>>,
    pub changes: AtomicUsize,
}

impl Default for HitState {
    fn default() -> Self {
        Self {
            regions: Mutex::new(Vec::new()),
            stashed: Mutex::new(Vec::new()),
            geometry: Mutex::new(None),
            wake: WakeSignal::default(),
            ignoring: AtomicBool::new(true),
            over_hit: AtomicBool::new(false),
            lasso_armed: AtomicBool::new(false),
            cursor: Mutex::new(None),
            changes: AtomicUsize::new(0),
        }
    }
}

impl HitState {
    pub fn wake(&self) { self.wake.wake(); }
    pub fn set_lasso_armed(&self, armed: bool) { self.lasso_armed.store(armed, Ordering::Relaxed); self.wake.wake(); }

    pub fn set_regions(&self, next: Vec<[f64; 4]>) {
        let clean: Vec<[f64; 4]> = next
            .into_iter()
            .filter(|r| r.iter().all(|v| v.is_finite()) && r[2] > r[0] && r[3] > r[1])
            .take(MAX_REGIONS)
            .collect();
        if let Ok(mut regions) = self.regions.lock() {
            if let Ok(mut s) = self.stashed.lock() { s.clear(); }
            *regions = clean;
        }
        self.wake.wake();
    }

    /// Temporarily clears hit regions during a return handoff while keeping a restorable copy.
    pub fn pause_regions(&self) {
        let was_armed = self.lasso_armed.swap(false, Ordering::Relaxed);
        if let Ok(mut regions) = self.regions.lock() {
            if was_armed { regions.clear(); if let Ok(mut s) = self.stashed.lock() { s.clear(); } }
            else if !regions.is_empty() {
                if let Ok(mut s) = self.stashed.lock() { *s = std::mem::take(&mut *regions); }
                else { regions.clear(); }
            }
        }
        self.wake.wake();
    }

    /// Restores stashed hit regions when a return is canceled and no fresh regions arrived yet.
    pub fn restore_regions(&self) {
        if let Ok(mut regions) = self.regions.lock() {
            if let Ok(mut s) = self.stashed.lock() {
                if regions.is_empty() && !s.is_empty() { *regions = std::mem::take(&mut *s); }
                else { s.clear(); }
            }
        }
        self.wake.wake();
    }

    pub fn clear_all_regions(&self) {
        self.lasso_armed.store(false, Ordering::Relaxed);
        if let Ok(mut regions) = self.regions.lock() {
            regions.clear();
            if let Ok(mut s) = self.stashed.lock() { s.clear(); }
        }
        self.wake.wake();
    }

    fn hit_at_with_count(&self, x: f64, y: f64) -> (bool, bool) {
        self.regions.lock().map_or((false, false), |r| {
            (!r.is_empty() && r.iter().any(|b| x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]), !r.is_empty())
        })
    }

    pub fn region_count(&self) -> usize { self.regions.lock().map(|r| r.len()).unwrap_or(0) }

    pub fn set_geometry(&self, x: f64, y: f64, w: f64, h: f64, scale: f64) {
        if [x, y, w, h, scale].iter().all(|v| v.is_finite()) && scale > 0.0 && w > 0.0 && h > 0.0 {
            if let Ok(mut slot) = self.geometry.lock() { *slot = Some(Viewport { x, y, w, h, scale }); }
            self.wake.wake();
        }
    }
    pub fn viewport(&self) -> Option<Viewport> { self.geometry.lock().ok().and_then(|slot| *slot) }
}

#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::c_void;
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGPoint { x: f64, y: f64 }
    type CGEventRef = *mut c_void;
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventCreate(source: *const c_void) -> CGEventRef;
        fn CGEventGetLocation(event: CGEventRef) -> CGPoint;
        fn CGEventSourceButtonState(state: i32, button: u32) -> bool;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" { fn CFRelease(cf: *const c_void); }
    /// Global cursor in screen points (top-left origin), matching `outer_position / scale`.
    pub fn cursor() -> Option<(f64, f64)> {
        unsafe {
            let event = CGEventCreate(std::ptr::null());
            if event.is_null() { return None; }
            let p = CGEventGetLocation(event);
            CFRelease(event as *const c_void);
            Some((p.x, p.y))
        }
    }
    /// kCGEventSourceStateCombinedSessionState (0), kCGMouseButtonLeft (0).
    pub fn button_down() -> bool { unsafe { CGEventSourceButtonState(0, 0) } }
    pub const CURSOR_IS_POINTS: bool = true;
}

#[cfg(target_os = "windows")]
mod platform {
    #[repr(C)]
    struct Point { x: i32, y: i32 }
    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(point: *mut Point) -> i32;
        fn GetAsyncKeyState(vkey: i32) -> i16;
    }
    /// Global cursor in physical pixels (works in per-monitor DPI aware processes).
    pub fn cursor() -> Option<(f64, f64)> {
        let mut p = Point { x: 0, y: 0 };
        if unsafe { GetCursorPos(&mut p) } == 0 { None } else { Some((p.x as f64, p.y as f64)) }
    }
    pub fn button_down() -> bool { unsafe { (GetAsyncKeyState(0x01) as u16 & 0x8000) != 0 } }
    pub const CURSOR_IS_POINTS: bool = false;
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod platform {
    pub fn cursor() -> Option<(f64, f64)> { None }
    pub fn button_down() -> bool { false }
    pub const CURSOR_IS_POINTS: bool = true;
}

pub fn start(app: AppHandle) {
    static STARTED: AtomicBool = AtomicBool::new(false);
    if STARTED.swap(true, Ordering::SeqCst) { return; }
    std::thread::spawn(move || {
        let (mut pacer, mut tracker, mut last_fit) = (PollPacer::default(), crate::real_track::RealTracker::default(), Instant::now());
        loop {
            let dur = Duration::from_millis(tick(&app, &mut pacer, &mut tracker, &mut last_fit));
            if let Some(state) = app.try_state::<crate::OverlayState>() { state.hit.wake.wait_timeout(dur); }
            else { std::thread::sleep(dur); }
        }
    });
}

fn set_ignoring(app: &AppHandle, hit: &HitState, ignore: bool) {
    if hit.ignoring.load(Ordering::Relaxed) != ignore {
        if let Some(window) = app.get_webview_window("overlay") {
            if window.set_ignore_cursor_events(ignore).is_ok() {
                hit.ignoring.store(ignore, Ordering::Relaxed);
                hit.changes.fetch_add(1, Ordering::Relaxed);
            }
        }
    }
}

fn poll_delay(armed: bool, base_delay: u64) -> u64 {
    if armed { LASSO_ARMED_POLL_MS } else { base_delay }
}

fn tick(app: &AppHandle, pacer: &mut PollPacer, tracker: &mut crate::real_track::RealTracker, last_fit: &mut Instant) -> u64 {
    let Some(state) = app.try_state::<crate::OverlayState>() else { return IDLE_MS; };
    let hit = &state.hit;
    let visible = state.visible.load(Ordering::Relaxed);
    if !visible || state.ret.busy() {
        hit.lasso_armed.store(false, Ordering::Relaxed);
        if !visible { state.linked_window_id.store(0, Ordering::Relaxed); }
        tracker.reset();
        *last_fit = Instant::now();
        if pacer.on_hidden() {
            if let Ok(mut slot) = hit.cursor.lock() { *slot = None; }
            hit.over_hit.store(false, Ordering::Relaxed);
        }
        set_ignoring(app, hit, true);
        return IDLE_MS;
    }
    let armed = hit.lasso_armed.load(Ordering::Relaxed);
    let Some(v) = hit.viewport() else { set_ignoring(app, hit, !armed); return poll_delay(armed, pacer.next_delay(armed, false)); };
    let Some((raw_x, raw_y)) = platform::cursor() else { set_ignoring(app, hit, !armed); return poll_delay(armed, pacer.next_delay(armed, false)); };
    let (x, y) = if platform::CURSOR_IS_POINTS {
        (raw_x - v.x / v.scale, raw_y - v.y / v.scale)
    } else {
        ((raw_x - v.x) / v.scale, (raw_y - v.y) / v.scale)
    };
    let moved = pacer.note_cursor(Some((x, y)));
    if moved { if let Ok(mut slot) = hit.cursor.lock() { *slot = Some([x, y]); } }
    let (over, has_regions) = hit.hit_at_with_count(x, y);
    hit.over_hit.store(over, Ordering::Relaxed);
    let down = platform::button_down();
    let captured = pacer.update_drag(down, over || armed);
    set_ignoring(app, hit, !(armed || over || captured));
    let tracking_active = tracker.tick(app, &state, v, down, captured);
    if !down && !armed && !captured && last_fit.elapsed() >= Duration::from_secs(1) {
        *last_fit = Instant::now();
        crate::windows::sync_work_area_if_changed(app);
    }
    poll_delay(armed, pacer.next_delay(armed || moved || over || captured || tracking_active, has_regions))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stores_only_valid_regions_and_hit_tests_them() {
        let hit = HitState::default();
        hit.set_regions(vec![[10.0, 20.0, 110.0, 70.0], [f64::NAN, 0.0, 1.0, 1.0], [50.0, 50.0, 10.0, 60.0]]);
        assert_eq!(hit.region_count(), 1);
        assert_eq!(hit.hit_at_with_count(10.0, 20.0), (true, true));
        assert_eq!(hit.hit_at_with_count(110.0, 70.0), (true, true));
        assert_eq!(hit.hit_at_with_count(9.9, 20.0), (false, true));
        assert_eq!(hit.hit_at_with_count(60.0, 70.1), (false, true));
    }
    #[test]
    fn caps_region_count() {
        let hit = HitState::default();
        let many = (0..300).map(|i| [0.0, i as f64, 10.0, i as f64 + 1.0]).collect();
        hit.set_regions(many);
        assert_eq!(hit.region_count(), MAX_REGIONS);
    }
    #[test]
    fn caches_valid_viewport_only() {
        let hit = HitState::default();
        assert!(hit.viewport().is_none());
        hit.set_geometry(0.0, 0.0, 0.0, 800.0, 2.0);
        hit.set_geometry(0.0, 0.0, 1200.0, 800.0, 0.0);
        assert!(hit.viewport().is_none());
        hit.set_geometry(10.0, 20.0, 1440.0, 900.0, 2.0);
        let v = hit.viewport().expect("viewport cached");
        assert_eq!((v.x, v.y, v.w, v.h, v.scale), (10.0, 20.0, 1440.0, 900.0, 2.0));
    }
    #[test]
    fn uses_8ms_cadence_only_when_lasso_armed() {
        assert_eq!((poll_delay(true, 16), poll_delay(true, IDLE_MS)), (8, 8));
        assert_eq!((poll_delay(false, 16), poll_delay(false, IDLE_MS)), (16, IDLE_MS));
    }
    #[test]
    fn pauses_restores_and_clears_stashed_regions() {
        let hit = HitState::default();
        hit.set_regions(vec![[10.0, 10.0, 90.0, 50.0]]);
        hit.pause_regions(); assert_eq!(hit.region_count(), 0);
        hit.pause_regions(); // idempotent while paused
        hit.restore_regions();
        assert_eq!((hit.region_count(), hit.hit_at_with_count(50.0, 30.0)), (1, (true, true)));
        hit.pause_regions(); hit.set_regions(vec![[200.0, 200.0, 260.0, 240.0]]);
        hit.restore_regions(); // fresh regions win and stash is cleared
        assert_eq!((hit.hit_at_with_count(50.0, 30.0), hit.hit_at_with_count(220.0, 220.0)), ((false, true), (true, true)));
        hit.pause_regions(); hit.clear_all_regions(); hit.restore_regions();
        assert_eq!(hit.region_count(), 0);
        hit.set_regions(vec![[10.0, 10.0, 90.0, 50.0]]); hit.pause_regions(); hit.set_regions(vec![]);
        hit.restore_regions(); assert_eq!(hit.region_count(), 0); // explicit empty update clears stash
        hit.set_regions(vec![[0.0, 0.0, 1440.0, 900.0]]); hit.set_lasso_armed(true); hit.pause_regions();
        hit.restore_regions(); assert_eq!(hit.region_count(), 0); // never stashes full-screen Lasso rect
    }
}

//! Adaptive pacing, drag-capture latch, and Condvar wake signal for the overlay cursor thread.
use std::sync::{Condvar, Mutex};
use std::time::Duration;

pub const POLL_MS: u64 = 16;
pub const BACKOFF_STEP_MS: u64 = 4;
pub const BACKOFF_MAX_MS: u64 = 24;
pub const IDLE_TICKS_BEFORE_BACKOFF: u32 = 8;
pub const IDLE_MS: u64 = 120;

#[derive(Default)]
pub struct WakeSignal {
    dirty: Mutex<bool>,
    cv: Condvar,
}

impl WakeSignal {
    pub fn wake(&self) {
        if let Ok(mut dirty) = self.dirty.lock() {
            *dirty = true;
            self.cv.notify_one();
        }
    }

    pub fn wait_timeout(&self, dur: Duration) {
        let Ok(mut dirty) = self.dirty.lock() else {
            std::thread::sleep(dur);
            return;
        };
        if *dirty {
            *dirty = false;
            return;
        }
        if let Ok((mut guard, _)) = self.cv.wait_timeout(dirty, dur) {
            *guard = false;
        }
    }
}

#[derive(Debug)]
pub struct PollPacer {
    last_cursor: Option<(f64, f64)>,
    idle_ticks: u32,
    current_ms: u64,
    was_visible: bool,
    prev_down: bool,
    drag_captured: bool,
}

impl Default for PollPacer {
    fn default() -> Self {
        Self {
            last_cursor: None,
            idle_ticks: 0,
            current_ms: POLL_MS,
            was_visible: false,
            prev_down: false,
            drag_captured: false,
        }
    }
}

impl PollPacer {
    pub fn on_hidden(&mut self) -> bool {
        let changed = self.was_visible;
        *self = Self::default();
        changed
    }

    pub fn note_cursor(&mut self, next: Option<(f64, f64)>) -> bool {
        let moved = match (self.last_cursor, next) {
            (Some((lx, ly)), Some((nx, ny))) => (nx - lx).abs() > 0.01 || (ny - ly).abs() > 0.01,
            (None, None) => false,
            _ => true,
        };
        self.last_cursor = next;
        moved
    }

    /// Latches button hold only when the press began over an overlay hit region so drags
    /// starting on real desktop windows never turn the overlay opaque to cursor events.
    pub fn update_drag(&mut self, down: bool, over: bool) -> bool {
        let captured = down && (self.drag_captured || (!self.prev_down && over));
        self.prev_down = down;
        self.drag_captured = captured;
        captured
    }

    /// Keeps 60 Hz (`POLL_MS`) whenever hit regions are published so entering a small pin or
    /// dock never waits behind backoff; gently backs off to `BACKOFF_MAX_MS` when empty.
    pub fn next_delay(&mut self, active: bool, has_regions: bool) -> u64 {
        self.was_visible = true;
        if active || has_regions {
            self.idle_ticks = 0;
            self.current_ms = POLL_MS;
        } else {
            self.idle_ticks = self.idle_ticks.saturating_add(1);
            if self.idle_ticks >= IDLE_TICKS_BEFORE_BACKOFF {
                self.current_ms = (self.current_ms + BACKOFF_STEP_MS).min(BACKOFF_MAX_MS);
            }
        }
        self.current_ms
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::time::Instant;

    #[test]
    fn pacer_stays_fast_with_regions_and_caps_empty_backoff() {
        let mut p = PollPacer::default();
        for _ in 0..24 {
            assert_eq!(p.next_delay(false, true), POLL_MS);
        }
        for _ in 0..IDLE_TICKS_BEFORE_BACKOFF - 1 {
            assert_eq!(p.next_delay(false, false), POLL_MS);
        }
        assert!(p.next_delay(false, false) > POLL_MS);
        for _ in 0..16 {
            assert!(p.next_delay(false, false) <= BACKOFF_MAX_MS);
        }
        assert_eq!(p.current_ms, BACKOFF_MAX_MS);
        assert_eq!(p.next_delay(true, false), POLL_MS);
        assert!(p.on_hidden() && !p.on_hidden());
    }

    #[test]
    fn drag_latch_captures_only_presses_started_over_hit() {
        let mut p = PollPacer::default();
        // Real desktop drag starting outside overlay never latches.
        assert!(!p.update_drag(true, false));
        assert!(!p.update_drag(true, true));
        assert!(!p.update_drag(false, false));
        // Overlay drag starting on a hit rect stays latched after leaving it.
        assert!(p.update_drag(true, true));
        assert!(p.update_drag(true, false));
        assert!(!p.update_drag(false, false));
        // Hidden resets any in-flight latch cleanly.
        assert!(p.update_drag(true, true));
        p.next_delay(true, true);
        assert!(p.on_hidden());
        assert!(!p.update_drag(true, false));
    }

    #[test]
    fn wake_signal_breaks_wait_and_preserves_pre_wake() {
        let sig = Arc::new(WakeSignal::default());
        sig.wake();
        let t0 = Instant::now();
        sig.wait_timeout(Duration::from_millis(500));
        assert!(t0.elapsed() < Duration::from_millis(120));

        let sig2 = Arc::clone(&sig);
        let t1 = Instant::now();
        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(15));
            sig2.wake();
        });
        sig.wait_timeout(Duration::from_millis(500));
        assert!(t1.elapsed() < Duration::from_millis(200));
        let _ = handle.join();
    }
}

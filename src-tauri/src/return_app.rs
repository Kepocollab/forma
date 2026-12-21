//! Smooth "Masquer" return: the overlay paints its retained snapshot cover over the main-window
//! rect, the shell shows the hidden main webview underneath and asks its page to resume (apply
//! theme, paint two frames, ack `main_painted`), then the overlay fades the cover away and the
//! shell hides it and focuses main. Bounded watchdogs guarantee the overlay never sticks when
//! main or the overlay page fails to ack.
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::overlay::{main_window, overlay_window};
use crate::OverlayState;

/// Main webview paint-ack budget (2 rAF + 140 ms JS cap in practice; covers throttled backgrounds).
const MAIN_ACK_WAIT_MS: u64 = 800;
/// Overlay cover-fade budget (120 ms CSS opacity fade + slack).
const REVEAL_WAIT_MS: u64 = 240;

/// Tokenised state for the overlay -> app handoff; `active == 0` means no return is in flight.
#[derive(Default)]
pub struct ReturnState {
    next: AtomicU64,
    active: AtomicU64,
    revealing: AtomicU64,
}

impl ReturnState {
    fn begin(&self) -> u64 {
        let token = self.next.fetch_add(1, Ordering::SeqCst).saturating_add(1);
        if token == 0 {
            return 0;
        }
        match self.active.compare_exchange(0, token, Ordering::SeqCst, Ordering::SeqCst) {
            Ok(_) => {
                self.revealing.store(0, Ordering::SeqCst);
                token
            }
            Err(_) => 0,
        }
    }

    pub fn busy(&self) -> bool {
        self.active.load(Ordering::SeqCst) != 0
    }

    fn is_active(&self, token: u64) -> bool {
        token != 0 && self.active.load(Ordering::SeqCst) == token
    }

    fn claim_finish(&self, token: u64) -> bool {
        self.is_active(token)
            && self.active.compare_exchange(token, 0, Ordering::SeqCst, Ordering::SeqCst).is_ok()
    }

    fn claim_reveal(&self, token: u64) -> bool {
        if !self.is_active(token) {
            return false;
        }
        self.revealing.compare_exchange(0, token, Ordering::SeqCst, Ordering::SeqCst).is_ok()
    }

    fn cancel(&self) -> bool {
        self.active.swap(0, Ordering::SeqCst) != 0
    }
}

#[tauri::command]
pub fn hide_overlay(app: AppHandle, theme: Option<String>, lang: Option<String>, cover: Option<bool>) {
    leave_overlay(&app, theme, lang, cover.unwrap_or(false));
}

/// Main-page ack: its webview is shown, themed and has painted two frames; start the cover fade.
#[tauri::command]
pub fn main_painted(app: AppHandle, seq: u64) {
    release_main(&app, seq);
}

/// Overlay-page ack: the snapshot cover finished fading onto the live main window; hide overlay.
#[tauri::command]
pub fn return_revealed(app: AppHandle, seq: u64) {
    finish_return(&app, seq);
}

/// "Masquer": smooth handoff when the overlay already painted its snapshot cover, direct otherwise.
pub fn leave_overlay(app: &AppHandle, theme: Option<String>, lang: Option<String>, smooth: bool) {
    if smooth {
        if let Some(state) = app.try_state::<OverlayState>() {
            let overlay_visible = state.visible.load(Ordering::SeqCst)
                && overlay_window(app).and_then(|w| w.is_visible().ok()).unwrap_or(false);
            if overlay_visible {
                // A second click while the handoff is in flight is a no-op.
                if state.ret.busy() {
                    return;
                }
                if start_return(app, &state, theme.as_deref(), lang.as_deref()).is_some() {
                    return;
                }
            }
        }
    }
    show_app_sync(app, theme.as_deref(), lang.as_deref());
}

fn dispatch_resume(app: &AppHandle, seq: u64, theme: Option<&str>, lang: Option<&str>) {
    if let Some(main) = main_window(app) {
        let detail = json!({ "seq": seq, "theme": clean_theme(theme), "lang": clean_lang(lang) });
        if let Err(err) = main.eval(&event_script("forma-resume", &detail)) {
            eprintln!("[return] resume dispatch failed: {err}");
        }
    }
}

fn start_return(
    app: &AppHandle,
    state: &OverlayState,
    theme: Option<&str>,
    lang: Option<&str>,
) -> Option<u64> {
    let token = state.ret.begin();
    if token == 0 {
        return None;
    }
    state.hit.pause_regions();
    state.hit.ignoring.store(true, Ordering::Relaxed);
    state.hit.over_hit.store(false, Ordering::Relaxed);
    if let Some(overlay) = overlay_window(app) {
        let _ = overlay.set_ignore_cursor_events(true);
    }
    if let Ok(mut slot) = state.pending.lock() {
        *slot = None;
    }
    // Surface main under the overlay snapshot without stealing focus yet.
    show_main(app, false);
    dispatch_resume(app, token, theme, lang);
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(MAIN_ACK_WAIT_MS));
        finish_return(&handle, token);
    });
    Some(token)
}

fn release_main(app: &AppHandle, token: u64) {
    let Some(state) = app.try_state::<OverlayState>() else { return; };
    if !state.ret.claim_reveal(token) {
        return;
    }
    let Some(overlay) = overlay_window(app) else {
        finish_return(app, token);
        return;
    };
    if let Err(err) = overlay.eval(&event_script("forma-return-reveal", &json!({ "seq": token }))) {
        eprintln!("[return] reveal dispatch failed: {err}");
        finish_return(app, token);
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(REVEAL_WAIT_MS));
        finish_return(&handle, token);
    });
}

fn finish_return(app: &AppHandle, token: u64) -> bool {
    let Some(state) = app.try_state::<OverlayState>() else { return false; };
    if !state.ret.claim_finish(token) {
        return false;
    }
    reset_overlay_state(&state);
    if let Some(overlay) = overlay_window(app) {
        let _ = overlay.set_ignore_cursor_events(true);
        let _ = overlay.hide();
        let _ = overlay.eval("window.dispatchEvent(new CustomEvent('forma-hide'));");
    }
    show_main(app, true);
    true
}

/// Direct return to the app window (tray, Dock reopen, deep link without payload, no-cover fallback).
pub fn show_app(app: &AppHandle) {
    show_app_sync(app, None, None);
}

fn show_app_sync(app: &AppHandle, theme: Option<&str>, lang: Option<&str>) {
    if let Some(state) = app.try_state::<OverlayState>() {
        state.ret.cancel();
        reset_overlay_state(&state);
    }
    if let Some(overlay) = overlay_window(app) {
        let _ = overlay.set_ignore_cursor_events(true);
        let _ = overlay.hide();
        let _ = overlay.eval("window.dispatchEvent(new CustomEvent('forma-hide'));");
    }
    show_main(app, true);
    dispatch_resume(app, 0, theme, lang);
}

/// Aborts an in-flight return when a new launch arrives: main goes back behind the overlay.
pub fn cancel_return(app: &AppHandle, state: &OverlayState) -> bool {
    if !state.ret.cancel() {
        return false;
    }
    state.hit.restore_regions();
    if let Some(main) = main_window(app) {
        let _ = main.hide();
    }
    true
}

fn reset_overlay_state(state: &OverlayState) {
    state.enter_seq.fetch_add(1, Ordering::SeqCst);
    state.launched.store(0, Ordering::SeqCst);
    state.capture_done.store(0, Ordering::SeqCst);
    state.handoff_done.store(0, Ordering::SeqCst);
    if let Ok(mut slot) = state.handoff_trait.lock() { *slot = None; }
    if let Ok(mut slot) = state.pending.lock() { *slot = None; }
    if let Ok(mut slot) = state.cover.lock() { *slot = None; }
    state.hit.clear_all_regions();
    state.linked_window_id.store(0, Ordering::Relaxed);
    state.visible.store(false, Ordering::SeqCst);
    state.hit.ignoring.store(true, Ordering::Relaxed);
    state.hit.over_hit.store(false, Ordering::Relaxed);
}

fn show_main(app: &AppHandle, focus: bool) {
    let Some(window) = main_window(app) else { return; };
    let no_focus = crate::env_flag("FORMA_NO_FOCUS");
    let app_h = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = window.unminimize();
        #[cfg(target_os = "macos")]
        if !focus {
            if let Some(ov) = overlay_window(&app_h) {
                if crate::overlay_macos::order_main_below(&window, &ov) { return; }
            }
        }
        #[cfg(target_os = "windows")]
        if !focus {
            if let Some(ov) = overlay_window(&app_h) {
                if crate::windows_win32::order_main_below_overlay(&window, &ov) { return; }
            }
        }
        if focus && !no_focus {
            #[cfg(target_os = "macos")]
            let _ = app_h.show();
        }
        if let Err(err) = window.show() { eprintln!("[app] show failed: {err}"); }
        if focus && !no_focus {
            let _ = window.set_ignore_cursor_events(false);
            if let Err(err) = window.set_focus() { eprintln!("[app] focus failed: {err}"); }
        }
    });
}

fn clean_theme(value: Option<&str>) -> Option<&'static str> {
    match value { Some("light") => Some("light"), Some("dark") => Some("dark"), _ => None }
}

fn clean_lang(value: Option<&str>) -> Option<&'static str> {
    match value { Some("fr") => Some("fr"), Some("en") => Some("en"), _ => None }
}

fn event_script(name: &str, detail: &Value) -> String {
    let raw = detail.to_string().replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029");
    format!("window.dispatchEvent(new CustomEvent('{name}',{{detail:{raw}}}));")
}

#[cfg(test)]
mod tests {
    use super::ReturnState;

    #[test]
    fn tokens_serialise_duplicate_clicks_and_reject_stale_acks() {
        let ret = ReturnState::default();
        assert!(!ret.busy());
        let first = ret.begin();
        assert!(first > 0 && ret.busy());
        assert_eq!(ret.begin(), 0, "second click while returning is ignored");
        assert!(!ret.claim_reveal(first + 1), "stale reveal ack rejected");
        assert!(ret.claim_reveal(first), "first main ack starts the fade once");
        assert!(!ret.claim_reveal(first), "duplicate main ack ignored");
        assert!(ret.claim_finish(first), "finish claims the transition");
        assert!(!ret.claim_finish(first), "finish is idempotent");
        assert!(!ret.busy());
        let second = ret.begin();
        assert!(second > first);
        assert!(!ret.claim_reveal(first));
        assert!(ret.cancel());
        assert!(!ret.cancel());
        assert!(!ret.claim_finish(second), "cancelled return never finishes");
    }
}

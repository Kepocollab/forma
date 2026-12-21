//! macOS AppKit window styling, atomic frame placement, and stacking helpers for the
//! transparent desktop overlay. Keeps normal mode and `FORMA_NO_FOCUS` identical:
//! `NSStatusWindowLevel` (25), `hidesOnDeactivate = NO`, and `FullScreenAuxiliary |
//! Stationary | IgnoresCycle` (preserving Tauri's `CanJoinAllSpaces`; never `MoveToActiveSpace`).
#![cfg(target_os = "macos")]

use std::ffi::{c_char, c_void};
use std::sync::atomic::{AtomicU32, Ordering};

use tauri::WebviewWindow;

type Id = *mut c_void;
static OVERLAY_WINDOW_NUM: AtomicU32 = AtomicU32::new(0);

const FULL_SCREEN_AUXILIARY: usize = 1 << 8;
const STATIONARY: usize = 1 << 4;
const IGNORES_CYCLE: usize = 1 << 6;
const NS_STATUS_WINDOW_LEVEL: isize = 25;
const NS_WINDOW_BELOW: isize = -1;

#[repr(C)] #[derive(Clone, Copy, Debug, PartialEq)] struct NSPoint { x: f64, y: f64 }
#[repr(C)] #[derive(Clone, Copy, Debug, PartialEq)] struct NSSize { width: f64, height: f64 }
#[repr(C)] #[derive(Clone, Copy, Debug, PartialEq)] struct NSRect { origin: NSPoint, size: NSSize }

extern "C" {
    fn objc_getClass(name: *const c_char) -> Id;
    fn sel_registerName(name: *const c_char) -> *mut c_void;
    fn objc_msgSend();
}

unsafe fn sel(name: &[u8]) -> *mut c_void { sel_registerName(name.as_ptr() as *const c_char) }
unsafe fn send_id(obj: Id, name: &[u8]) -> Id { let f: extern "C" fn(Id, *mut c_void) -> Id = std::mem::transmute(objc_msgSend as unsafe extern "C" fn()); f(obj, sel(name)) }
unsafe fn send_usize(obj: Id, name: &[u8]) -> usize { let f: extern "C" fn(Id, *mut c_void) -> usize = std::mem::transmute(objc_msgSend as unsafe extern "C" fn()); f(obj, sel(name)) }
unsafe fn send_isize(obj: Id, name: &[u8]) -> isize { let f: extern "C" fn(Id, *mut c_void) -> isize = std::mem::transmute(objc_msgSend as unsafe extern "C" fn()); f(obj, sel(name)) }
unsafe fn send_f64(obj: Id, name: &[u8]) -> f64 { let f: extern "C" fn(Id, *mut c_void) -> f64 = std::mem::transmute(objc_msgSend as unsafe extern "C" fn()); f(obj, sel(name)) }

unsafe fn send_rect(obj: Id, name: &[u8]) -> NSRect {
    let s = sel(name);
    #[cfg(target_arch = "x86_64")]
    {
        extern "C" {
            fn objc_msgSend_stret(ret: *mut NSRect, obj: Id, sel: *mut c_void);
        }
        let mut out = NSRect {
            origin: NSPoint { x: 0.0, y: 0.0 },
            size: NSSize { width: 0.0, height: 0.0 },
        };
        objc_msgSend_stret(&mut out, obj, s);
        out
    }
    #[cfg(not(target_arch = "x86_64"))]
    {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let f: extern "C" fn(Id, *mut c_void) -> NSRect = std::mem::transmute(msg);
        f(obj, s)
    }
}

fn ns_window_ptr(window: &WebviewWindow) -> Option<Id> {
    let ptr = window.ns_window().ok()?;
    if ptr.is_null() { None } else { Some(ptr.cast()) }
}

fn primary_screen_height() -> Option<f64> {
    unsafe {
        let cls = objc_getClass(c"NSScreen".as_ptr());
        if cls.is_null() { return None; }
        let screens = send_id(cls, b"screens\0");
        if screens.is_null() || send_usize(screens, b"count\0") == 0 { return None; }
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let obj_at: extern "C" fn(Id, *mut c_void, usize) -> Id = std::mem::transmute(msg);
        let primary = obj_at(screens, sel(b"objectAtIndex:\0"), 0);
        if primary.is_null() { return None; }
        let h = send_rect(primary, b"frame\0").size.height;
        if h.is_finite() && h > 0.0 { Some(h) } else { None }
    }
}

fn top_left_to_cocoa(lx: f64, ly: f64, lw: f64, lh: f64, primary_h: f64) -> NSRect {
    NSRect { origin: NSPoint { x: lx, y: primary_h - (ly + lh) }, size: NSSize { width: lw, height: lh } }
}

fn cocoa_to_top_left(frame: NSRect, primary_h: f64) -> (f64, f64, f64, f64) {
    (frame.origin.x, primary_h - (frame.origin.y + frame.size.height), frame.size.width, frame.size.height)
}

/// Reads `NSWindow.windowNumber` on the main thread and caches it for off-thread CoreGraphics capture.
pub fn overlay_cg_window_number(window: &WebviewWindow) -> Option<u32> {
    let ns_win = ns_window_ptr(window)?;
    let num = unsafe { send_isize(ns_win, b"windowNumber\0") };
    if num > 0 && num <= u32::MAX as isize {
        let wid = num as u32;
        OVERLAY_WINDOW_NUM.store(wid, Ordering::Relaxed);
        Some(wid)
    } else { None }
}

pub fn cached_overlay_window_number() -> Option<u32> {
    let n = OVERLAY_WINDOW_NUM.load(Ordering::Relaxed);
    (n > 0).then_some(n)
}

unsafe fn screen_visible_top_left(screen: Id, primary_h: f64) -> Option<(f64, f64, f64, f64)> {
    if screen.is_null() { return None; }
    let (lx, ly, lw, lh) = cocoa_to_top_left(send_rect(screen, b"visibleFrame\0"), primary_h);
    (lw > 0.0 && lh > 0.0 && [lx, ly, lw, lh].iter().all(|v| v.is_finite())).then_some((lx, ly, lw, lh))
}

/// Reads live `NSScreen.visibleFrame` (excluding menu bar/notch & Dock) for `window`'s screen in top-left points.
pub fn active_screen_visible_frame(window: &WebviewWindow) -> Option<(f64, f64, f64, f64)> {
    let primary_h = primary_screen_height()?;
    unsafe {
        let screen = ns_window_ptr(window).map(|ns| send_id(ns, b"screen\0")).filter(|s| !s.is_null()).or_else(|| {
            let cls = objc_getClass(c"NSScreen".as_ptr());
            if cls.is_null() { return None; }
            let main = send_id(cls, b"mainScreen\0");
            (!main.is_null()).then_some(main)
        })?;
        screen_visible_top_left(screen, primary_h)
    }
}

/// Reads live `NSScreen.visibleFrame` in top-left points for the display containing `(cx, cy)`.
pub fn visible_frame_at_point(cx: f64, cy: f64) -> Option<(f64, f64, f64, f64)> {
    if !cx.is_finite() || !cy.is_finite() { return None; }
    let primary_h = primary_screen_height()?;
    unsafe {
        let cls = objc_getClass(c"NSScreen".as_ptr());
        if cls.is_null() { return None; }
        let screens = send_id(cls, b"screens\0");
        if screens.is_null() { return None; }
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let obj_at: extern "C" fn(Id, *mut c_void, usize) -> Id = std::mem::transmute(msg);
        for i in 0..send_usize(screens, b"count\0") {
            let scr = obj_at(screens, sel(b"objectAtIndex:\0"), i);
            if scr.is_null() { continue; }
            let (fx, fy, fw, fh) = cocoa_to_top_left(send_rect(scr, b"frame\0"), primary_h);
            if cx >= fx && cx < fx + fw && cy >= fy && cy < fy + fh {
                return screen_visible_top_left(scr, primary_h);
            }
        }
        None
    }
}

/// Applies non-hiding, stationary, full-screen-auxiliary status-level styling on the main thread.
pub fn apply_overlay_style(window: &WebviewWindow) {
    let _ = overlay_cg_window_number(window);
    let Some(ns_win) = ns_window_ptr(window) else { return; };
    unsafe {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let set_usize: extern "C" fn(Id, *mut c_void, usize) = std::mem::transmute(msg);
        let set_isize: extern "C" fn(Id, *mut c_void, isize) = std::mem::transmute(msg);
        let set_bool: extern "C" fn(Id, *mut c_void, u8) = std::mem::transmute(msg);
        let current = send_usize(ns_win, b"collectionBehavior\0");
        set_usize(ns_win, sel(b"setCollectionBehavior:\0"), current | FULL_SCREEN_AUXILIARY | STATIONARY | IGNORES_CYCLE);
        set_bool(ns_win, sel(b"setHidesOnDeactivate:\0"), 0);
        set_isize(ns_win, sel(b"setLevel:\0"), NS_STATUS_WINDOW_LEVEL);
    }
}

/// Orders the overlay front at level 25 on the main thread; focuses only when `focus` is true.
pub fn show_overlay_front(window: &WebviewWindow, focus: bool) {
    let _ = window.unminimize();
    apply_overlay_style(window);
    if let Err(err) = window.show() {
        eprintln!("[overlay] show failed: {err}");
    }
    if focus {
        let _ = window.set_focus();
    }
    apply_overlay_style(window);
    let Some(ns_win) = ns_window_ptr(window) else { return; };
    unsafe {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        if focus {
            let mk: extern "C" fn(Id, *mut c_void, Id) = std::mem::transmute(msg);
            mk(ns_win, sel(b"makeKeyAndOrderFront:\0"), std::ptr::null_mut());
        }
        let ord: extern "C" fn(Id, *mut c_void) = std::mem::transmute(msg);
        ord(ns_win, sel(b"orderFrontRegardless\0"));
    }
}

/// Reasserts overlay style and activates/focuses only if the overlay is not already key.
pub fn focus_overlay_window(window: &WebviewWindow) {
    apply_overlay_style(window);
    if window.is_focused().unwrap_or(false) {
        return;
    }
    let _ = window.set_focus();
    apply_overlay_style(window);
    let Some(ns_win) = ns_window_ptr(window) else { return; };
    unsafe {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let mk: extern "C" fn(Id, *mut c_void, Id) = std::mem::transmute(msg);
        mk(ns_win, sel(b"makeKeyAndOrderFront:\0"), std::ptr::null_mut());
        let ord: extern "C" fn(Id, *mut c_void) = std::mem::transmute(msg);
        ord(ns_win, sel(b"orderFrontRegardless\0"));
    }
}

/// Atomically sets the overlay frame in Cocoa screen points (immune to mixed-DPI drift).
pub fn fit_frame_to_work_area(window: &WebviewWindow, lx: f64, ly: f64, lw: f64, lh: f64) -> bool {
    if lw <= 0.0 || lh <= 0.0 || ![lx, ly, lw, lh].iter().all(|v| v.is_finite()) {
        return false;
    }
    let (Some(ns_win), Some(primary_h)) = (ns_window_ptr(window), primary_screen_height()) else {
        return false;
    };
    let rect = top_left_to_cocoa(lx, ly, lw, lh, primary_h);
    unsafe {
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let set_frame: extern "C" fn(Id, *mut c_void, NSRect, u8) = std::mem::transmute(msg);
        set_frame(ns_win, sel(b"setFrame:display:\0"), rect, 1);
    }
    true
}

/// Atomically reads Cocoa frame + backing scale on the main thread as `(phys_x, phys_y, phys_w, phys_h, scale)`.
pub fn read_frame_cached(window: &WebviewWindow) -> Option<(f64, f64, f64, f64, f64)> {
    let _ = overlay_cg_window_number(window);
    let (ns_win, primary_h) = (ns_window_ptr(window)?, primary_screen_height()?);
    let (frame, raw_scale) = unsafe { (send_rect(ns_win, b"frame\0"), send_f64(ns_win, b"backingScaleFactor\0")) };
    let scale = if raw_scale.is_finite() && raw_scale > 0.0 { raw_scale } else { window.scale_factor().ok()? };
    let (lx, ly, lw, lh) = cocoa_to_top_left(frame, primary_h);
    if !scale.is_finite() || scale <= 0.0 || lw <= 0.0 || lh <= 0.0 || ![lx, ly, lw, lh].iter().all(|v| v.is_finite()) {
        return None;
    }
    Some((lx * scale, ly * scale, lw * scale, lh * scale, scale))
}

/// Returns the live OS cursor in top-left global screen points.
pub fn cursor_top_left() -> Option<(f64, f64)> {
    let primary_h = primary_screen_height()?;
    let p = unsafe {
        let cls = objc_getClass(c"NSEvent".as_ptr());
        if cls.is_null() { return None; }
        let msg: unsafe extern "C" fn() = objc_msgSend;
        let loc: extern "C" fn(Id, *mut c_void) -> NSPoint = std::mem::transmute(msg);
        loc(cls, sel(b"mouseLocation\0"))
    };
    if p.x.is_finite() && p.y.is_finite() { Some((p.x, primary_h - p.y)) } else { None }
}

/// Surfaces `main` immediately below `overlay` without stealing key focus.
pub fn order_main_below(main: &WebviewWindow, overlay: &WebviewWindow) -> bool {
    let (Some(main_ns), Some(ov_ns)) = (ns_window_ptr(main), ns_window_ptr(overlay)) else {
        return false;
    };
    unsafe {
        let other_num = send_isize(ov_ns, b"windowNumber\0");
        let msg: unsafe extern "C" fn() = objc_msgSend;
        if other_num > 0 {
            let ord: extern "C" fn(Id, *mut c_void, isize, isize) = std::mem::transmute(msg);
            ord(main_ns, sel(b"orderWindow:relativeTo:\0"), NS_WINDOW_BELOW, other_num);
        } else {
            let back: extern "C" fn(Id, *mut c_void, Id) = std::mem::transmute(msg);
            back(main_ns, sel(b"orderBack:\0"), std::ptr::null_mut());
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::{cocoa_to_top_left, top_left_to_cocoa};
    #[test]
    fn converts_between_top_left_and_cocoa_across_displays() {
        let notch = top_left_to_cocoa(0.0, 38.0, 1512.0, 944.0, 982.0);
        assert_eq!(((notch.origin.x, notch.origin.y), cocoa_to_top_left(notch, 982.0)), ((0.0, 0.0), (0.0, 38.0, 1512.0, 944.0)));
        let dock = top_left_to_cocoa(0.0, 25.0, 1440.0, 805.0, 900.0);
        assert_eq!(((dock.origin.x, dock.origin.y), cocoa_to_top_left(dock, 900.0)), ((0.0, 70.0), (0.0, 25.0, 1440.0, 805.0)));
        let dock_left = top_left_to_cocoa(65.0, 25.0, 1375.0, 875.0, 900.0);
        assert_eq!(((dock_left.origin.x, dock_left.origin.y), cocoa_to_top_left(dock_left, 900.0)), ((65.0, 0.0), (65.0, 25.0, 1375.0, 875.0)));
        let right_tall = top_left_to_cocoa(1440.0, 25.0, 1920.0, 1055.0, 900.0);
        assert_eq!(((right_tall.origin.x, right_tall.origin.y), cocoa_to_top_left(right_tall, 900.0)), ((1440.0, -180.0), (1440.0, 25.0, 1920.0, 1055.0)));
        let above = top_left_to_cocoa(0.0, -1055.0, 1920.0, 1055.0, 900.0);
        assert_eq!(((above.origin.x, above.origin.y), cocoa_to_top_left(above, 900.0)), ((0.0, 900.0), (0.0, -1055.0, 1920.0, 1055.0)));
    }
}

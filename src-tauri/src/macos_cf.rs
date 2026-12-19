//! Raw CoreFoundation / CoreGraphics helpers: enumerate real on-screen macOS app windows
//! without any external crate. Window bounds and owners need no Screen Recording permission.
#![cfg(target_os = "macos")]

use std::ffi::{c_char, c_void};
use std::sync::OnceLock;

pub type CFRef = *const c_void;
pub const UTF8: u32 = 0x0800_0100;
pub const CF_SINT64: i64 = 4;
const DOUBLE: i64 = 13;
pub const MAX_CF_CHARS: isize = 16_384;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct CFRange {
    pub location: isize,
    pub length: isize,
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    pub fn CFRelease(cf: CFRef);
    pub fn CFRetain(cf: CFRef) -> CFRef;
    pub fn CFArrayGetCount(array: CFRef) -> isize;
    pub fn CFArrayGetValueAtIndex(array: CFRef, idx: isize) -> CFRef;
    pub fn CFDictionaryGetValue(dict: CFRef, key: *const c_void) -> CFRef;
    pub fn CFDictionaryCreate(
        alloc: CFRef,
        keys: *mut CFRef,
        vals: *mut CFRef,
        count: isize,
        kcb: *const c_void,
        vcb: *const c_void,
    ) -> CFRef;
    pub fn CFNumberCreate(alloc: CFRef, kind: i64, value: *const c_void) -> CFRef;
    pub fn CFNumberGetValue(num: CFRef, kind: i64, value: *mut c_void) -> bool;
    pub fn CFBooleanGetValue(b: CFRef) -> bool;
    pub fn CFStringGetCharacterAtIndex(s: CFRef, idx: isize) -> u16;
    pub fn CFStringGetBytes(
        s: CFRef,
        range: CFRange,
        enc: u32,
        loss: u8,
        ext: bool,
        buf: *mut u8,
        max_len: isize,
        used: *mut isize,
    ) -> isize;
    pub fn CFStringGetLength(s: CFRef) -> isize;
    pub fn CFStringCreateWithCString(alloc: *const c_void, s: *const c_char, enc: u32) -> CFRef;
    pub fn CFGetTypeID(cf: CFRef) -> usize;
    pub fn CFArrayGetTypeID() -> usize;
    pub fn CFDictionaryGetTypeID() -> usize;
    pub fn CFBooleanGetTypeID() -> usize;
    pub fn CFStringGetTypeID() -> usize;
    pub fn CFNumberGetTypeID() -> usize;
    pub static kCFBooleanTrue: CFRef;
    pub static kCFTypeDictionaryKeyCallBacks: u8;
    pub static kCFTypeDictionaryValueCallBacks: u8;
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> CFRef;
    static kCGWindowNumber: CFRef;
    static kCGWindowOwnerPID: CFRef;
    static kCGWindowOwnerName: CFRef;
    static kCGWindowName: CFRef;
    static kCGWindowBounds: CFRef;
    static kCGWindowLayer: CFRef;
    static kCGWindowAlpha: CFRef;
    static kCGWindowIsOnscreen: CFRef;
}

#[derive(Clone, Debug)]
pub struct CgWindow {
    pub number: i64,
    pub pid: i64,
    pub owner: String,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub on_screen: bool,
}

unsafe fn is_dict(cf: CFRef) -> bool {
    !cf.is_null() && CFGetTypeID(cf) == CFDictionaryGetTypeID()
}

/// Converts a CFString to Rust (bounded so huge editor/log buffers never spike RAM).
pub unsafe fn cf_string(cf: CFRef) -> Option<String> {
    if cf.is_null() || CFGetTypeID(cf) != CFStringGetTypeID() {
        return None;
    }
    let full_len = CFStringGetLength(cf);
    let mut len = full_len.clamp(0, MAX_CF_CHARS);
    if len == 0 {
        return Some(String::new());
    }
    // Never split a UTF-16 surrogate pair at the truncation boundary.
    if len < full_len && (0xD800..=0xDBFF).contains(&CFStringGetCharacterAtIndex(cf, len - 1)) {
        len -= 1;
        if len == 0 {
            return Some(String::new());
        }
    }
    let mut buf = vec![0u8; (len as usize) * 4];
    let mut used: isize = 0;
    let range = CFRange { location: 0, length: len };
    let converted = CFStringGetBytes(cf, range, UTF8, 0, false, buf.as_mut_ptr(), buf.len() as isize, &mut used);
    if converted <= 0 {
        return None;
    }
    buf.truncate(used.clamp(0, buf.len() as isize) as usize);
    String::from_utf8(buf).ok()
}

pub unsafe fn cf_bool(cf: CFRef) -> Option<bool> {
    if cf.is_null() || CFGetTypeID(cf) != CFBooleanGetTypeID() {
        return None;
    }
    Some(CFBooleanGetValue(cf))
}

pub unsafe fn cf_number_f64(cf: CFRef) -> Option<f64> {
    if cf.is_null() || CFGetTypeID(cf) != CFNumberGetTypeID() {
        return None;
    }
    let mut out: f64 = 0.0;
    CFNumberGetValue(cf, DOUBLE, &mut out as *mut f64 as *mut c_void).then_some(out)
}

pub unsafe fn cf_number_i64(cf: CFRef) -> Option<i64> {
    if cf.is_null() || CFGetTypeID(cf) != CFNumberGetTypeID() {
        return None;
    }
    let mut out: i64 = 0;
    CFNumberGetValue(cf, CF_SINT64, &mut out as *mut i64 as *mut c_void).then_some(out)
}

unsafe fn dict_f64(dict: CFRef, key: CFRef) -> Option<f64> {
    is_dict(dict).then(|| cf_number_f64(CFDictionaryGetValue(dict, key))).flatten()
}

unsafe fn dict_i64(dict: CFRef, key: CFRef) -> Option<i64> {
    is_dict(dict).then(|| cf_number_i64(CFDictionaryGetValue(dict, key))).flatten()
}

unsafe fn dict_bool(dict: CFRef, key: CFRef) -> Option<bool> {
    is_dict(dict).then(|| cf_bool(CFDictionaryGetValue(dict, key))).flatten()
}

unsafe fn dict_str(dict: CFRef, key: CFRef) -> String {
    if !is_dict(dict) {
        return String::new();
    }
    let value = CFDictionaryGetValue(dict, key);
    if value.is_null() { String::new() } else { cf_string(value).unwrap_or_default() }
}

struct WindowKeys {
    layer: CFRef,
    alpha: CFRef,
    is_onscreen: CFRef,
    owner_pid: CFRef,
    number: CFRef,
    owner_name: CFRef,
    name: CFRef,
    bounds: CFRef,
    bx: CFRef,
    by: CFRef,
    bw: CFRef,
    bh: CFRef,
}

unsafe impl Send for WindowKeys {}
unsafe impl Sync for WindowKeys {}

fn window_keys() -> &'static WindowKeys {
    static KEYS: OnceLock<WindowKeys> = OnceLock::new();
    KEYS.get_or_init(|| unsafe {
        let mk = |s: &[u8]| CFStringCreateWithCString(std::ptr::null(), s.as_ptr() as *const c_char, UTF8);
        WindowKeys {
            layer: kCGWindowLayer,
            alpha: kCGWindowAlpha,
            is_onscreen: kCGWindowIsOnscreen,
            owner_pid: kCGWindowOwnerPID,
            number: kCGWindowNumber,
            owner_name: kCGWindowOwnerName,
            name: kCGWindowName,
            bounds: kCGWindowBounds,
            bx: mk(b"X\0"),
            by: mk(b"Y\0"),
            bw: mk(b"Width\0"),
            bh: mk(b"Height\0"),
        }
    })
}

unsafe fn read_bounds(dict: CFRef, k: &WindowKeys) -> Option<(f64, f64, f64, f64)> {
    let bounds = CFDictionaryGetValue(dict, k.bounds);
    if !is_dict(bounds) {
        return None;
    }
    let (x, y, w, h) = (dict_f64(bounds, k.bx)?, dict_f64(bounds, k.by)?, dict_f64(bounds, k.bw)?, dict_f64(bounds, k.bh)?);
    if !x.is_finite() || !y.is_finite() || !w.is_finite() || !h.is_finite() || w < 80.0 || h < 60.0 {
        return None;
    }
    Some((x, y, w, h))
}

unsafe fn parse_window(dict: CFRef, k: &WindowKeys, own_pid: i64, force_on_screen: Option<bool>) -> Option<CgWindow> {
    if !is_dict(dict) || dict_i64(dict, k.layer).unwrap_or(-1) != 0 || dict_f64(dict, k.alpha).unwrap_or(1.0) < 0.15 {
        return None;
    }
    let pid = dict_i64(dict, k.owner_pid).unwrap_or(0);
    if pid <= 0 || pid == own_pid {
        return None;
    }
    let on_screen = force_on_screen.unwrap_or_else(|| dict_bool(dict, k.is_onscreen).unwrap_or(false));
    let (x, y, w, h) = read_bounds(dict, k)?;
    let owner = dict_str(dict, k.owner_name);
    if owner.is_empty() {
        return None;
    }
    Some(CgWindow { number: dict_i64(dict, k.number).unwrap_or(0), pid, owner, name: dict_str(dict, k.name), x, y, w, h, on_screen })
}

/// On-screen, layer-0 application windows in front-to-back stacking order.
pub fn list_app_windows() -> Vec<CgWindow> {
    let mut out = Vec::new();
    let k = window_keys();
    let own_pid = std::process::id() as i64;
    unsafe {
        // kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements
        let array = CGWindowListCopyWindowInfo(1 | 16, 0);
        if array.is_null() {
            return out;
        }
        if CFGetTypeID(array) == CFArrayGetTypeID() {
            for i in 0..CFArrayGetCount(array) {
                if let Some(win) = parse_window(CFArrayGetValueAtIndex(array, i), k, own_pid, Some(true)) {
                    out.push(win);
                }
            }
        }
        CFRelease(array);
    }
    out
}

fn window_info(number: i64, require_on_screen: bool) -> Option<CgWindow> {
    if number <= 0 || number > u32::MAX as i64 {
        return None;
    }
    let k = window_keys();
    let own_pid = std::process::id() as i64;
    unsafe {
        // kCGWindowListOptionIncludingWindow (8)
        let array = CGWindowListCopyWindowInfo(8, number as u32);
        if array.is_null() {
            return None;
        }
        let mut found = None;
        if CFGetTypeID(array) == CFArrayGetTypeID() && CFArrayGetCount(array) > 0 {
            if let Some(mut win) = parse_window(CFArrayGetValueAtIndex(array, 0), k, own_pid, None) {
                win.number = number;
                if !require_on_screen || win.on_screen {
                    found = Some(win);
                }
            }
        }
        CFRelease(array);
        found
    }
}

pub fn window_by_id(number: i64) -> Option<CgWindow> {
    window_info(number, true)
}

/// Checks whether a CGWindowNumber still exists in WindowServer (even off-screen or on another
/// Space). `on_screen` distinguishes visible windows from hidden/other-Space ones.
pub fn window_alive(number: i64) -> Option<CgWindow> {
    window_info(number, false)
}

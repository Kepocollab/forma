//! Raw CoreFoundation / CoreGraphics helpers: enumerate real on-screen macOS app windows
//! without any external crate. Window bounds and owners need no Screen Recording permission.
#![cfg(target_os = "macos")]

use std::ffi::{c_char, c_void};

pub type CFRef = *const c_void;
pub const UTF8: u32 = 0x0800_0100;
const SINT64: i64 = 4;
const DOUBLE: i64 = 13;

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    pub fn CFRelease(cf: CFRef);
    pub fn CFArrayGetCount(array: CFRef) -> isize;
    pub fn CFArrayGetValueAtIndex(array: CFRef, idx: isize) -> CFRef;
    pub fn CFDictionaryGetValue(dict: CFRef, key: *const c_void) -> CFRef;
    pub fn CFNumberGetValue(num: CFRef, kind: i64, value: *mut c_void) -> bool;
    pub fn CFStringGetCString(s: CFRef, buf: *mut c_char, size: isize, enc: u32) -> bool;
    pub fn CFStringGetLength(s: CFRef) -> isize;
    pub fn CFStringCreateWithCString(alloc: *const c_void, s: *const c_char, enc: u32) -> CFRef;
    pub fn CFGetTypeID(cf: CFRef) -> usize;
    pub fn CFStringGetTypeID() -> usize;
    pub fn CFNumberGetTypeID() -> usize;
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
}

/// Converts a CFString to Rust; returns None for non-strings or invalid UTF-8.
pub unsafe fn cf_string(cf: CFRef) -> Option<String> {
    if cf.is_null() || CFGetTypeID(cf) != CFStringGetTypeID() {
        return None;
    }
    let len = CFStringGetLength(cf).max(0) as usize;
    let mut buf = vec![0u8; len * 4 + 1];
    if !CFStringGetCString(cf, buf.as_mut_ptr() as *mut c_char, buf.len() as isize, UTF8) {
        return None;
    }
    let end = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
    buf.truncate(end);
    String::from_utf8(buf).ok()
}

pub unsafe fn cf_number_f64(cf: CFRef) -> Option<f64> {
    if cf.is_null() || CFGetTypeID(cf) != CFNumberGetTypeID() {
        return None;
    }
    let mut out: f64 = 0.0;
    if CFNumberGetValue(cf, DOUBLE, &mut out as *mut f64 as *mut c_void) {
        Some(out)
    } else {
        None
    }
}

pub unsafe fn cf_number_i64(cf: CFRef) -> Option<i64> {
    if cf.is_null() || CFGetTypeID(cf) != CFNumberGetTypeID() {
        return None;
    }
    let mut out: i64 = 0;
    if CFNumberGetValue(cf, SINT64, &mut out as *mut i64 as *mut c_void) {
        Some(out)
    } else {
        None
    }
}

unsafe fn dict_f64(dict: CFRef, key: CFRef) -> Option<f64> {
    cf_number_f64(CFDictionaryGetValue(dict, key))
}

unsafe fn dict_i64(dict: CFRef, key: CFRef) -> Option<i64> {
    cf_number_i64(CFDictionaryGetValue(dict, key))
}

unsafe fn dict_str(dict: CFRef, key: CFRef) -> String {
    let value = CFDictionaryGetValue(dict, key);
    if value.is_null() {
        String::new()
    } else {
        cf_string(value).unwrap_or_default()
    }
}

/// On-screen, layer-0 application windows in front-to-back stacking order.
pub fn list_app_windows() -> Vec<CgWindow> {
    let mut out = Vec::new();
    unsafe {
        // kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements
        let array = CGWindowListCopyWindowInfo(1 | 16, 0);
        if array.is_null() {
            return out;
        }
        let count = CFArrayGetCount(array);
        let key_x = CFStringCreateWithCString(std::ptr::null(), b"X\0".as_ptr() as *const c_char, UTF8);
        let key_y = CFStringCreateWithCString(std::ptr::null(), b"Y\0".as_ptr() as *const c_char, UTF8);
        let key_w = CFStringCreateWithCString(std::ptr::null(), b"Width\0".as_ptr() as *const c_char, UTF8);
        let key_h = CFStringCreateWithCString(std::ptr::null(), b"Height\0".as_ptr() as *const c_char, UTF8);
        for i in 0..count {
            let dict = CFArrayGetValueAtIndex(array, i);
            if dict.is_null() {
                continue;
            }
            let layer = dict_i64(dict, kCGWindowLayer).unwrap_or(-1);
            let alpha = dict_f64(dict, kCGWindowAlpha).unwrap_or(1.0);
            if layer != 0 || alpha < 0.05 {
                continue;
            }
            let bounds = CFDictionaryGetValue(dict, kCGWindowBounds);
            if bounds.is_null() {
                continue;
            }
            let (Some(x), Some(y), Some(w), Some(h)) = (
                dict_f64(bounds, key_x),
                dict_f64(bounds, key_y),
                dict_f64(bounds, key_w),
                dict_f64(bounds, key_h),
            ) else {
                continue;
            };
            if w < 80.0 || h < 60.0 {
                continue;
            }
            let owner = dict_str(dict, kCGWindowOwnerName);
            if owner.is_empty() {
                continue;
            }
            out.push(CgWindow {
                number: dict_i64(dict, kCGWindowNumber).unwrap_or(0),
                pid: dict_i64(dict, kCGWindowOwnerPID).unwrap_or(0),
                owner,
                name: dict_str(dict, kCGWindowName),
                x,
                y,
                w,
                h,
            });
        }
        for key in [key_x, key_y, key_w, key_h] {
            if !key.is_null() {
                CFRelease(key);
            }
        }
        CFRelease(array);
    }
    out
}

pub fn window_by_id(number: i64) -> Option<CgWindow> {
    list_app_windows().into_iter().find(|w| w.number == number)
}

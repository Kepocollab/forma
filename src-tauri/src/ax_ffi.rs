//! Raw macOS Accessibility (AXUIElement) helpers: attribute copies, frames and AXValue decoding.
#![cfg(target_os = "macos")]

use crate::macos_cf::{cf_number_f64, cf_string, CFRef};
use std::ffi::{c_char, c_void};

pub type AXEl = CFRef;

#[repr(C)]
#[derive(Clone, Copy)]
struct CGPoint {
    x: f64,
    y: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct CGSize {
    width: f64,
    height: f64,
}

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXUIElementCopyAttributeValue(el: AXEl, attr: CFRef, value: *mut CFRef) -> i32;
    fn AXValueGetValue(value: CFRef, kind: u32, out: *mut c_void) -> bool;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(cf: CFRef);
    fn CFGetTypeID(cf: CFRef) -> usize;
    fn CFStringGetTypeID() -> usize;
    fn CFNumberGetTypeID() -> usize;
    fn CFStringCreateWithCString(alloc: CFRef, s: *const c_char, enc: u32) -> CFRef;
}

pub struct Keys {
    pub windows: CFRef,
    pub focused: CFRef,
    pub children: CFRef,
    pub role: CFRef,
    pub subrole: CFRef,
    pub title: CFRef,
    pub value: CFRef,
    pub desc: CFRef,
    pub placeholder: CFRef,
    pub position: CFRef,
    pub size: CFRef,
}

unsafe fn make_cf(s: &str) -> CFRef {
    let c = std::ffi::CString::new(s).unwrap_or_default();
    CFStringCreateWithCString(std::ptr::null(), c.as_ptr(), crate::macos_cf::UTF8)
}

impl Keys {
    pub unsafe fn new() -> Self {
        Self {
            windows: make_cf("AXWindows"),
            focused: make_cf("AXFocusedWindow"),
            children: make_cf("AXChildren"),
            role: make_cf("AXRole"),
            subrole: make_cf("AXSubrole"),
            title: make_cf("AXTitle"),
            value: make_cf("AXValue"),
            desc: make_cf("AXDescription"),
            placeholder: make_cf("AXPlaceholderValue"),
            position: make_cf("AXPosition"),
            size: make_cf("AXSize"),
        }
    }
    pub unsafe fn free(&self) {
        for key in [
            self.windows, self.focused, self.children, self.role, self.subrole,
            self.title, self.value, self.desc, self.placeholder, self.position, self.size,
        ] {
            if !key.is_null() {
                CFRelease(key);
            }
        }
    }
}

pub unsafe fn attr_copy(el: AXEl, key: CFRef) -> Option<CFRef> {
    if key.is_null() {
        return None;
    }
    let mut out: CFRef = std::ptr::null();
    let err = AXUIElementCopyAttributeValue(el, key, &mut out);
    if err == 0 && !out.is_null() {
        Some(out)
    } else {
        None
    }
}

pub unsafe fn attr_str(el: AXEl, key: CFRef) -> Option<String> {
    let v = attr_copy(el, key)?;
    let s = cf_string(v);
    CFRelease(v);
    s
}

pub unsafe fn attr_text(el: AXEl, key: CFRef) -> Option<String> {
    let v = attr_copy(el, key)?;
    let out = if CFGetTypeID(v) == CFStringGetTypeID() {
        cf_string(v)
    } else if CFGetTypeID(v) == CFNumberGetTypeID() {
        cf_number_f64(v).map(|n| {
            if (n.fract()).abs() < 1e-9 {
                format!("{n:.0}")
            } else {
                format!("{n:.2}")
            }
        })
    } else {
        None
    };
    CFRelease(v);
    out
}

pub unsafe fn frame_of(el: AXEl, keys: &Keys) -> Option<(f64, f64, f64, f64)> {
    let p = attr_copy(el, keys.position)?;
    let s = attr_copy(el, keys.size)?;
    let mut pt = CGPoint { x: 0.0, y: 0.0 };
    let mut sz = CGSize { width: 0.0, height: 0.0 };
    let ok_p = AXValueGetValue(p, 1, &mut pt as *mut CGPoint as *mut c_void);
    let ok_s = AXValueGetValue(s, 2, &mut sz as *mut CGSize as *mut c_void);
    CFRelease(p);
    CFRelease(s);
    if ok_p && ok_s && sz.width > 0.0 && sz.height > 0.0 {
        Some((pt.x, pt.y, sz.width, sz.height))
    } else {
        None
    }
}

pub fn trusted() -> bool {
    unsafe { AXIsProcessTrusted() }
}

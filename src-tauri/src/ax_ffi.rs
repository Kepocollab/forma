//! Raw macOS Accessibility (AXUIElement) helpers: attribute copies, parameterized text ranges,
//! frames and AXValue decoding with strict CFType and finiteness validation.
#![cfg(target_os = "macos")]

use crate::macos_cf::{
    cf_bool, cf_number_f64, cf_number_i64, cf_string, kCFBooleanTrue,
    kCFTypeDictionaryKeyCallBacks, kCFTypeDictionaryValueCallBacks, CFDictionaryCreate,
    CFGetTypeID, CFNumberCreate, CFNumberGetTypeID, CFRange, CFRef, CFRelease,
    CFStringCreateWithCString, CFStringGetTypeID, CF_SINT64, UTF8,
};
use std::ffi::{c_char, c_void};
use std::sync::OnceLock;

pub type AXEl = CFRef;

const AX_POINT: u32 = 1;
const AX_SIZE: u32 = 2;
const AX_RECT: u32 = 3;
const AX_RANGE: u32 = 4;

#[repr(C)] #[derive(Clone, Copy)] struct CGPoint { x: f64, y: f64 }
#[repr(C)] #[derive(Clone, Copy)] struct CGSize { width: f64, height: f64 }
#[repr(C)] #[derive(Clone, Copy)] struct CGRect { origin: CGPoint, size: CGSize }

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXIsProcessTrustedWithOptions(options: CFRef) -> bool;
    fn AXUIElementCopyAttributeValue(el: AXEl, attr: CFRef, value: *mut CFRef) -> i32;
    fn AXUIElementCopyParameterizedAttributeValue(el: AXEl, attr: CFRef, param: CFRef, value: *mut CFRef) -> i32;
    fn AXUIElementSetAttributeValue(el: AXEl, attr: CFRef, value: CFRef) -> i32;
    fn AXValueGetTypeID() -> usize;
    fn AXValueCreate(kind: u32, value_ptr: *const c_void) -> CFRef;
    fn AXValueGetValue(value: CFRef, kind: u32, out: *mut c_void) -> bool;
    static kAXTrustedCheckOptionPrompt: CFRef;
}

/// Opts Electron/VS Code/Slack-style apps into lazy Accessibility trees; true if supported.
pub unsafe fn enable_manual_ax(app: AXEl) -> bool {
    let key = Keys::cached().manual_ax;
    if app.is_null() || key.is_null() {
        return false;
    }
    AXUIElementSetAttributeValue(app, key, kCFBooleanTrue) == 0
}

#[derive(Clone, Copy)]
pub struct Keys {
    pub windows: CFRef,
    pub focused: CFRef,
    pub minimized: CFRef,
    pub children: CFRef,
    pub visible_rows: CFRef,
    pub role: CFRef,
    pub subrole: CFRef,
    pub title: CFRef,
    pub value: CFRef,
    pub desc: CFRef,
    pub placeholder: CFRef,
    pub position: CFRef,
    pub size: CFRef,
    pub manual_ax: CFRef,
    pub visible_char_range: CFRef,
    pub line_for_index: CFRef,
    pub range_for_line: CFRef,
    pub string_for_range: CFRef,
    pub bounds_for_range: CFRef,
}

unsafe impl Send for Keys {}
unsafe impl Sync for Keys {}

unsafe fn make_cf_bytes(s: &[u8]) -> CFRef {
    CFStringCreateWithCString(std::ptr::null(), s.as_ptr() as *const c_char, UTF8)
}

impl Keys {
    /// Process-lifetime cached immutable CFString AX attribute keys (zero per-read alloc/free).
    pub fn cached() -> &'static Self {
        static KEYS: OnceLock<Keys> = OnceLock::new();
        KEYS.get_or_init(|| unsafe {
            Self {
                windows: make_cf_bytes(b"AXWindows\0"),
                focused: make_cf_bytes(b"AXFocusedWindow\0"),
                minimized: make_cf_bytes(b"AXMinimized\0"),
                children: make_cf_bytes(b"AXChildren\0"),
                visible_rows: make_cf_bytes(b"AXVisibleRows\0"),
                role: make_cf_bytes(b"AXRole\0"),
                subrole: make_cf_bytes(b"AXSubrole\0"),
                title: make_cf_bytes(b"AXTitle\0"),
                value: make_cf_bytes(b"AXValue\0"),
                desc: make_cf_bytes(b"AXDescription\0"),
                placeholder: make_cf_bytes(b"AXPlaceholderValue\0"),
                position: make_cf_bytes(b"AXPosition\0"),
                size: make_cf_bytes(b"AXSize\0"),
                manual_ax: make_cf_bytes(b"AXManualAccessibility\0"),
                visible_char_range: make_cf_bytes(b"AXVisibleCharacterRange\0"),
                line_for_index: make_cf_bytes(b"AXLineForIndex\0"),
                range_for_line: make_cf_bytes(b"AXRangeForLine\0"),
                string_for_range: make_cf_bytes(b"AXStringForRange\0"),
                bounds_for_range: make_cf_bytes(b"AXBoundsForRange\0"),
            }
        })
    }
}

pub unsafe fn attr_copy(el: AXEl, key: CFRef) -> Option<CFRef> {
    if el.is_null() || key.is_null() { return None; }
    let mut out: CFRef = std::ptr::null();
    if AXUIElementCopyAttributeValue(el, key, &mut out) == 0 && !out.is_null() {
        Some(out)
    } else {
        if !out.is_null() { CFRelease(out); }
        None
    }
}

unsafe fn param_copy(el: AXEl, key: CFRef, param: CFRef) -> Option<CFRef> {
    if el.is_null() || key.is_null() || param.is_null() { return None; }
    let mut out: CFRef = std::ptr::null();
    if AXUIElementCopyParameterizedAttributeValue(el, key, param, &mut out) == 0 && !out.is_null() {
        Some(out)
    } else {
        if !out.is_null() { CFRelease(out); }
        None
    }
}

pub unsafe fn attr_str(el: AXEl, key: CFRef) -> Option<String> {
    let v = attr_copy(el, key)?;
    let s = cf_string(v);
    CFRelease(v);
    s
}

pub unsafe fn attr_bool(el: AXEl, key: CFRef) -> Option<bool> {
    let v = attr_copy(el, key)?;
    let b = cf_bool(v);
    CFRelease(v);
    b
}

pub unsafe fn attr_text(el: AXEl, key: CFRef) -> Option<String> {
    let v = attr_copy(el, key)?;
    let out = if CFGetTypeID(v) == CFStringGetTypeID() {
        cf_string(v)
    } else if CFGetTypeID(v) == CFNumberGetTypeID() {
        cf_number_f64(v).filter(|n| n.is_finite()).map(|n| {
            if n.fract().abs() < 1e-9 { format!("{n:.0}") } else { format!("{n:.2}") }
        })
    } else {
        None
    };
    CFRelease(v);
    out
}

unsafe fn decode_range(val: CFRef) -> Option<CFRange> {
    if val.is_null() || CFGetTypeID(val) != AXValueGetTypeID() {
        return None;
    }
    let mut r = CFRange { location: 0, length: 0 };
    (AXValueGetValue(val, AX_RANGE, &mut r as *mut CFRange as *mut c_void) && r.location >= 0 && r.length >= 0)
        .then_some(r)
}

pub unsafe fn attr_range(el: AXEl, key: CFRef) -> Option<CFRange> {
    let v = attr_copy(el, key)?;
    let r = decode_range(v);
    CFRelease(v);
    r
}

pub unsafe fn ax_line_for_index(el: AXEl, keys: &Keys, index: isize) -> Option<isize> {
    let idx = index as i64;
    let param = CFNumberCreate(std::ptr::null(), CF_SINT64, &idx as *const i64 as *const c_void);
    if param.is_null() { return None; }
    let v = param_copy(el, keys.line_for_index, param);
    CFRelease(param);
    let v = v?;
    let line = cf_number_i64(v).filter(|n| *n >= 0).map(|n| n as isize);
    CFRelease(v);
    line
}

pub unsafe fn ax_range_for_line(el: AXEl, keys: &Keys, line: isize) -> Option<CFRange> {
    let n = line as i64;
    let param = CFNumberCreate(std::ptr::null(), CF_SINT64, &n as *const i64 as *const c_void);
    if param.is_null() { return None; }
    let v = param_copy(el, keys.range_for_line, param);
    CFRelease(param);
    let v = v?;
    let r = decode_range(v);
    CFRelease(v);
    r
}

pub unsafe fn ax_string_for_range(el: AXEl, keys: &Keys, range: CFRange) -> Option<String> {
    let param = AXValueCreate(AX_RANGE, &range as *const CFRange as *const c_void);
    if param.is_null() { return None; }
    let v = param_copy(el, keys.string_for_range, param);
    CFRelease(param);
    let v = v?;
    let s = cf_string(v);
    CFRelease(v);
    s
}

pub unsafe fn ax_bounds_for_range(el: AXEl, keys: &Keys, range: CFRange) -> Option<(f64, f64, f64, f64)> {
    if range.location < 0 || range.length <= 0 { return None; }
    let param = AXValueCreate(AX_RANGE, &range as *const CFRange as *const c_void);
    if param.is_null() { return None; }
    let v = param_copy(el, keys.bounds_for_range, param);
    CFRelease(param);
    let v = v?;
    let mut rect = CGRect { origin: CGPoint { x: 0.0, y: 0.0 }, size: CGSize { width: 0.0, height: 0.0 } };
    let ok = CFGetTypeID(v) == AXValueGetTypeID()
        && AXValueGetValue(v, AX_RECT, &mut rect as *mut CGRect as *mut c_void);
    CFRelease(v);
    let (x, y, w, h) = (rect.origin.x, rect.origin.y, rect.size.width, rect.size.height);
    (ok && x.is_finite() && y.is_finite() && w.is_finite() && h.is_finite() && w >= 1.0 && h >= 4.0 && h <= 400.0)
        .then_some((x, y, w, h))
}

pub unsafe fn frame_of(el: AXEl, keys: &Keys) -> Option<(f64, f64, f64, f64)> {
    let p = attr_copy(el, keys.position)?;
    let Some(s) = attr_copy(el, keys.size) else { CFRelease(p); return None; };
    let ax_tid = AXValueGetTypeID();
    let (mut pt, mut sz) = (CGPoint { x: 0.0, y: 0.0 }, CGSize { width: 0.0, height: 0.0 });
    let ok_p = CFGetTypeID(p) == ax_tid && AXValueGetValue(p, AX_POINT, &mut pt as *mut CGPoint as *mut c_void);
    let ok_s = CFGetTypeID(s) == ax_tid && AXValueGetValue(s, AX_SIZE, &mut sz as *mut CGSize as *mut c_void);
    CFRelease(p);
    CFRelease(s);
    (ok_p && ok_s && pt.x.is_finite() && pt.y.is_finite() && sz.width.is_finite() && sz.height.is_finite() && sz.width > 0.0 && sz.height > 0.0)
        .then_some((pt.x, pt.y, sz.width, sz.height))
}

pub fn trusted() -> bool {
    unsafe { AXIsProcessTrusted() }
}

/// Prompts macOS's Accessibility System Settings sheet at most once per session.
/// Call ONLY from an explicit user action — never implicitly during `read_window()`.
#[allow(dead_code)]
pub fn prompt_if_untrusted() -> bool {
    static PROMPTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if trusted() {
        return true;
    }
    if PROMPTED.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return false;
    }
    unsafe {
        if kAXTrustedCheckOptionPrompt.is_null() {
            return false;
        }
        let (mut keys, mut vals) = ([kAXTrustedCheckOptionPrompt], [kCFBooleanTrue]);
        let dict = CFDictionaryCreate(
            std::ptr::null(),
            keys.as_mut_ptr(),
            vals.as_mut_ptr(),
            1,
            &kCFTypeDictionaryKeyCallBacks as *const u8 as *const c_void,
            &kCFTypeDictionaryValueCallBacks as *const u8 as *const c_void,
        );
        if dict.is_null() {
            return false;
        }
        let ok = AXIsProcessTrustedWithOptions(dict);
        CFRelease(dict);
        ok
    }
}

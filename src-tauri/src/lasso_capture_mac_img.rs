//! macOS CoreGraphics + ImageIO RAM-only JPEG capture below Forma's overlay (`<= 350 KiB`, zero temp files).
#![cfg(target_os = "macos")]

use std::ffi::{c_char, c_void};
use std::sync::OnceLock;

use crate::lasso::{fit_dimensions, LassoRect, MAX_IMAGE_DIM, MAX_JPEG_BYTES};
use crate::macos_cf::{
    cf_number_f64, cf_number_i64, kCFTypeDictionaryKeyCallBacks, kCFTypeDictionaryValueCallBacks,
    CFArrayGetCount, CFArrayGetTypeID, CFArrayGetValueAtIndex, CFDictionaryCreate,
    CFDictionaryGetTypeID, CFDictionaryGetValue, CFGetTypeID, CFNumberCreate, CFRef, CFRelease,
    CFStringCreateWithCString, UTF8,
};

const CF_DOUBLE: i64 = 13;
const ALPHA_NONE_SKIP_LAST: u32 = 5;
const INTERP_HIGH: i32 = 3;
const LIST_ON_SCREEN: u32 = 1;
const LIST_BELOW_WINDOW: u32 = 4;

#[repr(C)]
#[derive(Clone, Copy)]
struct CGPoint { x: f64, y: f64 }
#[repr(C)]
#[derive(Clone, Copy)]
struct CGSize { width: f64, height: f64 }
#[repr(C)]
#[derive(Clone, Copy)]
struct CGRect { origin: CGPoint, size: CGSize }

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFDataCreateMutable(alloc: CFRef, capacity: isize) -> CFRef;
    fn CFDataGetLength(data: CFRef) -> isize;
    fn CFDataGetBytePtr(data: CFRef) -> *const u8;
}
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> CFRef;
    fn CGWindowListCreateImage(bounds: CGRect, option: u32, window_id: u32, image_option: u32) -> CFRef;
    fn CGImageGetWidth(image: CFRef) -> usize;
    fn CGImageGetHeight(image: CFRef) -> usize;
    fn CGImageRelease(image: CFRef);
    fn CGColorSpaceCreateDeviceRGB() -> CFRef;
    fn CGColorSpaceRelease(space: CFRef);
    fn CGBitmapContextCreate(data: *mut c_void, w: usize, h: usize, bpc: usize, bpr: usize, sp: CFRef, info: u32) -> CFRef;
    fn CGContextSetInterpolationQuality(ctx: CFRef, quality: i32);
    fn CGContextDrawImage(ctx: CFRef, rect: CGRect, image: CFRef);
    fn CGBitmapContextCreateImage(ctx: CFRef) -> CFRef;
    fn CGContextRelease(ctx: CFRef);
    static kCGWindowNumber: CFRef;
    static kCGWindowOwnerPID: CFRef;
    static kCGWindowLayer: CFRef;
    static kCGWindowBounds: CFRef;
}
#[link(name = "ImageIO", kind = "framework")]
extern "C" {
    fn CGImageDestinationCreateWithData(data: CFRef, uti: CFRef, count: usize, options: CFRef) -> CFRef;
    fn CGImageDestinationAddImage(dest: CFRef, image: CFRef, properties: CFRef);
    fn CGImageDestinationFinalize(dest: CFRef) -> bool;
    static kCGImageDestinationLossyCompressionQuality: CFRef;
}

struct BoundsKeys { bx: CFRef, by: CFRef, bw: CFRef, bh: CFRef }
unsafe impl Send for BoundsKeys {}
unsafe impl Sync for BoundsKeys {}

fn bounds_keys() -> &'static BoundsKeys {
    static KEYS: OnceLock<BoundsKeys> = OnceLock::new();
    KEYS.get_or_init(|| unsafe {
        let mk = |s: &[u8]| CFStringCreateWithCString(std::ptr::null(), s.as_ptr() as *const c_char, UTF8);
        BoundsKeys { bx: mk(b"X\0"), by: mk(b"Y\0"), bw: mk(b"Width\0"), bh: mk(b"Height\0") }
    })
}

unsafe fn read_window_bounds(dict: CFRef) -> Option<[f64; 4]> {
    let b = CFDictionaryGetValue(dict, kCGWindowBounds);
    if b.is_null() || CFGetTypeID(b) != CFDictionaryGetTypeID() { return None; }
    let k = bounds_keys();
    let (x, y, w, h) = (
        cf_number_f64(CFDictionaryGetValue(b, k.bx))?, cf_number_f64(CFDictionaryGetValue(b, k.by))?,
        cf_number_f64(CFDictionaryGetValue(b, k.bw))?, cf_number_f64(CFDictionaryGetValue(b, k.bh))?,
    );
    ([x, y, w, h].iter().all(|v| v.is_finite()) && w > 0.0 && h > 0.0).then_some([x, y, w, h])
}

fn rect_iou(a: [f64; 4], b: [f64; 4]) -> f64 {
    let iw = ((a[0] + a[2]).min(b[0] + b[2]) - a[0].max(b[0])).max(0.0);
    let ih = ((a[1] + a[3]).min(b[1] + b[3]) - a[1].max(b[1])).max(0.0);
    let inter = iw * ih;
    if inter <= 0.0 { return 0.0; }
    inter / (a[2] * a[3] + b[2] * b[3] - inter).max(1.0)
}

/// Picks our overlay's CGWindowID by bounds/IoU, rejecting tiny menu-bar tray items (`NSStatusBarWindow`).
fn pick_overlay_wid_candidate(candidates: &[(u32, i64, [f64; 4])], overlay_bounds: [f64; 4]) -> Option<u32> {
    let pick_for = |want_status_layer: bool| -> Option<u32> {
        candidates
            .iter()
            .filter(|(_, layer, b)| {
                let layer_ok = if want_status_layer { *layer == 25 } else { *layer > 0 };
                layer_ok && b[2] >= 200.0 && b[3] >= 200.0
            })
            .max_by(|(_, _, a), (_, _, b)| {
                rect_iou(*a, overlay_bounds)
                    .total_cmp(&rect_iou(*b, overlay_bounds))
                    .then_with(|| (a[2] * a[3]).total_cmp(&(b[2] * b[3])))
            })
            .map(|(wid, _, _)| *wid)
    };
    pick_for(true).or_else(|| pick_for(false))
}

unsafe fn find_overlay_cg_window_id(overlay_bounds: [f64; 4]) -> Option<u32> {
    let own_pid = std::process::id() as i64;
    let arr = CGWindowListCopyWindowInfo(LIST_ON_SCREEN, 0);
    if arr.is_null() { return None; }
    let mut candidates = Vec::new();
    if CFGetTypeID(arr) == CFArrayGetTypeID() {
        for i in 0..CFArrayGetCount(arr) {
            let d = CFArrayGetValueAtIndex(arr, i);
            if d.is_null() || CFGetTypeID(d) != CFDictionaryGetTypeID() { continue; }
            if cf_number_i64(CFDictionaryGetValue(d, kCGWindowOwnerPID)).unwrap_or(0) != own_pid { continue; }
            let layer = cf_number_i64(CFDictionaryGetValue(d, kCGWindowLayer)).unwrap_or(-1);
            let num = cf_number_i64(CFDictionaryGetValue(d, kCGWindowNumber)).unwrap_or(0);
            if num <= 0 || num > u32::MAX as i64 { continue; }
            if let Some(bounds) = read_window_bounds(d) {
                candidates.push((num as u32, layer, bounds));
            }
        }
    }
    CFRelease(arr);
    pick_overlay_wid_candidate(&candidates, overlay_bounds)
}

unsafe fn resize_cg_image(img: CFRef, tw: usize, th: usize) -> Option<CFRef> {
    let space = CGColorSpaceCreateDeviceRGB();
    if space.is_null() { return None; }
    let ctx = CGBitmapContextCreate(std::ptr::null_mut(), tw, th, 8, tw * 4, space, ALPHA_NONE_SKIP_LAST);
    CGColorSpaceRelease(space);
    if ctx.is_null() { return None; }
    CGContextSetInterpolationQuality(ctx, INTERP_HIGH);
    let dst = CGRect { origin: CGPoint { x: 0.0, y: 0.0 }, size: CGSize { width: tw as f64, height: th as f64 } };
    CGContextDrawImage(ctx, dst, img);
    let out = CGBitmapContextCreateImage(ctx);
    CGContextRelease(ctx);
    (!out.is_null()).then_some(out)
}

unsafe fn encode_jpeg_ram(img: CFRef, quality: f64) -> Option<Vec<u8>> {
    let data = CFDataCreateMutable(std::ptr::null(), 0);
    if data.is_null() { return None; }
    let uti = CFStringCreateWithCString(std::ptr::null(), c"public.jpeg".as_ptr(), UTF8);
    if uti.is_null() { CFRelease(data); return None; }
    let dest = CGImageDestinationCreateWithData(data, uti, 1, std::ptr::null());
    CFRelease(uti);
    if dest.is_null() { CFRelease(data); return None; }
    let q_num = CFNumberCreate(std::ptr::null(), CF_DOUBLE, &quality as *const f64 as *const c_void);
    let props = if !q_num.is_null() && !kCGImageDestinationLossyCompressionQuality.is_null() {
        let (mut keys, mut vals) = ([kCGImageDestinationLossyCompressionQuality], [q_num]);
        CFDictionaryCreate(
            std::ptr::null(), keys.as_mut_ptr(), vals.as_mut_ptr(), 1,
            &kCFTypeDictionaryKeyCallBacks as *const u8 as *const c_void,
            &kCFTypeDictionaryValueCallBacks as *const u8 as *const c_void,
        )
    } else { std::ptr::null() };
    CGImageDestinationAddImage(dest, img, props);
    let ok = CGImageDestinationFinalize(dest);
    if !props.is_null() { CFRelease(props); }
    if !q_num.is_null() { CFRelease(q_num); }
    CFRelease(dest);
    let out = if ok {
        let (len, ptr) = (CFDataGetLength(data), CFDataGetBytePtr(data));
        (len > 0 && !ptr.is_null()).then(|| std::slice::from_raw_parts(ptr, len as usize).to_vec())
    } else { None };
    CFRelease(data);
    out
}

unsafe fn try_qualities(img: CFRef, qualities: &[f64]) -> Option<Vec<u8>> {
    qualities.iter().find_map(|&q| encode_jpeg_ram(img, q).filter(|b| b.len() <= MAX_JPEG_BYTES))
}

/// Captures `screen_rect` below Forma's overlay window into a RAM-only JPEG (`<= 350 KiB`).
/// Prefers the exact `NSWindow.windowNumber` so `NSStatusBarWindow` (tray icon at layer 25) is never selected.
pub(super) fn capture_jpeg_below_overlay(
    screen_rect: LassoRect, exact_wid: Option<u32>, overlay_bounds: [f64; 4],
) -> Result<(Vec<u8>, u32, u32), bool> {
    unsafe {
        if !CGPreflightScreenCaptureAccess() { return Err(true); }
        let Some(overlay_wid) = exact_wid.filter(|&w| w > 0).or_else(|| find_overlay_cg_window_id(overlay_bounds)) else { return Err(false); };
        let bounds = CGRect { origin: CGPoint { x: screen_rect.x, y: screen_rect.y }, size: CGSize { width: screen_rect.w, height: screen_rect.h } };
        let raw = CGWindowListCreateImage(bounds, LIST_BELOW_WINDOW, overlay_wid, 0);
        if raw.is_null() { return Err(false); }
        let (src_w, src_h) = (CGImageGetWidth(raw), CGImageGetHeight(raw));
        if src_w == 0 || src_h == 0 { CGImageRelease(raw); return Err(false); }
        let (mut tw, mut th) = fit_dimensions(src_w, src_h, MAX_IMAGE_DIM);
        let mut img = if tw != src_w || th != src_h {
            let resized = resize_cg_image(raw, tw, th);
            CGImageRelease(raw);
            match resized { Some(r) => r, None => return Err(false) }
        } else { raw };
        if let Some(bytes) = try_qualities(img, &[0.82, 0.70, 0.58, 0.46, 0.36]) {
            CGImageRelease(img);
            return Ok((bytes, tw as u32, th as u32));
        }
        let (sw, sh) = fit_dimensions(tw, th, 800);
        if sw > 0 && sh > 0 && (sw != tw || sh != th) {
            if let Some(smaller) = resize_cg_image(img, sw, sh) { CGImageRelease(img); img = smaller; tw = sw; th = sh; }
        }
        let out = try_qualities(img, &[0.65, 0.45, 0.32]).map(|b| (b, tw as u32, th as u32));
        CGImageRelease(img);
        out.ok_or(false)
    }
}

#[cfg(test)]
mod tests {
    use super::pick_overlay_wid_candidate;

    #[test]
    fn rejects_tray_status_bar_icon_and_picks_real_overlay_by_bounds() {
        let overlay_bounds = [0.0, 38.0, 1512.0, 944.0];
        let candidates = [
            (101, 25, [1280.0, 0.0, 28.0, 24.0]),        // NSStatusBarWindow tray icon listed first!
            (202, 0, [100.0, 80.0, 1200.0, 760.0]),      // main window (layer 0)
            (303, 25, [0.0, 38.0, 1512.0, 944.0]),       // real transparent overlay
        ];
        assert_eq!(pick_overlay_wid_candidate(&candidates, overlay_bounds), Some(303));
        assert_eq!(pick_overlay_wid_candidate(&[(101, 25, [1280.0, 0.0, 28.0, 24.0])], overlay_bounds), None);
    }
}

//! macOS RAM-only Lasso screen capture (`CGWindowListCreateImage` below Forma's overlay +
//! ImageIO `CFMutableData` JPEG `<= 350 KiB`, zero temp files) and Accessibility (`AX`)
//! region text reading (`>= 20%` overlap, strict `AXSecureTextField` privacy detection).
#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn capture_region(_r: crate::lasso::LassoRect, _v: crate::input::Viewport, _d: std::time::Instant) -> crate::lasso::RawCapture {
    crate::lasso::RawCapture { jpeg_bytes: None, width: 0, height: 0, blocks: Vec::new(), window: None, private_hit: false, screen_permission_denied: false, reason: Some("unsupported".into()) }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::c_void;
    use std::time::{Duration, Instant};

    use crate::ax_ffi::{attr_bool, attr_copy, attr_str, frame_of, AXEl, Keys};
    use crate::ax_read;
    use crate::input::Viewport;
    use crate::lasso::{
        fit_dimensions, has_any_overlap, intersects_region, is_sensitive_window, round1,
        LassoBlock, LassoRect, LassoWindowMeta, RawCapture, MAX_IMAGE_DIM, MAX_JPEG_BYTES,
    };
    use crate::macos_cf::{
        cf_number_i64, kCFTypeDictionaryKeyCallBacks, kCFTypeDictionaryValueCallBacks,
        list_app_windows, CFArrayGetCount, CFArrayGetTypeID, CFArrayGetValueAtIndex,
        CFDictionaryCreate, CFDictionaryGetTypeID, CFDictionaryGetValue, CFGetTypeID,
        CFNumberCreate, CFRef, CFRelease, CFRetain, CFStringCreateWithCString, CgWindow, UTF8,
    };

    const CF_DOUBLE: i64 = 13; const ALPHA_NONE_SKIP_LAST: u32 = 5; const INTERP_HIGH: i32 = 3;
    const LIST_ON_SCREEN: u32 = 1; const LIST_BELOW_WINDOW: u32 = 4;
    const BLOCKLIST: &[&str] = &[
        "WindowManager", "Dock", "Control Center", "Spotlight", "Notification Center", "SystemUIServer",
        "Window Server", "Wallpaper", "TextInputMenuAgent", "loginwindow", "CoreServicesUIAgent",
        "UniversalControl", "TextInputSwitcher", "AutoFill", "OSDUIHelper", "PAH_Extension", "screencaptureui",
    ];
    const SKIP_SUBTREE: &[&str] = &["AXMenuBar", "AXMenu", "AXMenuBarItem", "AXScrollBar", "AXSplitter", "AXGrowArea"];

    #[repr(C)] #[derive(Clone, Copy)] struct CGPoint { x: f64, y: f64 }
    #[repr(C)] #[derive(Clone, Copy)] struct CGSize { width: f64, height: f64 }
    #[repr(C)] #[derive(Clone, Copy)] struct CGRect { origin: CGPoint, size: CGSize }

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
    }
    #[link(name = "ImageIO", kind = "framework")]
    extern "C" {
        fn CGImageDestinationCreateWithData(data: CFRef, uti: CFRef, count: usize, options: CFRef) -> CFRef;
        fn CGImageDestinationAddImage(dest: CFRef, image: CFRef, properties: CFRef);
        fn CGImageDestinationFinalize(dest: CFRef) -> bool;
        static kCGImageDestinationLossyCompressionQuality: CFRef;
    }
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXUIElementCreateApplication(pid: i32) -> CFRef;
        fn AXUIElementSetMessagingTimeout(el: CFRef, timeout: f32) -> i32;
    }

    unsafe fn find_overlay_cg_window_id() -> Option<u32> {
        let own_pid = std::process::id() as i64;
        let arr = CGWindowListCopyWindowInfo(LIST_ON_SCREEN, 0);
        if arr.is_null() { return None; }
        let (mut exact, mut fallback) = (None, None);
        if CFGetTypeID(arr) == CFArrayGetTypeID() {
            for i in 0..CFArrayGetCount(arr) {
                let d = CFArrayGetValueAtIndex(arr, i);
                if d.is_null() || CFGetTypeID(d) != CFDictionaryGetTypeID() { continue; }
                if cf_number_i64(CFDictionaryGetValue(d, kCGWindowOwnerPID)).unwrap_or(0) != own_pid { continue; }
                let layer = cf_number_i64(CFDictionaryGetValue(d, kCGWindowLayer)).unwrap_or(-1);
                let num = cf_number_i64(CFDictionaryGetValue(d, kCGWindowNumber)).unwrap_or(0);
                if num <= 0 || num > u32::MAX as i64 { continue; }
                if layer == 25 { exact = Some(num as u32); break; }
                if layer > 0 && fallback.is_none() { fallback = Some(num as u32); }
            }
        }
        CFRelease(arr);
        exact.or(fallback)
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
            CFDictionaryCreate(std::ptr::null(), keys.as_mut_ptr(), vals.as_mut_ptr(), 1,
                &kCFTypeDictionaryKeyCallBacks as *const u8 as *const c_void,
                &kCFTypeDictionaryValueCallBacks as *const u8 as *const c_void)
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

    fn capture_jpeg_below_overlay(screen_rect: LassoRect) -> Result<(Vec<u8>, u32, u32), bool> {
        unsafe {
            if !CGPreflightScreenCaptureAccess() { return Err(true); }
            let Some(overlay_wid) = find_overlay_cg_window_id() else { return Err(false); };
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
            if let Some(bytes) = try_qualities(img, &[0.82, 0.70, 0.58, 0.46, 0.36]) { CGImageRelease(img); return Ok((bytes, tw as u32, th as u32)); }
            let (sw, sh) = fit_dimensions(tw, th, 800);
            if sw > 0 && sh > 0 && (sw != tw || sh != th) {
                if let Some(smaller) = resize_cg_image(img, sw, sh) { CGImageRelease(img); img = smaller; tw = sw; th = sh; }
            }
            let out = try_qualities(img, &[0.65, 0.45, 0.32]).map(|b| (b, tw as u32, th as u32));
            CGImageRelease(img);
            out.ok_or(false)
        }
    }

    fn is_secure_role(role: &str, subrole: &str) -> bool {
        let (r, s) = (role.to_ascii_lowercase(), subrole.to_ascii_lowercase());
        r.contains("secure") || r.contains("password") || s.contains("secure") || s.contains("password")
    }

    unsafe fn walk_secure(el: AXEl, keys: &Keys, rect: LassoRect, depth: usize, nodes: &mut usize, deadline: Instant) -> bool {
        if depth >= 18 || *nodes >= 350 || Instant::now() >= deadline { return false; }
        *nodes += 1;
        let role = attr_str(el, keys.role).unwrap_or_default();
        if SKIP_SUBTREE.iter().any(|r| role == *r) { return false; }
        if let Some((fx, fy, fw, fh)) = frame_of(el, keys) {
            if !has_any_overlap([fx, fy, fw, fh], rect) { return false; }
        }
        if is_secure_role(&role, &attr_str(el, keys.subrole).unwrap_or_default()) { return true; }
        let Some(arr) = attr_copy(el, keys.children) else { return false; };
        let mut hit = false;
        if CFGetTypeID(arr) == CFArrayGetTypeID() {
            for i in 0..CFArrayGetCount(arr).clamp(0, 120) {
                let child = CFArrayGetValueAtIndex(arr, i);
                if !child.is_null() && walk_secure(child, keys, rect, depth + 1, nodes, deadline) { hit = true; break; }
            }
        }
        CFRelease(arr);
        hit
    }

    fn probe_ax_secure_and_title(win: &CgWindow, screen_rect: LassoRect, deadline: Instant) -> (bool, String) {
        if !ax_read::trusted() || Instant::now() >= deadline { return (false, String::new()); }
        unsafe {
            let app = AXUIElementCreateApplication(win.pid as i32);
            if app.is_null() { return (false, String::new()); }
            let _ = AXUIElementSetMessagingTimeout(app, 0.30);
            let keys = Keys::cached();
            let score = |el: AXEl| -> Option<f64> {
                if attr_bool(el, keys.minimized) == Some(true) { return None; }
                let (x, y, w, h) = frame_of(el, keys)?;
                let inter = ((x + w).min(win.x + win.w) - x.max(win.x)).max(0.0) * ((y + h).min(win.y + win.h) - y.max(win.y)).max(0.0);
                let iou = inter / (w * h + win.w * win.h - inter).max(1.0);
                (iou >= 0.45).then_some(iou)
            };
            let mut best: Option<(AXEl, f64)> = None;
            if let Some(arr) = attr_copy(app, keys.windows) {
                if CFGetTypeID(arr) == CFArrayGetTypeID() {
                    for i in 0..CFArrayGetCount(arr).clamp(0, 32) {
                        let c = CFArrayGetValueAtIndex(arr, i);
                        if let Some(s) = (!c.is_null()).then(|| score(c)).flatten() {
                            if match best { None => true, Some((_, bs)) => s > bs } {
                                if let Some((old, _)) = best { CFRelease(old); }
                                best = Some((CFRetain(c), s));
                            }
                        }
                    }
                }
                CFRelease(arr);
            }
            let target = best.map(|(w, _)| w).or_else(|| attr_copy(app, keys.focused).and_then(|w| if score(w).is_some() { Some(w) } else { CFRelease(w); None }));
            let Some(ax_win) = target else { CFRelease(app); return (false, String::new()); };
            let title = attr_str(ax_win, keys.title).unwrap_or_default();
            let mut nodes = 0usize;
            let secure = walk_secure(ax_win, keys, screen_rect, 0, &mut nodes, deadline);
            CFRelease(ax_win);
            CFRelease(app);
            (secure, title)
        }
    }

    pub fn capture_region(region: LassoRect, viewport: Viewport, deadline: Instant) -> RawCapture {
        let (ox, oy) = (viewport.x / viewport.scale, viewport.y / viewport.scale);
        let screen_rect = LassoRect { x: ox + region.x, y: oy + region.y, w: region.w, h: region.h };
        let own_pid = std::process::id() as i64;
        let (mut overlapping, mut private_hit) = (Vec::<CgWindow>::new(), false);
        for w in list_app_windows() {
            if w.pid == own_pid || !w.on_screen || BLOCKLIST.contains(&w.owner.as_str()) || !has_any_overlap([w.x, w.y, w.w, w.h], screen_rect) { continue; }
            if is_sensitive_window(&w.owner, &w.name) { private_hit = true; }
            overlapping.push(w);
        }
        let mut title = overlapping.first().map(|w| w.name.clone()).unwrap_or_default();
        if !private_hit {
            let probe_end = deadline.min(Instant::now() + Duration::from_millis(520));
            for (idx, win) in overlapping.iter().enumerate() {
                if Instant::now() >= probe_end { break; }
                let (sec, ax_title) = probe_ax_secure_and_title(win, screen_rect, probe_end.min(Instant::now() + Duration::from_millis(260)));
                if idx == 0 && title.trim().is_empty() && !ax_title.trim().is_empty() { title = ax_title.clone(); }
                if sec || is_sensitive_window(&win.owner, &ax_title) { private_hit = true; break; }
            }
        }
        let primary = overlapping.into_iter().next();
        let (mut jpeg_bytes, mut img_w, mut img_h, mut perm_denied) = (None, 0u32, 0u32, false);
        if !private_hit && Instant::now() < deadline {
            match capture_jpeg_below_overlay(screen_rect) {
                Ok((b, w, h)) => { jpeg_bytes = Some(b); img_w = w; img_h = h; }
                Err(true) => perm_denied = true,
                Err(false) => {}
            }
        }
        let mut blocks = Vec::new();
        if let Some(ref win) = primary {
            let rem = deadline.saturating_duration_since(Instant::now()).min(Duration::from_millis(750));
            if ax_read::trusted() && rem >= Duration::from_millis(40) {
                let (pid, bounds, t_arg) = (win.pid as i32, (win.x, win.y, win.w, win.h), title.clone());
                let (tx, rx) = std::sync::mpsc::sync_channel(1);
                std::thread::spawn(move || { let _ = tx.send(ax_read::read_window_titled(pid, bounds, &t_arg)); });
                if let Ok(ax) = rx.recv_timeout(rem) {
                    if title.trim().is_empty() && !ax.title.trim().is_empty() { title = ax.title; }
                    if is_sensitive_window(&win.owner, &title) { private_hit = true; jpeg_bytes = None; }
                    for b in ax.blocks {
                        let box_css = [win.x + b.x - ox, win.y + b.y - oy, b.w, b.h];
                        if intersects_region(box_css, region) {
                            blocks.push(LassoBlock { id: String::new(), text: b.text, role: b.role, rect: LassoRect { x: round1(box_css[0]), y: round1(box_css[1]), w: round1(box_css[2]), h: round1(box_css[3]) } });
                        }
                    }
                }
            }
        }
        let window = primary.map(|w| LassoWindowMeta { app: w.owner, title, pid: w.pid, window_id: w.number });
        RawCapture { jpeg_bytes, width: img_w, height: img_h, blocks, window, private_hit, screen_permission_denied: perm_denied, reason: None }
    }
}

#[cfg(target_os = "macos")]
pub use mac::capture_region;

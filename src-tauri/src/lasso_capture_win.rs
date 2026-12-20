//! Windows RAM-only Lasso screen capture (DWM affinity exclusion + GDI BitBlt/StretchBlt +
//! GDI+ `IStream` JPEG `<= 350 KiB`, zero temp files, zero external crates) and Win32 child
//! control text reading (`>= 20%` overlap, strict `ES_PASSWORD` privacy detection).
#[cfg(not(target_os = "windows"))]
#[allow(dead_code)]
pub fn capture_region(_a: &tauri::AppHandle, _r: crate::lasso::LassoRect, _v: crate::input::Viewport, _d: std::time::Instant) -> crate::lasso::RawCapture {
    crate::lasso::RawCapture { jpeg_bytes: None, width: 0, height: 0, blocks: Vec::new(), window: None, private_hit: false, screen_permission_denied: false, reason: Some("unsupported".into()) }
}

#[cfg(target_os = "windows")]
mod win {
    use std::ffi::c_void;
    use std::time::{Duration, Instant};

    use tauri::AppHandle;

    use crate::input::Viewport;
    use crate::lasso::{
        fit_dimensions, has_any_overlap, intersects_lasso_block, is_sensitive_window, round1,
        LassoBlock, LassoRect, LassoWindowMeta, RawCapture, MAX_BLOCKS, MAX_CHARS, MAX_IMAGE_DIM, MAX_JPEG_BYTES,
    };
    use crate::windows_win32_math::{is_password_control, process_stem, should_skip_top_window, viewport_valid};

    type HWND = *mut c_void; type HDC = *mut c_void; type HBITMAP = *mut c_void; type HGDIOBJ = *mut c_void;
    type HANDLE = *mut c_void; type BOOL = i32; type LPARAM = isize;
    type WNDENUMPROC = unsafe extern "system" fn(HWND, LPARAM) -> BOOL;

    const GWL_STYLE: i32 = -16; const GWL_EXSTYLE: i32 = -20; const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const DWMWA_CLOAKED: u32 = 14; const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const WM_GETTEXT: u32 = 0x000D; const SMTO_ABORTIFHUNG: u32 = 0x0002; const SRCCOPY: u32 = 0x00CC_0020;
    const HALFTONE: i32 = 4; const WDA_NONE: u32 = 0; const WDA_EXCLUDEFROMCAPTURE: u32 = 0x11;
    const STREAM_SEEK_END: u32 = 2; const ENCODER_PARAM_LONG: u32 = 4; const MAX_CHILDREN: usize = 256;

    #[repr(C)] #[derive(Clone, Copy, Default)] struct RECT { left: i32, top: i32, right: i32, bottom: i32 }
    #[repr(C)] #[derive(Clone, Copy)] struct Guid { d1: u32, d2: u16, d3: u16, d4: [u8; 8] }
    #[repr(C)] struct GdiplusStartupInput { version: u32, debug_cb: *const c_void, suppress_bg: i32, suppress_codecs: i32 }
    #[repr(C)] struct EncoderParameter { guid: Guid, count: u32, kind: u32, value: *const c_void }
    #[repr(C)] struct EncoderParameters { count: u32, parameter: [EncoderParameter; 1] }

    const CLSID_JPEG: Guid = Guid { d1: 0x557C_F401, d2: 0x1A04, d3: 0x11D3, d4: [0x9A, 0x73, 0x00, 0x00, 0xF8, 0x1E, 0xF3, 0x2E] };
    const ENCODER_QUALITY: Guid = Guid { d1: 0x1D5B_E4B5, d2: 0xFA4A, d3: 0x452D, d4: [0x9C, 0xDD, 0x5D, 0xB3, 0x51, 0x05, 0xE7, 0xEB] };

    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(cb: WNDENUMPROC, lparam: LPARAM) -> BOOL;
        fn EnumChildWindows(parent: HWND, cb: WNDENUMPROC, lparam: LPARAM) -> BOOL;
        fn IsWindowVisible(hwnd: HWND) -> BOOL;
        fn IsIconic(hwnd: HWND) -> BOOL;
        fn GetWindowRect(hwnd: HWND, rect: *mut RECT) -> BOOL;
        fn GetWindowTextW(hwnd: HWND, buf: *mut u16, max_count: i32) -> i32;
        fn GetClassNameW(hwnd: HWND, buf: *mut u16, max_count: i32) -> i32;
        fn GetWindowLongW(hwnd: HWND, index: i32) -> i32;
        fn GetWindowThreadProcessId(hwnd: HWND, pid: *mut u32) -> u32;
        fn SendMessageTimeoutW(hwnd: HWND, msg: u32, wp: usize, lp: isize, flags: u32, ms: u32, res: *mut usize) -> isize;
        fn GetDC(hwnd: HWND) -> HDC;
        fn ReleaseDC(hwnd: HWND, hdc: HDC) -> i32;
        fn SetWindowDisplayAffinity(hwnd: HWND, affinity: u32) -> BOOL;
    }
    #[link(name = "gdi32")]
    extern "system" {
        fn CreateCompatibleDC(hdc: HDC) -> HDC;
        fn CreateCompatibleBitmap(hdc: HDC, w: i32, h: i32) -> HBITMAP;
        fn SelectObject(hdc: HDC, obj: HGDIOBJ) -> HGDIOBJ;
        fn BitBlt(dst: HDC, x: i32, y: i32, w: i32, h: i32, src: HDC, sx: i32, sy: i32, rop: u32) -> BOOL;
        fn StretchBlt(dst: HDC, dx: i32, dy: i32, dw: i32, dh: i32, src: HDC, sx: i32, sy: i32, sw: i32, sh: i32, rop: u32) -> BOOL;
        fn SetStretchBltMode(hdc: HDC, mode: i32) -> i32;
        fn SetBrushOrgEx(hdc: HDC, x: i32, y: i32, prev: *mut c_void) -> BOOL;
        fn DeleteObject(obj: HGDIOBJ) -> BOOL;
        fn DeleteDC(hdc: HDC) -> BOOL;
    }
    #[link(name = "dwmapi")]
    extern "system" { fn DwmGetWindowAttribute(hwnd: HWND, attr: u32, out: *mut c_void, size: u32) -> i32; }
    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: BOOL, pid: u32) -> HANDLE;
        fn QueryFullProcessImageNameW(proc: HANDLE, flags: u32, buf: *mut u16, size: *mut u32) -> BOOL;
        fn CloseHandle(handle: HANDLE) -> BOOL;
        fn GlobalLock(hmem: *mut c_void) -> *const u8;
        fn GlobalUnlock(hmem: *mut c_void) -> BOOL;
        fn GlobalSize(hmem: *mut c_void) -> usize;
    }
    #[link(name = "ole32")]
    extern "system" {
        fn CreateStreamOnHGlobal(hglobal: *mut c_void, delete_on_release: BOOL, ppstm: *mut *mut c_void) -> i32;
        fn GetHGlobalFromStream(pstm: *mut c_void, phglobal: *mut *mut c_void) -> i32;
    }
    #[link(name = "gdiplus")]
    extern "system" {
        fn GdiplusStartup(token: *mut usize, input: *const GdiplusStartupInput, output: *mut c_void) -> i32;
        fn GdiplusShutdown(token: usize);
        fn GdipCreateBitmapFromHBITMAP(hbm: HBITMAP, hpal: *mut c_void, bitmap: *mut *mut c_void) -> i32;
        fn GdipDisposeImage(image: *mut c_void) -> i32;
        fn GdipSaveImageToStream(image: *mut c_void, stream: *mut c_void, clsid: *const Guid, params: *const EncoderParameters) -> i32;
    }

    fn utf16(buf: &[u16], len: usize) -> String {
        let clamped = len.min(buf.len());
        let end = buf[..clamped].iter().position(|&c| c == 0).unwrap_or(clamped);
        String::from_utf16_lossy(&buf[..end])
    }
    unsafe fn win_text(hwnd: HWND) -> String {
        let mut buf = [0u16; 512];
        let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if n <= 0 { String::new() } else { utf16(&buf, n as usize) }
    }
    unsafe fn child_text(hwnd: HWND) -> String {
        let mut buf = vec![0u16; 1024];
        let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if n > 0 { return utf16(&buf, n as usize); }
        let mut copied: usize = 0;
        let ok = SendMessageTimeoutW(hwnd, WM_GETTEXT, buf.len(), buf.as_mut_ptr() as isize, SMTO_ABORTIFHUNG, 60, &mut copied);
        if ok == 0 || copied == 0 { String::new() } else { utf16(&buf, copied) }
    }
    unsafe fn class_name(hwnd: HWND) -> String {
        let mut buf = [0u16; 128];
        let n = GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if n <= 0 { String::new() } else { utf16(&buf, n as usize) }
    }
    unsafe fn process_name(pid: u32) -> String {
        if pid == 0 { return String::new(); }
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() { return String::new(); }
        let (mut buf, mut len) = ([0u16; 512], 512u32);
        let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(h);
        if ok == 0 || len == 0 { String::new() } else { process_stem(&utf16(&buf, len as usize)) }
    }
    unsafe fn window_rect_phys(hwnd: HWND) -> Option<[i32; 4]> {
        let mut r = RECT::default();
        if DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut RECT as *mut c_void, std::mem::size_of::<RECT>() as u32) == 0 && r.right > r.left && r.bottom > r.top {
            return Some([r.left, r.top, r.right, r.bottom]);
        }
        (GetWindowRect(hwnd, &mut r) != 0 && r.right > r.left && r.bottom > r.top).then_some([r.left, r.top, r.right, r.bottom])
    }

    unsafe fn encode_gdiplus_jpeg(gdip_bmp: *mut c_void, quality: u32) -> Option<Vec<u8>> {
        let mut stream: *mut c_void = std::ptr::null_mut();
        if CreateStreamOnHGlobal(std::ptr::null_mut(), 1, &mut stream) != 0 || stream.is_null() { return None; }
        let q: u32 = quality;
        let params = EncoderParameters { count: 1, parameter: [EncoderParameter { guid: ENCODER_QUALITY, count: 1, kind: ENCODER_PARAM_LONG, value: &q as *const u32 as *const c_void }] };
        let mut out = None;
        if GdipSaveImageToStream(gdip_bmp, stream, &CLSID_JPEG, &params) == 0 {
            let mut hmem: *mut c_void = std::ptr::null_mut();
            if GetHGlobalFromStream(stream, &mut hmem) == 0 && !hmem.is_null() {
                let vtbl = *(stream as *const *const *const c_void);
                let seek: unsafe extern "system" fn(*mut c_void, i64, u32, *mut u64) -> i32 = std::mem::transmute(*vtbl.add(5));
                let mut pos: u64 = 0;
                let gsize = GlobalSize(hmem);
                let len = if seek(stream, 0, STREAM_SEEK_END, &mut pos) == 0 { (pos as usize).min(gsize) } else { gsize };
                let ptr = GlobalLock(hmem);
                if !ptr.is_null() && len > 0 { out = Some(std::slice::from_raw_parts(ptr, len).to_vec()); }
                GlobalUnlock(hmem);
            }
        }
        let vtbl = *(stream as *const *const *const c_void);
        let rel: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*vtbl.add(2));
        rel(stream);
        out
    }

    fn set_overlay_affinity(app: &AppHandle, hwnd: HWND, affinity: u32) {
        if hwnd.is_null() { return; }
        let addr = hwnd as usize;
        let (tx, rx) = std::sync::mpsc::sync_channel::<bool>(1);
        if app.run_on_main_thread(move || { let _ = tx.send(unsafe { SetWindowDisplayAffinity(addr as HWND, affinity) != 0 }); }).is_err() { return; }
        let _ = rx.recv_timeout(Duration::from_millis(120));
    }

    fn capture_jpeg_win32(app: &AppHandle, overlay_hwnd: HWND, phys: [i32; 4]) -> Option<(Vec<u8>, u32, u32)> {
        let (src_w, src_h) = (phys[2].max(1) as usize, phys[3].max(1) as usize);
        let (tw, th) = fit_dimensions(src_w, src_h, MAX_IMAGE_DIM);
        if tw == 0 || th == 0 { return None; }
        set_overlay_affinity(app, overlay_hwnd, WDA_EXCLUDEFROMCAPTURE);
        let hbmp = unsafe {
            let screen_dc = GetDC(std::ptr::null_mut());
            if screen_dc.is_null() {
                std::ptr::null_mut()
            } else {
                let mem_dc = CreateCompatibleDC(screen_dc);
                let bmp = if !mem_dc.is_null() { CreateCompatibleBitmap(screen_dc, tw as i32, th as i32) } else { std::ptr::null_mut() };
                let mut copied = false;
                if !mem_dc.is_null() && !bmp.is_null() {
                    let old = SelectObject(mem_dc, bmp);
                    copied = if tw == src_w && th == src_h {
                        BitBlt(mem_dc, 0, 0, tw as i32, th as i32, screen_dc, phys[0], phys[1], SRCCOPY) != 0
                    } else {
                        SetStretchBltMode(mem_dc, HALFTONE);
                        SetBrushOrgEx(mem_dc, 0, 0, std::ptr::null_mut());
                        StretchBlt(mem_dc, 0, 0, tw as i32, th as i32, screen_dc, phys[0], phys[1], src_w as i32, src_h as i32, SRCCOPY) != 0
                    };
                    SelectObject(mem_dc, old);
                }
                if !mem_dc.is_null() { DeleteDC(mem_dc); }
                ReleaseDC(std::ptr::null_mut(), screen_dc);
                if !copied { if !bmp.is_null() { DeleteObject(bmp); } std::ptr::null_mut() } else { bmp }
            }
        };
        set_overlay_affinity(app, overlay_hwnd, WDA_NONE);
        if hbmp.is_null() { return None; }
        unsafe {
            let (mut token, mut out) = (0usize, None);
            let input = GdiplusStartupInput { version: 1, debug_cb: std::ptr::null(), suppress_bg: 0, suppress_codecs: 0 };
            if GdiplusStartup(&mut token, &input, std::ptr::null_mut()) == 0 {
                let mut gdip_bmp: *mut c_void = std::ptr::null_mut();
                if GdipCreateBitmapFromHBITMAP(hbmp, std::ptr::null_mut(), &mut gdip_bmp) == 0 && !gdip_bmp.is_null() {
                    out = [82u32, 70, 58, 46, 36].iter().find_map(|&q| encode_gdiplus_jpeg(gdip_bmp, q).filter(|b| b.len() <= MAX_JPEG_BYTES).map(|b| (b, tw as u32, th as u32)));
                    GdipDisposeImage(gdip_bmp);
                }
                GdiplusShutdown(token);
            }
            DeleteObject(hbmp);
            out
        }
    }

    struct TopCtx { own_pid: u32, v: Viewport, region: LassoRect, overlay: HWND, primary: Option<LassoWindowMeta>, overlapping: Vec<HWND>, private_hit: bool }
    unsafe extern "system" fn top_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if lparam == 0 { return 0; }
        let ctx = &mut *(lparam as *mut TopCtx);
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == ctx.own_pid {
            if ctx.overlay.is_null() && matches!(win_text(hwnd).as_str(), "TRAIT Desktop" | "Forma Desktop") { ctx.overlay = hwnd; }
            return 1;
        }
        let mut cloaked: u32 = 0;
        let _ = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut c_void, 4);
        let (vis, iconic, ex, title, cls) = (IsWindowVisible(hwnd) != 0, IsIconic(hwnd) != 0, GetWindowLongW(hwnd, GWL_EXSTYLE) as u32, win_text(hwnd), class_name(hwnd));
        if should_skip_top_window(pid, ctx.own_pid, vis, iconic, cloaked, ex, &title, &cls, false) { return 1; }
        let Some(r) = window_rect_phys(hwnd) else { return 1; };
        let wbox = [(r[0] as f64 - ctx.v.x) / ctx.v.scale, (r[1] as f64 - ctx.v.y) / ctx.v.scale, (r[2] - r[0]) as f64 / ctx.v.scale, (r[3] - r[1]) as f64 / ctx.v.scale];
        if !has_any_overlap(wbox, ctx.region) { return 1; }
        let proc_n = process_name(pid);
        let app = if !proc_n.is_empty() { proc_n } else { cls };
        if is_sensitive_window(&app, &title) { ctx.private_hit = true; }
        if ctx.primary.is_none() { ctx.primary = Some(LassoWindowMeta { app, title, pid: pid as i64, window_id: hwnd as isize as i64 }); }
        ctx.overlapping.push(hwnd);
        1
    }

    struct ChildCtx { v: Viewport, region: LassoRect, blocks: Vec<LassoBlock>, chars: usize, visited: usize, collect_text: bool, private_hit: bool, deadline: Instant }
    unsafe extern "system" fn child_cb(child: HWND, lparam: LPARAM) -> BOOL {
        if lparam == 0 { return 0; }
        let ctx = &mut *(lparam as *mut ChildCtx);
        if Instant::now() >= ctx.deadline || (!ctx.collect_text && ctx.private_hit) { return 0; }
        if IsWindowVisible(child) == 0 { return 1; }
        let mut r = RECT::default();
        if GetWindowRect(child, &mut r) == 0 || r.right <= r.left || r.bottom <= r.top { return 1; }
        let cbox = [(r.left as f64 - ctx.v.x) / ctx.v.scale, (r.top as f64 - ctx.v.y) / ctx.v.scale, (r.right - r.left) as f64 / ctx.v.scale, (r.bottom - r.top) as f64 / ctx.v.scale];
        if !has_any_overlap(cbox, ctx.region) { return 1; }
        let (cls, style) = (class_name(child), GetWindowLongW(child, GWL_STYLE) as u32);
        if is_password_control(&cls, style) {
            ctx.private_hit = true;
            return if ctx.collect_text { 1 } else { 0 };
        }
        if !ctx.collect_text || ctx.visited >= MAX_CHILDREN || ctx.blocks.len() >= MAX_BLOCKS || ctx.chars >= MAX_CHARS { return 1; }
        ctx.visited += 1;
        if !intersects_lasso_block(cbox, ctx.region) { return 1; }
        let clean = child_text(child).split_whitespace().collect::<Vec<_>>().join(" ");
        let text: String = clean.chars().take(400.min(MAX_CHARS.saturating_sub(ctx.chars))).collect();
        if text.is_empty() { return 1; }
        ctx.chars += text.chars().count();
        ctx.blocks.push(LassoBlock { id: String::new(), text, role: cls, rect: LassoRect { x: round1(cbox[0]), y: round1(cbox[1]), w: round1(cbox[2]), h: round1(cbox[3]) } });
        1
    }

    pub fn capture_region(app: &AppHandle, region: LassoRect, v: Viewport, deadline: Instant) -> RawCapture {
        if !viewport_valid(v) {
            return RawCapture { jpeg_bytes: None, width: 0, height: 0, blocks: Vec::new(), window: None, private_hit: false, screen_permission_denied: false, reason: Some("overlay_missing".into()) };
        }
        let mut top = TopCtx { own_pid: std::process::id(), v, region, overlay: std::ptr::null_mut(), primary: None, overlapping: Vec::new(), private_hit: false };
        unsafe { EnumWindows(top_cb, &mut top as *mut TopCtx as LPARAM); }
        let probe_end = deadline.min(Instant::now() + Duration::from_millis(520));
        let mut ch = ChildCtx { v, region, blocks: Vec::new(), chars: 0, visited: 0, collect_text: true, private_hit: top.private_hit, deadline: probe_end };
        for (idx, hwnd) in top.overlapping.iter().copied().enumerate() {
            if Instant::now() >= probe_end || (idx > 0 && ch.private_hit) { break; }
            ch.collect_text = idx == 0;
            ch.visited = 0;
            unsafe { EnumChildWindows(hwnd, child_cb, &mut ch as *mut ChildCtx as LPARAM); }
        }
        let (mut jpeg_bytes, mut width, mut height) = (None, 0u32, 0u32);
        if !ch.private_hit && Instant::now() < deadline {
            let phys = [(v.x + region.x * v.scale).round() as i32, (v.y + region.y * v.scale).round() as i32, (region.w * v.scale).round().max(1.0) as i32, (region.h * v.scale).round().max(1.0) as i32];
            if let Some((bytes, w, h)) = capture_jpeg_win32(app, top.overlay, phys) { jpeg_bytes = Some(bytes); width = w; height = h; }
        }
        RawCapture { jpeg_bytes, width, height, blocks: ch.blocks, window: top.primary, private_hit: ch.private_hit, screen_permission_denied: false, reason: None }
    }
}

#[cfg(target_os = "windows")]
pub use win::capture_region;

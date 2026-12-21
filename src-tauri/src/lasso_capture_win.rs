//! Windows RAM-only Lasso screen capture (DWM affinity exclusion + DwmFlush + GDI BitBlt/StretchBlt +
//! thread-safe GDI+ `IStream` JPEG `<= 350 KiB`, zero temp files, zero external crates) and occlusion-aware
//! Win32 child control text reading (multi-line `\n` split, strict `ES_PASSWORD` privacy detection).
#[cfg(not(target_os = "windows"))]
#[allow(dead_code)]
pub fn capture_region(_a: &tauri::AppHandle, _r: crate::lasso::LassoRect, _v: crate::input::Viewport, _d: std::time::Instant, _c: &std::sync::Arc<std::sync::atomic::AtomicBool>) -> crate::lasso::RawCapture {
    crate::lasso::RawCapture { jpeg_bytes: None, width: 0, height: 0, blocks: Vec::new(), window: None, private_hit: false, screen_permission_denied: false, reason: Some("unsupported".into()) }
}

#[cfg(target_os = "windows")]
mod win {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};
    use tauri::AppHandle;
    use crate::input::Viewport;
    use crate::lasso::{
        fit_dimensions, has_any_overlap, intersects_lasso_block, is_sensitive_window, round1,
        select_primary_window_idx, visible_overlap_area, LassoBlock, LassoRect, LassoWindowMeta,
        RawCapture, MAX_BLOCKS, MAX_CHARS, MAX_IMAGE_DIM, MAX_JPEG_BYTES,
    };
    use crate::windows_win32::{
        child_text, class_name, cloaked_flags, process_name, window_hwnd_raw, window_rect_phys, window_text,
    };
    use crate::windows_win32_math::{
        clip_child_rect, is_password_control, should_skip_top_window, viewport_valid, visible_window_box, VisibleBox,
    };

    type HWND = *mut c_void; type HDC = *mut c_void; type HBITMAP = *mut c_void; type HGDIOBJ = *mut c_void;
    type BOOL = i32; type LPARAM = isize;
    type WNDENUMPROC = unsafe extern "system" fn(HWND, LPARAM) -> BOOL;

    const GWL_STYLE: i32 = -16; const GWL_EXSTYLE: i32 = -20;
    const SRCCOPY: u32 = 0x00CC_0020; const HALFTONE: i32 = 4;
    const WDA_NONE: u32 = 0; const WDA_EXCLUDEFROMCAPTURE: u32 = 0x11;
    const STREAM_SEEK_END: u32 = 2; const ENCODER_PARAM_LONG: u32 = 4;
    const MAX_CHILDREN: usize = 256; const MAX_SIDE_WINDOWS: usize = 4;

    static GDIP_LOCK: Mutex<()> = Mutex::new(()); static CAPTURE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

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
        fn IsWindowVisible(hwnd: HWND) -> BOOL; fn IsIconic(hwnd: HWND) -> BOOL;
        fn GetWindowRect(hwnd: HWND, rect: *mut RECT) -> BOOL;
        fn GetWindowLongW(hwnd: HWND, index: i32) -> i32;
        fn GetWindowThreadProcessId(hwnd: HWND, pid: *mut u32) -> u32;
        fn GetDC(hwnd: HWND) -> HDC; fn ReleaseDC(hwnd: HWND, hdc: HDC) -> i32;
        fn SetWindowDisplayAffinity(hwnd: HWND, affinity: u32) -> BOOL;
    }
    #[link(name = "gdi32")]
    extern "system" {
        fn CreateCompatibleDC(hdc: HDC) -> HDC; fn CreateCompatibleBitmap(hdc: HDC, w: i32, h: i32) -> HBITMAP;
        fn SelectObject(hdc: HDC, obj: HGDIOBJ) -> HGDIOBJ;
        fn BitBlt(dst: HDC, x: i32, y: i32, w: i32, h: i32, src: HDC, sx: i32, sy: i32, rop: u32) -> BOOL;
        fn StretchBlt(dst: HDC, dx: i32, dy: i32, dw: i32, dh: i32, src: HDC, sx: i32, sy: i32, sw: i32, sh: i32, rop: u32) -> BOOL;
        fn SetStretchBltMode(hdc: HDC, mode: i32) -> i32; fn SetBrushOrgEx(hdc: HDC, x: i32, y: i32, prev: *mut c_void) -> BOOL;
        fn DeleteObject(obj: HGDIOBJ) -> BOOL; fn DeleteDC(hdc: HDC) -> BOOL;
    }
    #[link(name = "dwmapi")] extern "system" { fn DwmFlush() -> i32; }
    #[link(name = "kernel32")] extern "system" { fn GlobalLock(hmem: *mut c_void) -> *const u8; fn GlobalUnlock(hmem: *mut c_void) -> BOOL; fn GlobalSize(hmem: *mut c_void) -> usize; }
    #[link(name = "ole32")] extern "system" { fn CreateStreamOnHGlobal(hglobal: *mut c_void, delete_on_release: BOOL, ppstm: *mut *mut c_void) -> i32; fn GetHGlobalFromStream(pstm: *mut c_void, phglobal: *mut *mut c_void) -> i32; }
    #[link(name = "gdiplus")]
    extern "system" {
        fn GdiplusStartup(token: *mut usize, input: *const GdiplusStartupInput, output: *mut c_void) -> i32;
        fn GdiplusShutdown(token: usize); fn GdipDisposeImage(image: *mut c_void) -> i32;
        fn GdipCreateBitmapFromHBITMAP(hbm: HBITMAP, hpal: *mut c_void, bitmap: *mut *mut c_void) -> i32;
        fn GdipSaveImageToStream(image: *mut c_void, stream: *mut c_void, clsid: *const Guid, params: *const EncoderParameters) -> i32;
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
                let (mut pos, gsize) = (0u64, GlobalSize(hmem));
                let len = if seek(stream, 0, STREAM_SEEK_END, &mut pos) == 0 { (pos as usize).min(gsize) } else { gsize };
                let ptr = GlobalLock(hmem);
                if !ptr.is_null() {
                    if len > 0 { out = Some(std::slice::from_raw_parts(ptr, len).to_vec()); }
                    GlobalUnlock(hmem);
                }
            }
        }
        let vtbl = *(stream as *const *const *const c_void);
        let rel: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*vtbl.add(2));
        rel(stream);
        out
    }

    unsafe fn encode_hbitmap_jpeg(hbmp: HBITMAP, tw: usize, th: usize, qualities: &[u32], cancel: &AtomicBool) -> Option<(Vec<u8>, u32, u32)> {
        if cancel.load(Ordering::Acquire) { return None; }
        let _lock = GDIP_LOCK.lock().ok()?;
        let (mut token, mut out) = (0usize, None);
        let input = GdiplusStartupInput { version: 1, debug_cb: std::ptr::null(), suppress_bg: 0, suppress_codecs: 0 };
        if GdiplusStartup(&mut token, &input, std::ptr::null_mut()) == 0 {
            let mut gdip_bmp: *mut c_void = std::ptr::null_mut();
            if GdipCreateBitmapFromHBITMAP(hbmp, std::ptr::null_mut(), &mut gdip_bmp) == 0 && !gdip_bmp.is_null() {
                for &q in qualities {
                    if cancel.load(Ordering::Acquire) { break; }
                    if let Some(b) = encode_gdiplus_jpeg(gdip_bmp, q).filter(|b| b.len() <= MAX_JPEG_BYTES) {
                        out = Some((b, tw as u32, th as u32));
                        break;
                    }
                }
                GdipDisposeImage(gdip_bmp);
            }
            GdiplusShutdown(token);
        }
        out
    }

    unsafe fn downscale_hbitmap(src_bmp: HBITMAP, src_w: usize, src_h: usize, dst_w: usize, dst_h: usize) -> HBITMAP {
        let screen_dc = GetDC(std::ptr::null_mut());
        if screen_dc.is_null() { return std::ptr::null_mut(); }
        let (src_dc, dst_dc) = (CreateCompatibleDC(screen_dc), CreateCompatibleDC(screen_dc));
        let dst_bmp = if !src_dc.is_null() && !dst_dc.is_null() { CreateCompatibleBitmap(screen_dc, dst_w as i32, dst_h as i32) } else { std::ptr::null_mut() };
        let mut ok = false;
        if !dst_bmp.is_null() {
            let (old_s, old_d) = (SelectObject(src_dc, src_bmp), SelectObject(dst_dc, dst_bmp));
            SetStretchBltMode(dst_dc, HALFTONE); SetBrushOrgEx(dst_dc, 0, 0, std::ptr::null_mut());
            ok = StretchBlt(dst_dc, 0, 0, dst_w as i32, dst_h as i32, src_dc, 0, 0, src_w as i32, src_h as i32, SRCCOPY) != 0;
            SelectObject(src_dc, old_s); SelectObject(dst_dc, old_d);
        }
        if !src_dc.is_null() { DeleteDC(src_dc); }
        if !dst_dc.is_null() { DeleteDC(dst_dc); }
        ReleaseDC(std::ptr::null_mut(), screen_dc);
        if ok { dst_bmp } else { if !dst_bmp.is_null() { DeleteObject(dst_bmp); } std::ptr::null_mut() }
    }

    fn set_overlay_affinity(app: &AppHandle, hwnd: HWND, affinity: u32) -> bool {
        if hwnd.is_null() { return false; }
        let addr = hwnd as usize;
        let (tx, rx) = std::sync::mpsc::sync_channel::<bool>(1);
        if app.run_on_main_thread(move || { let _ = tx.send(unsafe { SetWindowDisplayAffinity(addr as HWND, affinity) != 0 }); }).is_err() { return false; }
        rx.recv_timeout(Duration::from_millis(120)).unwrap_or(false)
    }

    struct AffinityGuard<'a> { app: &'a AppHandle, hwnd: HWND }
    impl Drop for AffinityGuard<'_> { fn drop(&mut self) { let _ = set_overlay_affinity(self.app, self.hwnd, WDA_NONE); } }

    fn capture_jpeg_win32(app: &AppHandle, overlay_hwnd: HWND, phys: [i32; 4], cancel: &AtomicBool) -> Option<(Vec<u8>, u32, u32)> {
        if cancel.load(Ordering::Acquire) { return None; }
        let (src_w, src_h) = (phys[2].max(1) as usize, phys[3].max(1) as usize);
        let (tw, th) = fit_dimensions(src_w, src_h, MAX_IMAGE_DIM);
        if tw == 0 || th == 0 { return None; }
        let _cap_lock = CAPTURE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if cancel.load(Ordering::Acquire) || !set_overlay_affinity(app, overlay_hwnd, WDA_EXCLUDEFROMCAPTURE) { return None; }
        let _guard = AffinityGuard { app, hwnd: overlay_hwnd };
        let hbmp = unsafe {
            let _ = DwmFlush();
            let screen_dc = GetDC(std::ptr::null_mut());
            if screen_dc.is_null() { std::ptr::null_mut() } else {
                let mem_dc = CreateCompatibleDC(screen_dc);
                let bmp = if !mem_dc.is_null() { CreateCompatibleBitmap(screen_dc, tw as i32, th as i32) } else { std::ptr::null_mut() };
                let mut copied = false;
                if !mem_dc.is_null() && !bmp.is_null() {
                    let old = SelectObject(mem_dc, bmp);
                    copied = if tw == src_w && th == src_h {
                        BitBlt(mem_dc, 0, 0, tw as i32, th as i32, screen_dc, phys[0], phys[1], SRCCOPY) != 0
                    } else {
                        SetStretchBltMode(mem_dc, HALFTONE); SetBrushOrgEx(mem_dc, 0, 0, std::ptr::null_mut());
                        StretchBlt(mem_dc, 0, 0, tw as i32, th as i32, screen_dc, phys[0], phys[1], src_w as i32, src_h as i32, SRCCOPY) != 0
                    };
                    SelectObject(mem_dc, old);
                }
                if !mem_dc.is_null() { DeleteDC(mem_dc); }
                ReleaseDC(std::ptr::null_mut(), screen_dc);
                if copied { bmp } else { if !bmp.is_null() { DeleteObject(bmp); } std::ptr::null_mut() }
            }
        };
        drop(_guard); drop(_cap_lock);
        if hbmp.is_null() { return None; }
        unsafe {
            let mut out = encode_hbitmap_jpeg(hbmp, tw, th, &[82, 70, 58, 46, 36], cancel);
            if out.is_none() && !cancel.load(Ordering::Acquire) {
                let (sw, sh) = fit_dimensions(tw, th, 800);
                if sw > 0 && sh > 0 && (sw != tw || sh != th) {
                    let small = downscale_hbitmap(hbmp, tw, th, sw, sh);
                    if !small.is_null() { out = encode_hbitmap_jpeg(small, sw, sh, &[65, 45, 32], cancel); DeleteObject(small); }
                }
            }
            DeleteObject(hbmp);
            out
        }
    }

    struct TopWin { hwnd: HWND, phys: [i32; 4], wbox: [f64; 4], app: String, title: String, pid: u32 }
    struct TopCtx { own_pid: u32, v: Viewport, region: LassoRect, wins: Vec<TopWin> }
    unsafe extern "system" fn top_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if lparam == 0 { return 0; }
        let ctx = &mut *(lparam as *mut TopCtx);
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 || pid == ctx.own_pid { return 1; }
        let (vis, iconic, cloaked, ex, title, cls) = (IsWindowVisible(hwnd) != 0, IsIconic(hwnd) != 0, cloaked_flags(hwnd), GetWindowLongW(hwnd, GWL_EXSTYLE) as u32, window_text(hwnd), class_name(hwnd));
        if should_skip_top_window(pid, ctx.own_pid, vis, iconic, cloaked, ex, &title, &cls, false) { return 1; }
        let Some(r) = window_rect_phys(hwnd) else { return 1; };
        let wbox = [(r[0] as f64 - ctx.v.x) / ctx.v.scale, (r[1] as f64 - ctx.v.y) / ctx.v.scale, (r[2] - r[0]) as f64 / ctx.v.scale, (r[3] - r[1]) as f64 / ctx.v.scale];
        if !has_any_overlap(wbox, ctx.region) { return 1; }
        let proc_n = process_name(pid);
        ctx.wins.push(TopWin { hwnd, phys: r, wbox, app: if !proc_n.is_empty() { proc_n } else { cls }, title, pid });
        1
    }

    struct ChildCtx<'a> { v: Viewport, region: LassoRect, parent_vis: Option<VisibleBox>, above: &'a [[f64; 4]], blocks: Vec<LassoBlock>, chars: usize, visited: usize, collect_text: bool, private_hit: bool, deadline: Instant, cancel: &'a AtomicBool }
    unsafe extern "system" fn child_cb(child: HWND, lparam: LPARAM) -> BOOL {
        if lparam == 0 { return 0; }
        let ctx = &mut *(lparam as *mut ChildCtx<'_>);
        if ctx.cancel.load(Ordering::Relaxed) || Instant::now() >= ctx.deadline || (!ctx.collect_text && ctx.private_hit) { return 0; }
        if IsWindowVisible(child) == 0 { return 1; }
        let mut r = RECT::default();
        if GetWindowRect(child, &mut r) == 0 || r.right <= r.left || r.bottom <= r.top { return 1; }
        let cbox = match ctx.parent_vis {
            Some(vis) => {
                let Some(rel) = clip_child_rect(vis, [r.left, r.top, r.right, r.bottom]) else { return 1; };
                [(vis.phys_l - ctx.v.x) / ctx.v.scale + rel[0], (vis.phys_t - ctx.v.y) / ctx.v.scale + rel[1], rel[2], rel[3]]
            }
            None => [(r.left as f64 - ctx.v.x) / ctx.v.scale, (r.top as f64 - ctx.v.y) / ctx.v.scale, (r.right - r.left) as f64 / ctx.v.scale, (r.bottom - r.top) as f64 / ctx.v.scale],
        };
        if !has_any_overlap(cbox, ctx.region) || (!ctx.above.is_empty() && visible_overlap_area(cbox, ctx.above, ctx.region) <= 0.0) { return 1; }
        let (cls, style) = (class_name(child), GetWindowLongW(child, GWL_STYLE) as u32);
        if is_password_control(&cls, style) { ctx.private_hit = true; return if ctx.collect_text { 1 } else { 0 }; }
        if !ctx.collect_text || ctx.visited >= MAX_CHILDREN || ctx.blocks.len() >= MAX_BLOCKS || ctx.chars >= MAX_CHARS { return 1; }
        ctx.visited += 1;
        let lines: Vec<String> = child_text(child).split('\n').map(|l| l.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|l| !l.is_empty()).collect();
        if lines.is_empty() { return 1; }
        let step = if lines.len() > 1 { cbox[3] / lines.len() as f64 } else { cbox[3] };
        for (i, line) in lines.iter().enumerate() {
            if ctx.blocks.len() >= MAX_BLOCKS || ctx.chars >= MAX_CHARS { break; }
            let bh = step.max(4.0).min(cbox[3]);
            let ly = if lines.len() > 1 { (cbox[1] + step * i as f64).min(cbox[1] + cbox[3] - bh) } else { cbox[1] };
            let lbox = [cbox[0], ly, cbox[2], bh];
            if !intersects_lasso_block(lbox, ctx.region) { continue; }
            let text: String = line.chars().take(400.min(MAX_CHARS.saturating_sub(ctx.chars))).collect();
            if text.is_empty() { continue; }
            ctx.chars += text.chars().count();
            ctx.blocks.push(LassoBlock { id: String::new(), text, role: cls.clone(), rect: LassoRect { x: round1(lbox[0]), y: round1(lbox[1]), w: round1(lbox[2]), h: round1(lbox[3]) } });
        }
        1
    }

    pub fn capture_region(app: &AppHandle, region: LassoRect, v: Viewport, deadline: Instant, cancel: &Arc<AtomicBool>) -> RawCapture {
        if !viewport_valid(v) || cancel.load(Ordering::Relaxed) {
            return RawCapture { jpeg_bytes: None, width: 0, height: 0, blocks: Vec::new(), window: None, private_hit: false, screen_permission_denied: false, reason: Some("overlay_missing".into()) };
        }
        let overlay_hwnd = crate::overlay::overlay_window(app).and_then(|w| window_hwnd_raw(&w)).unwrap_or(std::ptr::null_mut());
        let mut top = TopCtx { own_pid: std::process::id(), v, region, wins: Vec::new() };
        unsafe { EnumWindows(top_cb, &mut top as *mut TopCtx as LPARAM); }
        let rects: Vec<[f64; 4]> = top.wins.iter().map(|w| w.wbox).collect();
        let vis_areas: Vec<f64> = (0..rects.len()).map(|i| visible_overlap_area(rects[i], &rects[..i], region)).collect();
        let mut private_hit = top.wins.iter().enumerate().any(|(i, w)| vis_areas[i] > 0.0 && is_sensitive_window(&w.app, &w.title));
        let primary_idx = select_primary_window_idx(&rects, region);
        let probe_end = deadline.min(Instant::now() + Duration::from_millis(520));
        let mut blocks = Vec::new();
        if let Some(pidx) = primary_idx {
            let pw = &top.wins[pidx];
            let mut ch = ChildCtx { v, region, parent_vis: visible_window_box(pw.phys, v), above: &rects[..pidx], blocks: Vec::new(), chars: 0, visited: 0, collect_text: true, private_hit, deadline: probe_end, cancel: cancel.as_ref() };
            unsafe { EnumChildWindows(pw.hwnd, child_cb, &mut ch as *mut ChildCtx<'_> as LPARAM); }
            private_hit = ch.private_hit;
            blocks = ch.blocks;
            let mut side_probed = 0usize;
            for (idx, w) in top.wins.iter().enumerate() {
                if idx == pidx || vis_areas[idx] <= 0.0 || private_hit || side_probed >= MAX_SIDE_WINDOWS || cancel.load(Ordering::Relaxed) || Instant::now() >= probe_end { continue; }
                side_probed += 1;
                let mut sc = ChildCtx { v, region, parent_vis: visible_window_box(w.phys, v), above: &rects[..idx], blocks: Vec::new(), chars: 0, visited: 0, collect_text: false, private_hit, deadline: probe_end, cancel: cancel.as_ref() };
                unsafe { EnumChildWindows(w.hwnd, child_cb, &mut sc as *mut ChildCtx<'_> as LPARAM); }
                if sc.private_hit { private_hit = true; break; }
            }
        }
        let (mut jpeg_bytes, mut width, mut height) = (None, 0u32, 0u32);
        if !private_hit && !cancel.load(Ordering::Relaxed) && Instant::now() < deadline {
            let phys = [(v.x + region.x * v.scale).round() as i32, (v.y + region.y * v.scale).round() as i32, (region.w * v.scale).round().max(1.0) as i32, (region.h * v.scale).round().max(1.0) as i32];
            if let Some((bytes, w, h)) = capture_jpeg_win32(app, overlay_hwnd, phys, cancel.as_ref()) { jpeg_bytes = Some(bytes); width = w; height = h; }
        }
        let window = primary_idx.map(|i| { let w = &top.wins[i]; LassoWindowMeta { app: w.app.clone(), title: w.title.clone(), pid: w.pid as i64, window_id: w.hwnd as isize as i64 } });
        RawCapture { jpeg_bytes, width, height, blocks, window, private_hit, screen_permission_denied: false, reason: None }
    }
}

#[cfg(target_os = "windows")]
pub use win::capture_region;

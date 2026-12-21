//! Raw Win32 FFI for real Windows desktop window enumeration, live tracking, and bounded
//! child-control text reading (zero external crates: `user32`, `dwmapi`, `kernel32`).
#![cfg(target_os = "windows")]

use std::ffi::c_void;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::input::Viewport;
use crate::real_track::clip_to_overlay_with_raw;
use crate::windows_win32_math::{
    clip_child_rect, is_password_control, phys_rect_to_scaled, process_stem, project_window_rect,
    round1, should_skip_top_window, viewport_valid, visible_window_box, BlockAccumulator, VisibleBox,
};

type HWND = *mut c_void;
type HANDLE = *mut c_void;
type BOOL = i32;
type LPARAM = isize;
type WNDENUMPROC = unsafe extern "system" fn(HWND, LPARAM) -> BOOL;

const GWL_STYLE: i32 = -16;
const GWL_EXSTYLE: i32 = -20;
const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
const DWMWA_CLOAKED: u32 = 14;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
const WM_GETTEXT: u32 = 0x000D;
const SMTO_ABORTIFHUNG: u32 = 0x0002;
const MAX_WINDOWS: usize = 64;
const MAX_CHILDREN: usize = 256;
const WS_EX_NOACTIVATE: i32 = 0x0800_0000;
const SWP_NOSIZE: u32 = 0x0001;
const SWP_NOMOVE: u32 = 0x0002;
const SWP_NOZORDER: u32 = 0x0004;
const SWP_NOACTIVATE: u32 = 0x0010;
const SWP_FRAMECHANGED: u32 = 0x0020;
const SWP_SHOWWINDOW: u32 = 0x0040;

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct POINT { x: i32, y: i32 }

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct RECT { left: i32, top: i32, right: i32, bottom: i32 }

#[link(name = "user32")]
extern "system" {
    fn GetCursorPos(point: *mut POINT) -> BOOL;
    fn EnumWindows(cb: WNDENUMPROC, lparam: LPARAM) -> BOOL;
    fn EnumChildWindows(parent: HWND, cb: WNDENUMPROC, lparam: LPARAM) -> BOOL;
    fn IsWindow(hwnd: HWND) -> BOOL;
    fn IsWindowVisible(hwnd: HWND) -> BOOL;
    fn IsIconic(hwnd: HWND) -> BOOL;
    fn GetWindowRect(hwnd: HWND, rect: *mut RECT) -> BOOL;
    fn GetWindowTextW(hwnd: HWND, buf: *mut u16, max_count: i32) -> i32;
    fn GetClassNameW(hwnd: HWND, buf: *mut u16, max_count: i32) -> i32;
    fn GetWindowLongW(hwnd: HWND, index: i32) -> i32;
    fn SetWindowLongW(hwnd: HWND, index: i32, new_long: i32) -> i32;
    fn SetWindowPos(hwnd: HWND, insert_after: HWND, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> BOOL;
    fn GetWindowThreadProcessId(hwnd: HWND, pid: *mut u32) -> u32;
    fn SendMessageTimeoutW(
        hwnd: HWND, msg: u32, wparam: usize, lparam: isize,
        flags: u32, timeout_ms: u32, result: *mut usize,
    ) -> isize;
}

#[link(name = "dwmapi")]
extern "system" {
    fn DwmGetWindowAttribute(hwnd: HWND, attr: u32, out: *mut c_void, size: u32) -> i32;
}

#[link(name = "kernel32")]
extern "system" {
    fn OpenProcess(access: u32, inherit: BOOL, pid: u32) -> HANDLE;
    fn QueryFullProcessImageNameW(proc: HANDLE, flags: u32, buf: *mut u16, size: *mut u32) -> BOOL;
    fn CloseHandle(handle: HANDLE) -> BOOL;
}

pub fn cursor_pos_physical() -> Option<(f64, f64)> {
    let mut pt = POINT::default();
    if unsafe { GetCursorPos(&mut pt) } == 0 { None } else { Some((pt.x as f64, pt.y as f64)) }
}

pub fn window_hwnd_raw(window: &tauri::WebviewWindow) -> Option<*mut c_void> {
    let h = window.hwnd().ok()?.0 as *mut c_void;
    (!h.is_null()).then_some(h)
}

/// Atomically sets position + size in one Win32 `SetWindowPos` call (immune to mixed-DPI intermediate rescale).
pub fn set_window_bounds_atomic(window: &tauri::WebviewWindow, x: i32, y: i32, w: i32, h: i32) -> bool {
    if w <= 0 || h <= 0 { return false; }
    let Some(hwnd) = window_hwnd_raw(window) else { return false; };
    unsafe { SetWindowPos(hwnd, std::ptr::null_mut(), x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE) != 0 }
}

/// Applies `WS_EX_NOACTIVATE` so `FORMA_NO_FOCUS` overlay never steals Win32 foreground activation.
pub fn apply_no_activate_style(window: &tauri::WebviewWindow) {
    let Some(hwnd) = window_hwnd_raw(window) else { return; };
    unsafe {
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
        if (ex & WS_EX_NOACTIVATE) == 0 {
            let _ = SetWindowLongW(hwnd, GWL_EXSTYLE, ex | WS_EX_NOACTIVATE);
            let _ = SetWindowPos(hwnd, std::ptr::null_mut(), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
        }
    }
}

/// Surfaces `main` strictly underneath `overlay` without stealing focus (Windows parity with macOS `order_main_below`).
pub fn order_main_below_overlay(main: &tauri::WebviewWindow, overlay: &tauri::WebviewWindow) -> bool {
    let (Some(main_h), Some(ov_h)) = (window_hwnd_raw(main), window_hwnd_raw(overlay)) else { return false; };
    unsafe { SetWindowPos(main_h, ov_h, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW) != 0 }
}

fn hwnd_from_id(id: i64) -> Option<HWND> {
    if id <= 0 { None } else { isize::try_from(id).ok().map(|v| v as HWND) }
}

fn utf16_to_string(buf: &[u16], len: usize) -> String {
    let clamped = len.min(buf.len());
    let end = buf[..clamped].iter().position(|&c| c == 0).unwrap_or(clamped);
    String::from_utf16_lossy(&buf[..end])
}

pub(crate) unsafe fn cloaked_flags(hwnd: HWND) -> u32 {
    let mut cloaked: u32 = 0;
    let hr = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut c_void, 4);
    if hr == 0 { cloaked } else { 0 }
}

pub(crate) unsafe fn window_rect_phys(hwnd: HWND) -> Option<[i32; 4]> {
    let mut r = RECT::default();
    let hr = DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut RECT as *mut c_void, std::mem::size_of::<RECT>() as u32);
    if hr == 0 && r.right > r.left && r.bottom > r.top { return Some([r.left, r.top, r.right, r.bottom]); }
    if GetWindowRect(hwnd, &mut r) != 0 && r.right > r.left && r.bottom > r.top { return Some([r.left, r.top, r.right, r.bottom]); }
    None
}

pub(crate) unsafe fn window_text(hwnd: HWND) -> String {
    let mut buf = [0u16; 512];
    let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
    if n <= 0 { String::new() } else { utf16_to_string(&buf, n as usize) }
}

pub(crate) unsafe fn child_text(hwnd: HWND) -> String {
    let mut buf = vec![0u16; 2048];
    let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
    if n > 0 { return utf16_to_string(&buf, n as usize); }
    let mut copied: usize = 0;
    let ok = SendMessageTimeoutW(hwnd, WM_GETTEXT, buf.len(), buf.as_mut_ptr() as isize, SMTO_ABORTIFHUNG, 60, &mut copied);
    if ok == 0 || copied == 0 { String::new() } else { utf16_to_string(&buf, copied) }
}

pub(crate) unsafe fn class_name(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let n = GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
    if n <= 0 { String::new() } else { utf16_to_string(&buf, n as usize) }
}

pub(crate) unsafe fn process_name(pid: u32) -> String {
    if pid == 0 { return String::new(); }
    let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
    if handle.is_null() { return String::new(); }
    let mut buf = [0u16; 512];
    let mut len = buf.len() as u32;
    let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
    CloseHandle(handle);
    if ok == 0 || len == 0 { String::new() } else { process_stem(&utf16_to_string(&buf, len as usize)) }
}

pub fn window_alive_win32(hwnd_id: i64, scale: f64) -> Option<[f64; 4]> {
    if !scale.is_finite() || scale <= 0.0 { return None; }
    let hwnd = hwnd_from_id(hwnd_id)?;
    unsafe {
        if IsWindow(hwnd) == 0 || IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 || cloaked_flags(hwnd) != 0 {
            return None;
        }
        phys_rect_to_scaled(window_rect_phys(hwnd)?, scale)
    }
}

struct ListCtx { own_pid: u32, viewport: Viewport, linked_id: Option<i64>, has_linked: bool, windows: Vec<Value> }

unsafe extern "system" fn enum_top_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if lparam == 0 { return 0; }
    let ctx = &mut *(lparam as *mut ListCtx);
    if ctx.windows.len() >= MAX_WINDOWS { return 0; }
    let hwnd_id = hwnd as isize as i64;
    if hwnd_id <= 0 { return 1; }
    let mut pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, &mut pid);
    let (visible, iconic, cloaked) = (IsWindowVisible(hwnd) != 0, IsIconic(hwnd) != 0, cloaked_flags(hwnd));
    if pid == 0 || pid == ctx.own_pid || !visible || iconic || cloaked != 0 { return 1; }
    let (is_linked, ex_style, title, cls) = (ctx.linked_id == Some(hwnd_id), GetWindowLongW(hwnd, GWL_EXSTYLE) as u32, window_text(hwnd), class_name(hwnd));
    if should_skip_top_window(pid, ctx.own_pid, visible, iconic, cloaked, ex_style, &title, &cls, is_linked) { return 1; }
    let Some(phys) = window_rect_phys(hwnd) else { return 1; };
    let Some([rx, ry, rw, rh]) = project_window_rect(phys, ctx.viewport, &title, is_linked) else { return 1; };
    let (raw_x, raw_y) = (round1((phys[0] as f64 - ctx.viewport.x) / ctx.viewport.scale), round1((phys[1] as f64 - ctx.viewport.y) / ctx.viewport.scale));
    let (raw_w, raw_h) = (round1((phys[2] - phys[0]) as f64 / ctx.viewport.scale), round1((phys[3] - phys[1]) as f64 / ctx.viewport.scale));
    let proc_name = process_name(pid);
    let app = if !proc_name.is_empty() { proc_name } else if !title.is_empty() { cls } else { return 1; };
    ctx.windows.push(json!({
        "id": format!("real-{hwnd_id}"), "app": app, "title": title, "pid": pid as i64, "windowId": hwnd_id,
        "x": rx, "y": ry, "w": rw, "h": rh, "rawX": raw_x, "rawY": raw_y, "rawW": raw_w, "rawH": raw_h, "onScreen": true,
    }));
    if is_linked { ctx.has_linked = true; }
    1
}

pub fn list(v: Viewport, linked_id: Option<i64>) -> Value {
    if !viewport_valid(v) { return json!({ "windows": [], "trusted": true }); }
    let own_pid = std::process::id();
    let mut ctx = ListCtx { own_pid, viewport: v, linked_id, has_linked: false, windows: Vec::new() };
    unsafe { EnumWindows(enum_top_cb, &mut ctx as *mut ListCtx as LPARAM); }
    if let Some(lid) = linked_id.filter(|_| !ctx.has_linked) {
        if let (Some(hwnd), Some(r)) = (hwnd_from_id(lid), window_alive_win32(lid, v.scale).and_then(|raw| clip_to_overlay_with_raw(raw, v))) {
            unsafe {
                let mut pid: u32 = 0;
                GetWindowThreadProcessId(hwnd, &mut pid);
                if pid != 0 && pid != own_pid {
                    let proc_name = process_name(pid);
                    let app = if !proc_name.is_empty() { proc_name } else { "Window".into() };
                    ctx.windows.push(json!({
                        "id": format!("real-{lid}"), "app": app, "title": window_text(hwnd), "pid": pid as i64, "windowId": lid,
                        "x": r[0], "y": r[1], "w": r[2], "h": r[3], "rawX": r[4], "rawY": r[5], "rawW": r[6], "rawH": r[7], "onScreen": true,
                    }));
                }
            }
        }
    }
    json!({ "windows": ctx.windows, "trusted": true })
}

struct ChildCtx { vis: VisibleBox, acc: BlockAccumulator, visited: usize, deadline: Instant }

unsafe extern "system" fn enum_child_cb(child: HWND, lparam: LPARAM) -> BOOL {
    if lparam == 0 { return 0; }
    let ctx = &mut *(lparam as *mut ChildCtx);
    if ctx.acc.is_full() || ctx.visited >= MAX_CHILDREN || Instant::now() >= ctx.deadline { return 0; }
    ctx.visited += 1;
    if IsWindowVisible(child) == 0 { return 1; }
    let (cls, style) = (class_name(child), GetWindowLongW(child, GWL_STYLE) as u32);
    if is_password_control(&cls, style) { return 1; }
    let mut r = RECT::default();
    if GetWindowRect(child, &mut r) == 0 { return 1; }
    let Some(box_css) = clip_child_rect(ctx.vis, [r.left, r.top, r.right, r.bottom]) else { return 1; };
    let text = child_text(child);
    if !text.is_empty() { ctx.acc.push_text(&text, box_css, &cls); }
    1
}

pub fn read_window_win32(hwnd_id: i64, pid: i64, v: Viewport) -> Value {
    let fail = |reason: &str| json!({ "trusted": true, "reason": reason, "blocks": [] });
    let Some(hwnd) = hwnd_from_id(hwnd_id) else { return fail("window_gone"); };
    if !viewport_valid(v) { return fail("overlay_missing"); }
    unsafe {
        if IsWindow(hwnd) == 0 { return fail("window_gone"); }
        let mut actual_pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut actual_pid);
        if actual_pid == 0 || (pid > 0 && actual_pid as i64 != pid) { return fail("window_gone"); }
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 || cloaked_flags(hwnd) != 0 { return fail("window_offscreen"); }
        let Some(vis) = window_rect_phys(hwnd).and_then(|r| visible_window_box(r, v)) else { return fail("window_offscreen"); };
        let (title, proc_name) = (window_text(hwnd), process_name(actual_pid));
        let app = if !proc_name.is_empty() { proc_name } else { class_name(hwnd) };
        let mut ctx = ChildCtx { vis, acc: BlockAccumulator::default(), visited: 0, deadline: Instant::now() + Duration::from_millis(500) };
        if !title.trim().is_empty() { ctx.acc.push_title(&title, vis); }
        EnumChildWindows(hwnd, enum_child_cb, &mut ctx as *mut ChildCtx as LPARAM);
        let blocks: Vec<Value> = ctx.acc.blocks.into_iter().map(|b| json!({
            "id": b.id, "text": b.text, "x": b.x, "y": b.y, "w": b.w, "h": b.h, "role": b.role,
        })).collect();
        let reason = if blocks.is_empty() { "no_readable_text" } else { "ok" };
        json!({ "trusted": true, "reason": reason, "title": title, "app": app, "windowId": hwnd_id, "blocks": blocks })
    }
}

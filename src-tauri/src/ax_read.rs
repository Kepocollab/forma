//! Universal real-window content reading through macOS Accessibility (AXUIElement).
//! Walks any app's AX tree (TextEdit, Finder, Terminal, Chrome, Electron…) and returns
//! visible text blocks with window-relative boxes. Private/secure fields are skipped and flagged.
#![cfg(target_os = "macos")]

#[path = "ax_text.rs"] mod ax_text;
#[cfg(test)] pub(crate) use ax_text::fallback_text_area_tail;

use crate::ax_ffi::{attr_bool, attr_copy, attr_str, attr_text, enable_manual_ax, frame_of, Keys, AXEl};
pub use crate::ax_ffi::trusted;
use crate::lasso::{intersects_lasso_block, LassoRect};
use crate::macos_cf::{CFArrayGetCount, CFArrayGetTypeID, CFArrayGetValueAtIndex, CFGetTypeID, CFRelease, CFRetain, CFRef};
use std::ffi::{c_char, c_void};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" { fn AXUIElementCreateApplication(pid: i32) -> CFRef; fn AXUIElementSetMessagingTimeout(el: CFRef, timeout: f32) -> i32; }
extern "C" { fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void; }

/// Resolves exact `CGWindowID` of an `AXWindow` via `_AXUIElementGetWindow` (`dlsym` avoids SDK `.tbd` link issues).
unsafe fn ax_window_id(el: AXEl) -> Option<u32> {
    type AxGetWindowFn = unsafe extern "C" fn(AXEl, *mut u32) -> i32;
    static LOOKUP: OnceLock<Option<AxGetWindowFn>> = OnceLock::new();
    let f = (*LOOKUP.get_or_init(|| {
        let ptr = dlsym((-2isize) as *mut c_void, c"_AXUIElementGetWindow".as_ptr());
        (!ptr.is_null()).then(|| std::mem::transmute::<*mut c_void, AxGetWindowFn>(ptr))
    }))?;
    let mut wid: u32 = 0;
    (f(el, &mut wid) == 0 && wid > 0).then_some(wid)
}

pub struct AxBlock { pub text: String, pub x: f64, pub y: f64, pub w: f64, pub h: f64, pub role: String }
pub struct AxRead { pub trusted: bool, pub reason: String, pub title: String, pub blocks: Vec<AxBlock>, pub secure_hit: bool }

pub(crate) fn clip_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max { return s.to_string(); }
    let mut out: String = s.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}
pub(crate) fn collapse(s: &str) -> String { s.split_whitespace().collect::<Vec<_>>().join(" ") }
fn add_part(parts: &mut Vec<String>, raw: Option<String>, role: &str) {
    if let Some(v) = raw { let t = collapse(&v); if !t.is_empty() && t != role && !parts.contains(&t) { parts.push(t); } }
}
fn is_secure_role(role: &str, subrole: &str) -> bool {
    let (r, s) = (role.to_ascii_lowercase(), subrole.to_ascii_lowercase());
    s.contains("secure") || s.contains("password") || r.contains("secure") || r.contains("password")
}
pub(crate) fn is_system_chrome_button(role: &str, subrole: &str) -> bool {
    const CHROME: &[&str] = &["AXCloseButton", "AXMinimizeButton", "AXZoomButton", "AXFullScreenButton"];
    CHROME.contains(&subrole) || CHROME.contains(&role)
}
fn round1(v: f64) -> f64 { (v * 10.0).round() / 10.0 }

/// Clips `frame` to its visible viewport (`view_clip`), keeping its true on-screen geometry for `intersects_lasso_block`.
pub(crate) fn clip_visible_and_match(
    frame: (f64, f64, f64, f64), view_clip: (f64, f64, f64, f64), region_clip: Option<LassoRect>,
) -> Option<(f64, f64, f64, f64)> {
    let (x0, y0) = (frame.0.max(view_clip.0), frame.1.max(view_clip.1));
    let (x1, y1) = ((frame.0 + frame.2).min(view_clip.0 + view_clip.2), (frame.1 + frame.3).min(view_clip.1 + view_clip.3));
    let (w, h) = (x1 - x0, y1 - y0);
    if w < 4.0 || h < 4.0 { return None; }
    if let Some(reg) = region_clip {
        if !intersects_lasso_block([x0, y0, w, h], reg) { return None; }
    }
    Some((x0, y0, w, h))
}

fn intersect_clip(a: (f64, f64, f64, f64), b: (f64, f64, f64, f64)) -> Option<(f64, f64, f64, f64)> {
    let (x0, y0) = (a.0.max(b.0), a.1.max(b.1));
    let (x1, y1) = ((a.0 + a.2).min(b.0 + b.2), (a.1 + a.3).min(b.1 + b.3));
    (x1 - x0 >= 4.0 && y1 - y0 >= 4.0).then_some((x0, y0, x1 - x0, y1 - y0))
}

const MAX_DEPTH: usize = 18; const MAX_NODES: usize = 700; const MAX_SKIPPED_NODES: usize = 3500; const MAX_CHILDREN: isize = 140;
const MAX_BLOCKS: usize = 60; const MAX_CHARS: usize = 6000; const MIN_IOU: f64 = 0.45;
const READ_BUDGET: Duration = Duration::from_millis(2200);
const CONTAINERS: &[&str] = &[
    "AXGroup", "AXRow", "AXCell", "AXList", "AXOutline", "AXTable", "AXScrollArea",
    "AXSplitGroup", "AXWebArea", "AXBrowser", "AXTabGroup", "AXToolbar", "AXColumn",
    "AXLayoutArea", "AXLayoutItem", "AXWindow", "AXApplication",
];
const DEFER_ROLES: &[&str] = &["AXToolbar", "AXTabGroup"];
const SKIP_SUBTREE: &[&str] = &["AXMenuBar", "AXMenu", "AXMenuBarItem", "AXScrollBar", "AXSplitter", "AXGrowArea"];

struct Walk<'a> {
    keys: &'a Keys, wx: f64, wy: f64,
    view_clip: (f64, f64, f64, f64), search_clip: (f64, f64, f64, f64), region_clip: Option<LassoRect>,
    deadline: Instant, cancel: Option<Arc<AtomicBool>>,
    blocks: Vec<AxBlock>, nodes: usize, skipped_nodes: usize, chars: usize, saw_empty_web_area: bool, secure_hit: bool,
}

impl<'a> Walk<'a> {
    fn new(keys: &'a Keys, bounds: (f64, f64, f64, f64), search_clip: (f64, f64, f64, f64), region_clip: Option<LassoRect>, deadline: Instant, cancel: Option<Arc<AtomicBool>>) -> Self {
        Self { keys, wx: bounds.0, wy: bounds.1, view_clip: bounds, search_clip, region_clip, deadline, cancel, blocks: Vec::new(), nodes: 0, skipped_nodes: 0, chars: 0, saw_empty_web_area: false, secure_hit: false }
    }
    fn done(&self) -> bool {
        self.nodes >= MAX_NODES || self.skipped_nodes >= MAX_SKIPPED_NODES || self.blocks.len() >= MAX_BLOCKS || self.chars >= MAX_CHARS
            || Instant::now() >= self.deadline || self.cancel.as_ref().is_some_and(|c| c.load(Ordering::Relaxed))
    }

    unsafe fn children(&mut self, el: AXEl, depth: usize, prefer_visible_rows: bool, unlimited_children: bool) {
        if depth >= MAX_DEPTH || self.done() { return; }
        let vis = if prefer_visible_rows { attr_copy(el, self.keys.visible_rows) } else { None };
        let arr = match vis {
            Some(a) if CFGetTypeID(a) == CFArrayGetTypeID() && CFArrayGetCount(a) > 0 => Some(a),
            Some(a) => { CFRelease(a); attr_copy(el, self.keys.children) }
            None => attr_copy(el, self.keys.children),
        };
        let Some(arr) = arr else { return };
        if CFGetTypeID(arr) != CFArrayGetTypeID() { CFRelease(arr); return; }
        let cap = if unlimited_children { isize::MAX } else { MAX_CHILDREN };
        let count = CFArrayGetCount(arr).clamp(0, cap);
        let mut deferred: Vec<(AXEl, String)> = Vec::new();
        for i in 0..count {
            if self.done() { break; }
            let child = CFArrayGetValueAtIndex(arr, i);
            if child.is_null() { continue; }
            let role = attr_str(child, self.keys.role).unwrap_or_default();
            if DEFER_ROLES.iter().any(|r| role == *r) { deferred.push((child, role)); }
            else { self.node(child, depth + 1, Some(role)); }
        }
        for (child, role) in deferred {
            if self.done() { break; }
            self.node(child, depth + 1, Some(role));
        }
        CFRelease(arr);
    }

    unsafe fn node(&mut self, el: AXEl, depth: usize, known_role: Option<String>) {
        if self.done() { return; }
        let role = known_role.unwrap_or_else(|| attr_str(el, self.keys.role).unwrap_or_default());
        if SKIP_SUBTREE.iter().any(|r| role == *r) { self.skipped_nodes += 1; return; }
        let frame = frame_of(el, self.keys);
        let (cx, cy, cw, ch) = self.search_clip;
        if let Some((fx, fy, fw, fh)) = frame {
            if fx + fw <= cx || fx >= cx + cw || fy + fh <= cy || fy >= cy + ch { self.skipped_nodes += 1; return; }
        }
        self.nodes += 1;
        let subrole = attr_str(el, self.keys.subrole).unwrap_or_default();
        if is_system_chrome_button(&role, &subrole) { return; }
        if is_secure_role(&role, &subrole) { self.secure_hit = true; return; }
        if !CONTAINERS.iter().any(|r| role == *r) { self.emit(el, &role, frame); }
        let (prev_view, prev_search) = (self.view_clip, self.search_clip);
        if role == "AXScrollArea" {
            if let Some(sframe) = frame {
                let (Some(nv), Some(ns)) = (intersect_clip(prev_view, sframe), intersect_clip(prev_search, sframe)) else { return; };
                self.view_clip = nv; self.search_clip = ns;
            }
        }
        let unlimited = matches!(role.as_str(), "AXWebArea" | "AXGroup");
        if role == "AXWebArea" {
            let before = self.blocks.len();
            self.children(el, depth, false, true);
            if self.blocks.len() == before { self.saw_empty_web_area = true; }
        } else {
            self.children(el, depth, matches!(role.as_str(), "AXOutline" | "AXTable" | "AXList"), unlimited);
        }
        self.view_clip = prev_view; self.search_clip = prev_search;
    }

    unsafe fn emit(&mut self, el: AXEl, role: &str, frame: Option<(f64, f64, f64, f64)>) {
        let Some(f) = frame else { return };
        let Some(area_vis) = intersect_clip(f, self.view_clip) else { return };
        if role == "AXTextArea" {
            let (rem_b, rem_c) = (MAX_BLOCKS.saturating_sub(self.blocks.len()), MAX_CHARS.saturating_sub(self.chars));
            match ax_text::read_text_area_lines(el, self.keys, (self.wx, self.wy), self.view_clip, self.search_clip, area_vis, self.region_clip, rem_b, rem_c, self.deadline, self.cancel.as_deref()) {
                ax_text::TextAreaOutcome::Measured(lines) => {
                    for line in lines { self.chars += line.text.chars().count(); self.blocks.push(line); }
                    return;
                }
                ax_text::TextAreaOutcome::NoGeometry => {
                    if clip_visible_and_match(f, self.view_clip, self.region_clip).is_none() { return; }
                    if let Some(lines) = ax_text::fallback_text_area_tail(attr_text(el, self.keys.value), area_vis, (self.wx, self.wy), rem_b, rem_c) {
                        for line in lines { self.chars += line.text.chars().count(); self.blocks.push(line); }
                        return;
                    }
                }
            }
        }
        let Some((x0, y0, bw, bh)) = clip_visible_and_match(f, self.view_clip, self.region_clip) else { return };
        let mut parts: Vec<String> = Vec::new();
        add_part(&mut parts, attr_text(el, self.keys.value), role);
        add_part(&mut parts, attr_str(el, self.keys.title), role);
        add_part(&mut parts, attr_str(el, self.keys.desc), role);
        if parts.is_empty() { add_part(&mut parts, attr_str(el, self.keys.placeholder), role); }
        if parts.is_empty() { return; }
        if matches!(role, "AXStaticText" | "AXHeading" | "AXLink") { parts.truncate(1); }
        let text = clip_chars(&parts.join(" · "), 200);
        let count = text.chars().count();
        if count == 0 || self.chars + count > MAX_CHARS { return; }
        self.chars += count;
        self.blocks.push(AxBlock {
            text, x: round1(x0 - self.wx), y: round1(y0 - self.wy), w: round1(bw), h: round1(bh), role: role.to_string(),
        });
    }
}

fn empty_read(is_trusted: bool, reason: &str) -> AxRead {
    AxRead { trusted: is_trusted, reason: reason.into(), title: String::new(), blocks: Vec::new(), secure_hit: false }
}

#[allow(dead_code)]
pub fn read_window(pid: i32, bounds: (f64, f64, f64, f64)) -> AxRead { read_window_for_id(pid, None, bounds, "") }
#[allow(dead_code)]
pub fn read_window_titled(pid: i32, bounds: (f64, f64, f64, f64), expected_title: &str) -> AxRead { read_window_for_id(pid, None, bounds, expected_title) }
/// Reads one app window, preferring exact `_AXUIElementGetWindow` matching over IoU/title fallback.
pub fn read_window_for_id(pid: i32, target_wid: Option<u32>, bounds: (f64, f64, f64, f64), expected_title: &str) -> AxRead {
    read_window_region(pid, target_wid, bounds, expected_title, None, Duration::from_millis(3600), None)
}

/// Single-pass region-clipped AX reader (`Walk.clip = bounds ∩ region_clip`) reporting `secure_hit`.
pub fn read_window_region(
    pid: i32, target_wid: Option<u32>, bounds: (f64, f64, f64, f64), expected_title: &str,
    region_clip: Option<(f64, f64, f64, f64)>, budget: Duration, cancel: Option<Arc<AtomicBool>>,
) -> AxRead {
    if !trusted() { return empty_read(false, "accessibility_not_trusted"); }
    if cancel.as_ref().is_some_and(|c| c.load(Ordering::Relaxed)) { return empty_read(true, "cancelled"); }
    let (wx, wy, ww, wh) = bounds;
    if pid <= 0 || ![wx, wy, ww, wh].iter().all(|v| v.is_finite()) || ww <= 0.0 || wh <= 0.0 {
        return empty_read(true, "ax_app_unavailable");
    }
    let initial_clip = match region_clip {
        Some(reg) => match intersect_clip(bounds, reg) { Some(c) => c, None => return empty_read(true, "empty_clip") },
        None => bounds,
    };
    unsafe {
        let app = AXUIElementCreateApplication(pid);
        if app.is_null() { return empty_read(true, "ax_app_unavailable"); }
        let _ = AXUIElementSetMessagingTimeout(app, if region_clip.is_some() { 0.35 } else { 0.75 });
        let (keys, expected) = (Keys::cached(), expected_title.trim());
        let score_win = |el: AXEl| -> Option<(f64, bool)> {
            if attr_bool(el, keys.minimized) == Some(true) { return None; }
            let (x, y, w, h) = frame_of(el, keys)?;
            let inter = ((x + w).min(wx + ww) - x.max(wx)).max(0.0) * ((y + h).min(wy + wh) - y.max(wy)).max(0.0);
            if inter <= 0.0 { return None; }
            let score = inter / (w * h + ww * wh - inter).max(1.0);
            if score < MIN_IOU { return None; }
            let title_hit = !expected.is_empty() && attr_str(el, keys.title).is_some_and(|t| t.trim() == expected);
            Some((score, title_hit))
        };
        let (mut exact_win, mut best): (Option<AXEl>, Option<(AXEl, f64, bool)>) = (None, None);
        if let Some(arr) = attr_copy(app, keys.windows) {
            if CFGetTypeID(arr) == CFArrayGetTypeID() {
                for i in 0..CFArrayGetCount(arr).clamp(0, 64) {
                    let win = CFArrayGetValueAtIndex(arr, i);
                    if win.is_null() { continue; }
                    if target_wid.is_some() && attr_bool(win, keys.minimized) != Some(true) && ax_window_id(win) == target_wid {
                        exact_win = Some(CFRetain(win));
                        break;
                    }
                    let Some((score, title_hit)) = score_win(win) else { continue };
                    let replace = match best {
                        None => true,
                        Some((_, bs, bt)) => score - bs > 0.05 || ((score - bs).abs() <= 0.05 && title_hit && !bt),
                    };
                    if replace {
                        if let Some((old, _, _)) = best { CFRelease(old); }
                        best = Some((CFRetain(win), score, title_hit));
                    }
                }
            }
            CFRelease(arr);
        }
        if exact_win.is_some() { if let Some((old, _, _)) = best.take() { CFRelease(old); } }
        let target = exact_win.or_else(|| best.map(|(w, _, _)| w)).or_else(|| {
            attr_copy(app, keys.focused).and_then(|win| {
                let id_ok = target_wid.is_some() && attr_bool(win, keys.minimized) != Some(true) && ax_window_id(win) == target_wid;
                if id_ok || score_win(win).is_some() { Some(win) } else { CFRelease(win); None }
            })
        });
        let Some(win) = target else { CFRelease(app); return empty_read(true, "ax_window_mismatch"); };
        let title = attr_str(win, keys.title).unwrap_or_default();
        let (total_deadline, reg_rect) = (Instant::now() + budget, region_clip.map(|(x, y, w, h)| LassoRect { x, y, w, h }));
        let mut walk = Walk::new(keys, bounds, initial_clip, reg_rect, (Instant::now() + READ_BUDGET).min(total_deadline), cancel.clone());
        walk.children(win, 0, false, false);
        let canceled = || cancel.as_ref().is_some_and(|c| c.load(Ordering::Relaxed));
        let needs_manual = walk.saw_empty_web_area || if reg_rect.is_some() { walk.blocks.is_empty() } else { walk.blocks.len() < 4 };
        if needs_manual && !walk.secure_hit && !canceled() && enable_manual_ax(app) && Instant::now() + Duration::from_millis(240) < total_deadline {
            std::thread::sleep(Duration::from_millis(180));
            if !canceled() {
                let mut retry = Walk::new(keys, bounds, initial_clip, reg_rect, (Instant::now() + READ_BUDGET).min(total_deadline), cancel);
                retry.children(win, 0, false, false);
                if retry.blocks.len() >= walk.blocks.len() || retry.secure_hit { walk = retry; }
            }
        }
        CFRelease(win); CFRelease(app);
        AxRead { trusted: true, reason: "ok".into(), title, blocks: walk.blocks, secure_hit: walk.secure_hit }
    }
}

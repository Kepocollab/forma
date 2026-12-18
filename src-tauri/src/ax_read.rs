//! Universal real-window content reading through macOS Accessibility (AXUIElement).
//! Walks any app's AX tree (TextEdit, Finder, Terminal, Chrome, Electron…) and returns
//! visible text blocks with window-relative boxes. Private/secure fields are skipped.
#![cfg(target_os = "macos")]

use crate::ax_ffi::{attr_copy, attr_str, attr_text, frame_of, Keys, AXEl};
use crate::macos_cf::CFRef;
pub use crate::ax_ffi::trusted;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXUIElementCreateApplication(pid: i32) -> CFRef;
    fn AXUIElementSetMessagingTimeout(el: CFRef, timeout: f32) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(cf: CFRef);
    fn CFRetain(cf: CFRef) -> CFRef;
    fn CFArrayGetCount(array: CFRef) -> isize;
    fn CFArrayGetValueAtIndex(array: CFRef, idx: isize) -> CFRef;
    fn CFGetTypeID(cf: CFRef) -> usize;
    fn CFArrayGetTypeID() -> usize;
}

pub struct AxBlock {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub role: String,
}

pub struct AxRead {
    pub trusted: bool,
    pub reason: String,
    pub title: String,
    pub blocks: Vec<AxBlock>,
}

fn clip_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

fn collapse(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn add_part(parts: &mut Vec<String>, raw: Option<String>, role: &str) {
    if let Some(v) = raw {
        let t = collapse(&v);
        if !t.is_empty() && t != role && !parts.contains(&t) {
            parts.push(t);
        }
    }
}

const CONTAINERS: &[&str] = &[
    "AXGroup", "AXRow", "AXCell", "AXList", "AXOutline", "AXTable", "AXScrollArea",
    "AXSplitGroup", "AXWebArea", "AXBrowser", "AXTabGroup", "AXToolbar", "AXColumn",
    "AXLayoutArea", "AXLayoutItem", "AXWindow", "AXApplication", "AXScrollArea",
];
const SKIP_SUBTREE: &[&str] = &["AXMenuBar", "AXMenu", "AXMenuBarItem", "AXScrollBar", "AXSplitter", "AXGrowArea"];

struct Walk<'a> {
    keys: &'a Keys,
    wx: f64,
    wy: f64,
    ww: f64,
    wh: f64,
    blocks: Vec<AxBlock>,
    nodes: usize,
    chars: usize,
}

impl<'a> Walk<'a> {
    unsafe fn children(&mut self, el: AXEl, depth: usize) {
        if depth >= 8 || self.nodes >= 260 || self.blocks.len() >= 60 || self.chars >= 6000 {
            return;
        }
        let Some(arr) = attr_copy(el, self.keys.children) else {
            return;
        };
        if CFGetTypeID(arr) != CFArrayGetTypeID() {
            CFRelease(arr);
            return;
        }
        let count = CFArrayGetCount(arr).clamp(0, 80);
        for i in 0..count {
            let child = CFArrayGetValueAtIndex(arr, i);
            if !child.is_null() {
                self.node(child, depth + 1);
            }
        }
        CFRelease(arr);
    }

    unsafe fn node(&mut self, el: AXEl, depth: usize) {
        if self.nodes >= 260 || self.blocks.len() >= 60 || self.chars >= 6000 {
            return;
        }
        self.nodes += 1;
        let role = attr_str(el, self.keys.role).unwrap_or_default();
        let subrole = attr_str(el, self.keys.subrole).unwrap_or_default();
        if subrole == "AXSecureTextField" || role == "AXSecureTextField" {
            return;
        }
        if SKIP_SUBTREE.iter().any(|r| role == *r) {
            return;
        }
        let container = CONTAINERS.iter().any(|r| role == *r);
        if !container {
            self.emit(el, &role);
        }
        self.children(el, depth);
    }

    unsafe fn emit(&mut self, el: AXEl, role: &str) {
        let Some((fx, fy, fw, fh)) = frame_of(el, self.keys) else {
            return;
        };
        let rx = fx - self.wx;
        let ry = fy - self.wy;
        let x0 = rx.max(0.0);
        let y0 = ry.max(0.0);
        let x1 = (rx + fw).min(self.ww);
        let y1 = (ry + fh).min(self.wh);
        if x1 - x0 < 4.0 || y1 - y0 < 4.0 {
            return;
        }
        let raw_value = attr_text(el, self.keys.value);
        let multiline: Vec<String> = if role == "AXTextArea" {
            raw_value
                .as_deref()
                .unwrap_or("")
                .lines()
                .map(collapse)
                .filter(|l| !l.is_empty())
                .take(24)
                .collect()
        } else {
            Vec::new()
        };
        let mut parts: Vec<String> = Vec::new();
        add_part(&mut parts, raw_value, role);
        add_part(&mut parts, attr_str(el, self.keys.title), role);
        add_part(&mut parts, attr_str(el, self.keys.desc), role);
        if parts.is_empty() {
            add_part(&mut parts, attr_str(el, self.keys.placeholder), role);
        }
        if parts.is_empty() {
            return;
        }
        if role == "AXStaticText" || role == "AXHeading" || role == "AXLink" {
            parts.truncate(1);
        }
        let text = clip_chars(&parts.join(" · "), 200);
        if text.is_empty() {
            return;
        }
        // A document text area can hold several lines: split them so pins land on each line.
        if role == "AXTextArea" && multiline.len() > 1 {
            let line_h = 18.0;
            for (i, line) in multiline.iter().enumerate() {
                let ly = ry + 6.0 + i as f64 * line_h;
                if ly + 4.0 > self.wh || self.blocks.len() >= 60 || self.chars + line.len() > 6000 {
                    break;
                }
                let t = clip_chars(line, 200);
                self.chars += t.len();
                self.blocks.push(AxBlock {
                    text: t,
                    x: (x0 * 10.0).round() / 10.0,
                    y: (ly * 10.0).round() / 10.0,
                    w: ((x1 - x0).max(40.0) * 10.0).round() / 10.0,
                    h: 16.0,
                    role: role.to_string(),
                });
            }
            return;
        }
        if self.chars + text.len() > 6000 {
            return;
        }
        self.chars += text.len();
        self.blocks.push(AxBlock {
            text,
            x: (x0 * 10.0).round() / 10.0,
            y: (y0 * 10.0).round() / 10.0,
            w: ((x1 - x0) * 10.0).round() / 10.0,
            h: ((y1 - y0) * 10.0).round() / 10.0,
            role: role.to_string(),
        });
    }
}



/// Reads one app window (`bounds` in screen points, top-left origin like CGWindowList).
pub fn read_window(pid: i32, bounds: (f64, f64, f64, f64)) -> AxRead {
    unsafe {
        if !trusted() {
            return AxRead { trusted: false, reason: "accessibility_not_trusted".into(), title: String::new(), blocks: Vec::new() };
        }
        let app = AXUIElementCreateApplication(pid);
        if app.is_null() {
            return AxRead { trusted: true, reason: "ax_app_unavailable".into(), title: String::new(), blocks: Vec::new() };
        }
        let _ = AXUIElementSetMessagingTimeout(app, 0.35);
        let keys = Keys::new();
        let (wx, wy, ww, wh) = bounds;
        let mut best: Option<AXEl> = None;
        let mut best_area = 0.0_f64;
        if let Some(arr) = attr_copy(app, keys.windows) {
            if CFGetTypeID(arr) == CFArrayGetTypeID() {
                for i in 0..CFArrayGetCount(arr).clamp(0, 64) {
                    let win = CFArrayGetValueAtIndex(arr, i);
                    if win.is_null() {
                        continue;
                    }
                    let Some((x, y, w, h)) = frame_of(win, &keys) else { continue };
                    let ix = (x + w).min(wx + ww) - x.max(wx);
                    let iy = (y + h).min(wy + wh) - y.max(wy);
                    let area = ix.max(0.0) * iy.max(0.0);
                    if area > best_area {
                        if let Some(old) = best {
                            CFRelease(old);
                        }
                        best = Some(CFRetain(win));
                        best_area = area;
                    }
                }
            }
            CFRelease(arr);
        }
        let target = match best {
            Some(win) => Some(win),
            None => attr_copy(app, keys.focused),
        };
        let Some(win) = target else {
            keys.free();
            CFRelease(app);
            return AxRead { trusted: true, reason: "ax_window_not_found".into(), title: String::new(), blocks: Vec::new() };
        };
        let title = attr_str(win, keys.title).unwrap_or_default();
        let mut walk = Walk { keys: &keys, wx, wy, ww, wh, blocks: Vec::new(), nodes: 0, chars: 0 };
        walk.children(win, 0);
        CFRelease(win);
        keys.free();
        CFRelease(app);
        AxRead { trusted: true, reason: "ok".into(), title, blocks: walk.blocks }
    }
}

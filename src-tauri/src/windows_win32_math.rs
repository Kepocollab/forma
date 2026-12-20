//! Pure cross-platform Win32 window math, filtering, clipping, and text-block capping helpers.
//! Compiled on all OSes so macOS/Linux `cargo test` verifies Win32 window-linking logic directly.
#![cfg_attr(not(target_os = "windows"), allow(dead_code))]

use crate::input::Viewport;

pub const MAX_BLOCKS: usize = 60;
pub const MAX_CHARS: usize = 6000;
pub const MAX_BLOCK_CHARS: usize = 400;
pub const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
pub const ES_PASSWORD: u32 = 0x0020;

const SHELL_CLASSES: &[&str] = &["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VisibleBox {
    pub phys_l: f64, pub phys_t: f64, pub phys_r: f64, pub phys_b: f64,
    pub css_w: f64, pub css_h: f64, pub scale: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TextBlock {
    pub id: String, pub text: String, pub x: f64, pub y: f64, pub w: f64, pub h: f64, pub role: String,
}

pub fn round1(v: f64) -> f64 { (v * 10.0).round() / 10.0 }

pub fn viewport_valid(v: Viewport) -> bool {
    [v.x, v.y, v.w, v.h, v.scale].iter().all(|n| n.is_finite()) && v.scale > 0.0 && v.w > 0.0 && v.h > 0.0
}

/// Checks whether a physical cursor coordinate falls inside a monitor's physical rectangle.
pub fn point_in_physical_rect(cx: f64, cy: f64, x: i32, y: i32, w: u32, h: u32) -> bool {
    if !cx.is_finite() || !cy.is_finite() || w == 0 || h == 0 { return false; }
    let (px, py) = (x as f64, y as f64);
    cx >= px && cx < px + w as f64 && cy >= py && cy < py + h as f64
}

/// Converts a Win32 physical `[left, top, right, bottom]` rect into scaled `[x, y, w, h]`
/// suitable for `real_track::clip_to_overlay`.
pub fn phys_rect_to_scaled(rect: [i32; 4], scale: f64) -> Option<[f64; 4]> {
    if !scale.is_finite() || scale <= 0.0 { return None; }
    let (l, t, r, b) = (rect[0] as f64, rect[1] as f64, rect[2] as f64, rect[3] as f64);
    let (w, h) = (r - l, b - t);
    if w <= 0.0 || h <= 0.0 { return None; }
    Some([l / scale, t / scale, w / scale, h / scale])
}

/// Projects a Win32 physical `[left, top, right, bottom]` rect into overlay CSS coordinates,
/// matching macOS `windows.rs` size/thin-chrome filtering and linked-window retention rules.
pub fn project_window_rect(rect: [i32; 4], v: Viewport, title: &str, is_linked: bool) -> Option<[f64; 4]> {
    if !viewport_valid(v) { return None; }
    let (rel_x, rel_y) = ((rect[0] as f64 - v.x) / v.scale, (rect[1] as f64 - v.y) / v.scale);
    let (raw_w, raw_h) = ((rect[2] as f64 - rect[0] as f64) / v.scale, (rect[3] as f64 - rect[1] as f64) / v.scale);
    if raw_w < 80.0 || raw_h < 60.0 { return None; }
    let (vw, vh) = (v.w / v.scale, v.h / v.scale);
    let (left, top) = (rel_x.max(0.0), rel_y.max(0.0));
    let (cw, ch) = ((rel_x + raw_w).min(vw) - left, (rel_y + raw_h).min(vh) - top);
    let thin_chrome = title.trim().is_empty() && ch < 160.0 && cw > ch * 4.0;
    if !is_linked && (cw < 120.0 || ch < 130.0 || thin_chrome) { return None; }
    if is_linked && (cw < 40.0 || ch < 40.0) { return None; }
    Some([round1(left), round1(top), round1(cw), round1(ch)])
}

/// Filters out own-process, invisible, minimized, cloaked, desktop-shell, and untitled tool windows.
#[allow(clippy::too_many_arguments)]
pub fn should_skip_top_window(
    pid: u32, own_pid: u32, visible: bool, iconic: bool, cloaked: u32,
    ex_style: u32, title: &str, class_name: &str, is_linked: bool,
) -> bool {
    if pid == 0 || pid == own_pid || !visible || iconic || cloaked != 0 || SHELL_CLASSES.contains(&class_name) {
        return true;
    }
    !is_linked && (ex_style & WS_EX_TOOLWINDOW) != 0 && title.trim().is_empty()
}

/// Returns true for Win32 `Edit` / `RichEdit*` controls carrying `ES_PASSWORD` (`0x0020`).
pub fn is_password_control(class_name: &str, style: u32) -> bool {
    if (style & ES_PASSWORD) == 0 { return false; }
    let c = class_name.trim();
    c.eq_ignore_ascii_case("Edit") || c.to_ascii_lowercase().contains("richedit")
}

/// Extracts the executable stem without `.exe` from a Windows process image path.
pub fn process_stem(image_path: &str) -> String {
    let file = image_path.trim().rsplit(['\\', '/']).find(|seg| !seg.is_empty()).unwrap_or("");
    let stem = if file.len() >= 4 && file.as_bytes()[file.len() - 4..].eq_ignore_ascii_case(b".exe") {
        &file[..file.len() - 4]
    } else {
        file
    };
    stem.trim().to_string()
}

/// Computes the visible physical intersection of a window with the overlay viewport.
pub fn visible_window_box(win_rect: [i32; 4], v: Viewport) -> Option<VisibleBox> {
    if !viewport_valid(v) { return None; }
    let (phys_l, phys_t) = ((win_rect[0] as f64).max(v.x), (win_rect[1] as f64).max(v.y));
    let (phys_r, phys_b) = ((win_rect[2] as f64).min(v.x + v.w), (win_rect[3] as f64).min(v.y + v.h));
    let (css_w, css_h) = ((phys_r - phys_l) / v.scale, (phys_b - phys_t) / v.scale);
    if css_w < 4.0 || css_h < 4.0 { return None; }
    Some(VisibleBox { phys_l, phys_t, phys_r, phys_b, css_w, css_h, scale: v.scale })
}

/// Clips a child control's physical rect to the parent window's visible overlay box (CSS px).
pub fn clip_child_rect(vis: VisibleBox, child: [i32; 4]) -> Option<[f64; 4]> {
    let (x0, y0) = (((child[0] as f64).max(vis.phys_l) - vis.phys_l) / vis.scale, ((child[1] as f64).max(vis.phys_t) - vis.phys_t) / vis.scale);
    let (x1, y1) = (((child[2] as f64).min(vis.phys_r) - vis.phys_l) / vis.scale, ((child[3] as f64).min(vis.phys_b) - vis.phys_t) / vis.scale);
    let (w, h) = (x1 - x0, y1 - y0);
    if w < 4.0 || h < 4.0 { return None; }
    Some([round1(x0), round1(y0), round1(w), round1(h)])
}

fn collapse_ws(s: &str) -> String { s.split_whitespace().collect::<Vec<_>>().join(" ") }

fn clip_chars(s: &str, max: usize) -> String {
    if max == 0 { return String::new(); }
    if s.chars().count() <= max { return s.to_string(); }
    if max == 1 { return s.chars().take(1).collect(); }
    let mut out: String = s.chars().take(max - 1).collect();
    out.push('…');
    out
}

#[derive(Default)]
pub struct BlockAccumulator { pub blocks: Vec<TextBlock>, pub chars: usize }

impl BlockAccumulator {
    pub fn is_full(&self) -> bool { self.blocks.len() >= MAX_BLOCKS || self.chars >= MAX_CHARS }

    pub fn push_title(&mut self, title: &str, vis: VisibleBox) {
        let h = 32.0_f64.min(vis.css_h);
        if vis.css_w >= 4.0 && h >= 4.0 {
            self.push_single(title, [0.0, 0.0, round1(vis.css_w), round1(h)], "title");
        }
    }

    pub fn push_text(&mut self, raw: &str, box_css: [f64; 4], role: &str) {
        if self.is_full() { return; }
        let lines: Vec<String> = raw.split('\n').map(collapse_ws).filter(|l| !l.is_empty()).collect();
        if lines.is_empty() { return; }
        if lines.len() == 1 { self.push_single(&lines[0], box_css, role); return; }
        let step = box_css[3] / (lines.len() as f64);
        for (idx, line) in lines.iter().enumerate() {
            if self.is_full() { break; }
            let bh = step.max(4.0).min(box_css[3]);
            let ly = (box_css[1] + step * idx as f64).min(box_css[1] + box_css[3] - bh);
            self.push_single(line, [box_css[0], round1(ly), box_css[2], round1(bh)], role);
        }
    }

    fn push_single(&mut self, raw: &str, box_css: [f64; 4], role: &str) {
        if self.is_full() { return; }
        let clean = collapse_ws(raw);
        if clean.is_empty() || (role != "title" && self.blocks.first().is_some_and(|b| b.role == "title" && b.text == clean)) {
            return;
        }
        let text = clip_chars(&clean, MAX_CHARS.saturating_sub(self.chars).min(MAX_BLOCK_CHARS));
        let count = text.chars().count();
        if count == 0 { return; }
        self.chars += count;
        let id = format!("b{}", self.blocks.len() + 1);
        self.blocks.push(TextBlock { id, text, x: box_css[0], y: box_css[1], w: box_css[2], h: box_css[3], role: role.to_string() });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vp(x: f64, y: f64, w: f64, h: f64, scale: f64) -> Viewport { Viewport { x, y, w, h, scale } }

    #[test]
    fn projects_and_clips_windows_across_dpi_and_negative_monitors() {
        let v = vp(-1920.0, 0.0, 1920.0, 1080.0, 1.5);
        assert_eq!(project_window_rect([-1770, 150, -870, 750], v, "Notes", false), Some([100.0, 100.0, 600.0, 400.0]));
        assert_eq!(project_window_rect([-2070, 0, -1470, 450], v, "Notes", false), Some([0.0, 0.0, 300.0, 300.0]));
        assert_eq!(project_window_rect([-2220, 0, -1800, 450], v, "Notes", false), None);
        assert_eq!(project_window_rect([-2220, 0, -1800, 450], v, "Notes", true), Some([0.0, 0.0, 80.0, 300.0]));
        assert_eq!(project_window_rect([-2400, 0, -1950, 450], v, "Notes", true), None);
        assert_eq!(project_window_rect([-2220, 0, -1875, 450], v, "Notes", true), None);
        assert_eq!(project_window_rect([100, 0, 550, 450], v, "Notes", true), None);
        assert_eq!(project_window_rect([-1770, 1035, -870, 1500], v, "Notes", true), None);
        assert_eq!(project_window_rect([-1800, 0, -600, 150], v, "", false), None);
    }

    #[test]
    fn phys_rect_to_scaled_matches_real_track_clip() {
        let v = vp(2560.0, 0.0, 1920.0, 1080.0, 1.25);
        let raw = phys_rect_to_scaled([2710, 125, 3460, 750], v.scale).unwrap();
        assert_eq!(crate::real_track::clip_to_overlay(raw, v), Some([120.0, 100.0, 600.0, 500.0]));
        assert_eq!(phys_rect_to_scaled([100, 100, 100, 200], 1.0), None);
        assert_eq!(phys_rect_to_scaled([0, 0, 100, 100], 0.0), None);
    }

    #[test]
    fn filters_windows_passwords_monitor_hits_and_process_stems() {
        assert!(should_skip_top_window(42, 42, true, false, 0, 0, "Forma", "Tauri", false));
        assert!(should_skip_top_window(9, 42, false, false, 0, 0, "A", "Notepad", false));
        assert!(should_skip_top_window(9, 42, true, true, 0, 0, "A", "Notepad", false));
        assert!(should_skip_top_window(9, 42, true, false, 2, 0, "A", "ApplicationFrameWindow", false));
        assert!(should_skip_top_window(9, 42, true, false, 0, WS_EX_TOOLWINDOW, "  ", "Tool", false));
        assert!(!should_skip_top_window(9, 42, true, false, 0, WS_EX_TOOLWINDOW, "Palette", "Tool", false));
        assert!(should_skip_top_window(9, 42, true, false, 0, 0, "Program Manager", "Progman", false));
        assert!(!should_skip_top_window(9, 42, true, false, 0, 0, "Doc - Notepad", "Notepad", false));

        assert!(is_password_control("Edit", ES_PASSWORD | 0x5001_0000));
        assert!(is_password_control("RichEditD2DPT", ES_PASSWORD));
        assert!(!is_password_control("Edit", 0x5001_0000));
        assert!(!is_password_control("Button", ES_PASSWORD));

        assert_eq!(process_stem(r"C:\Windows\System32\notepad.exe"), "notepad");
        assert_eq!(process_stem(r"C:\Program Files\App\CHROME.EXE"), "CHROME");
        assert_eq!(process_stem(r"C:\Apps\café€.exe"), "café€");
        assert_eq!(process_stem(r"C:\Apps\a€€"), "a€€");

        assert!(point_in_physical_rect(-1.0, 500.0, -1920, 0, 1920, 1080));
        assert!(!point_in_physical_rect(0.0, 500.0, -1920, 0, 1920, 1080));
        assert!(point_in_physical_rect(0.0, 500.0, 0, 0, 2560, 1440));
    }

    #[test]
    fn enforces_block_and_char_caps_with_clipping() {
        let v = vp(0.0, 0.0, 1500.0, 900.0, 1.5);
        let vis = visible_window_box([-150, 0, 750, 600], v).unwrap();
        assert_eq!((vis.css_w, vis.css_h), (500.0, 400.0));
        assert_eq!(clip_child_rect(vis, [-30, 150, 450, 300]), Some([0.0, 100.0, 300.0, 100.0]));
        assert_eq!(clip_child_rect(vis, [-200, 0, -10, 100]), None);

        let mut acc = BlockAccumulator::default();
        acc.push_title("Budget Notes", vis);
        acc.push_text("Budget Notes", [0.0, 0.0, 200.0, 24.0], "Static");
        assert_eq!(acc.blocks.len(), 1);
        for i in 0..80 {
            acc.push_text(&format!("Line {i} {}", "x".repeat(120)), [10.0, 40.0, 400.0, 20.0], "Edit");
        }
        assert!(acc.blocks.len() <= MAX_BLOCKS);
        assert!(acc.chars <= MAX_CHARS);
        assert_eq!(acc.blocks.iter().map(|b| b.text.chars().count()).sum::<usize>(), acc.chars);
    }
}

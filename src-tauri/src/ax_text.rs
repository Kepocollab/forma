//! Exact visible-line geometry reader for macOS `AXTextArea` elements.
//! Path A uses OS visual-line ranges (`AXVisibleCharacterRange` -> `AXLineForIndex` /
//! `AXRangeForLine` -> `AXStringForRange` -> `AXBoundsForRange`), binary-searching past lines
//! above `clip.1` so bottom-of-Terminal regions are never starved by the 40-line cap.
//! Path B falls back to `\n` UTF-16 ranges + `AXBoundsForRange`. Path C splits tail visible lines
//! so giant Terminal scrollbacks are never truncated to the first 200 characters.
#![cfg(target_os = "macos")]

use super::{clip_chars, clip_visible_and_match, collapse, AxBlock};
use crate::ax_ffi::{attr_range, ax_bounds_for_range, ax_line_for_index, ax_range_for_line, ax_string_for_range, AXEl, Keys};
use crate::lasso::LassoRect;
use crate::macos_cf::{CFRange, MAX_CF_CHARS};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

fn is_canceled(cancel: Option<&AtomicBool>) -> bool { cancel.is_some_and(|c| c.load(Ordering::Relaxed)) }

const MAX_AREA_LINES: usize = 40;
const MAX_LINE_HEIGHT: f64 = 120.0;
const MAX_CONSECUTIVE_MISSES: usize = 3;
const MAX_SCAN_LINES: isize = 600;
const PROBE_OFFSETS: &[isize] = &[0, 1, -1, 2, -2, 3, -3, 4, -4];

pub(crate) enum TextAreaOutcome { Measured(Vec<AxBlock>), NoGeometry }

fn round1(v: f64) -> f64 { (v * 10.0).round() / 10.0 }

fn push_clipped(
    out: &mut Vec<AxBlock>, chars: &mut usize, raw_text: &str, rect: (f64, f64, f64, f64),
    origin: (f64, f64), view_clip: (f64, f64, f64, f64), region_clip: Option<LassoRect>, max_chars: usize,
) -> bool {
    let Some((x0, y0, bw, bh)) = clip_visible_and_match(rect, view_clip, region_clip) else { return false };
    let text = clip_chars(raw_text, 200);
    let count = text.chars().count();
    if count == 0 || *chars + count > max_chars { return false; }
    *chars += count;
    out.push(AxBlock {
        text, x: round1(x0 - origin.0), y: round1(y0 - origin.1),
        w: round1(bw), h: round1(bh), role: "AXTextArea".to_string(),
    });
    true
}

unsafe fn line_bounds_probe(el: AXEl, keys: &Keys, line: isize, vis: CFRange, vis_end: isize) -> Option<(f64, f64, f64, f64)> {
    let r = ax_range_for_line(el, keys, line)?;
    if r.length <= 0 { return None; }
    let loc = r.location.max(vis.location);
    let end = r.location.saturating_add(r.length).min(vis_end);
    if end <= loc { return None; }
    // Probe up to 2 UTF-16 code units first so non-BMP emoji at line start are never split mid-surrogate pair.
    let probe_len = (end - loc).min(2);
    ax_bounds_for_range(el, keys, CFRange { location: loc, length: probe_len })
        .or_else(|| (probe_len > 1).then(|| ax_bounds_for_range(el, keys, CFRange { location: loc, length: 1 })).flatten())
}

unsafe fn find_start_line(
    el: AXEl, keys: &Keys, first: isize, last: isize, clip_top: f64, vis: CFRange, vis_end: isize,
    deadline: Instant, cancel: Option<&AtomicBool>,
) -> isize {
    if last - first <= 48 { return first; }
    let (mut lo, mut hi) = (first, last);
    for _ in 0..16 {
        if lo >= hi || Instant::now() >= deadline || is_canceled(cancel) { break; }
        let mid = lo + (hi - lo) / 2;
        let hit = PROBE_OFFSETS.iter().find_map(|&d| {
            let p = mid + d;
            (p >= lo && p <= hi).then(|| line_bounds_probe(el, keys, p, vis, vis_end).map(|r| (p, r.1, r.3))).flatten()
        });
        let Some((p, fy, fh)) = hit else { break; };
        if fy + fh <= clip_top {
            let next_lo = p + 1;
            if next_lo <= lo { break; }
            lo = next_lo;
        } else {
            if p >= hi { break; }
            hi = p;
        }
    }
    lo.saturating_sub(2).max(first)
}

unsafe fn by_visual_lines(
    el: AXEl, keys: &Keys, vis: CFRange, vis_end: isize, origin: (f64, f64),
    view_clip: (f64, f64, f64, f64), search_clip: (f64, f64, f64, f64), region_clip: Option<LassoRect>,
    line_cap: usize, max_chars: usize, deadline: Instant, cancel: Option<&AtomicBool>,
) -> TextAreaOutcome {
    let (Some(first), Some(last)) = (ax_line_for_index(el, keys, vis.location), ax_line_for_index(el, keys, vis_end - 1)) else {
        return TextAreaOutcome::NoGeometry;
    };
    if last < first { return TextAreaOutcome::NoGeometry; }
    let start = find_start_line(el, keys, first, last, search_clip.1, vis, vis_end, deadline, cancel);
    let max_scan = start.saturating_add(MAX_SCAN_LINES).min(last);
    let (mut out, mut chars, mut misses, mut saw_bounds) = (Vec::new(), 0usize, 0usize, false);
    for line in start..=max_scan {
        if out.len() >= line_cap || chars >= max_chars || Instant::now() >= deadline || is_canceled(cancel) { break; }
        let Some(r) = ax_range_for_line(el, keys, line) else { continue };
        if r.length <= 0 { continue; }
        let (loc, end) = (r.location.max(vis.location), r.location.saturating_add(r.length).min(vis_end));
        if end <= loc { continue; }
        let Some(raw) = ax_string_for_range(el, keys, CFRange { location: loc, length: end - loc }) else {
            misses += 1;
            if misses >= MAX_CONSECUTIVE_MISSES && !saw_bounds { break; }
            continue;
        };
        let lead = raw.trim_start_matches(|c| c == '\r' || c == '\n');
        let lead_u16 = (raw.len() - lead.len()) as isize;
        let core = lead.trim_end_matches(|c| c == '\r' || c == '\n');
        let measure_len = (core.encode_utf16().count() as isize).min(end - loc - lead_u16);
        if measure_len <= 0 { continue; }
        let text = collapse(core);
        if text.is_empty() { continue; }
        let Some(rect) = ax_bounds_for_range(el, keys, CFRange { location: loc + lead_u16, length: measure_len }) else {
            misses += 1;
            if misses >= MAX_CONSECUTIVE_MISSES && !saw_bounds { break; }
            continue;
        };
        misses = 0;
        saw_bounds = true;
        if rect.1 + rect.3 <= search_clip.1 { continue; }
        if rect.1 >= search_clip.1 + search_clip.3 { break; }
        if rect.3 <= MAX_LINE_HEIGHT { push_clipped(&mut out, &mut chars, &text, rect, origin, view_clip, region_clip, max_chars); }
    }
    if saw_bounds { TextAreaOutcome::Measured(out) } else { TextAreaOutcome::NoGeometry }
}

unsafe fn by_newlines_fallback(
    el: AXEl, keys: &Keys, vis: CFRange, vis_len: isize, origin: (f64, f64),
    view_clip: (f64, f64, f64, f64), search_clip: (f64, f64, f64, f64), region_clip: Option<LassoRect>,
    line_cap: usize, max_chars: usize, deadline: Instant, cancel: Option<&AtomicBool>,
) -> TextAreaOutcome {
    if Instant::now() >= deadline || is_canceled(cancel) { return TextAreaOutcome::NoGeometry; }
    let Some(vis_text) = ax_string_for_range(el, keys, CFRange { location: vis.location, length: vis_len }) else {
        return TextAreaOutcome::NoGeometry;
    };
    let mut lines: Vec<(isize, isize, &str)> = Vec::new();
    let mut offset = 0isize;
    for seg in vis_text.split('\n') {
        let seg_u16 = seg.encode_utf16().count() as isize;
        let core = seg.trim_end_matches('\r');
        let core_u16 = core.encode_utf16().count() as isize;
        if core_u16 > 0 && offset.saturating_add(core_u16) <= vis_len && !core.trim().is_empty() {
            lines.push((offset, core_u16, core));
        }
        offset = offset.saturating_add(seg_u16 + 1);
    }
    if lines.is_empty() { return TextAreaOutcome::NoGeometry; }
    let mut start_idx = 0usize;
    if lines.len() > 48 {
        let (mut lo, mut hi) = (0usize, lines.len() - 1);
        for _ in 0..16 {
            if lo >= hi || Instant::now() >= deadline || is_canceled(cancel) { break; }
            let mid = lo + (hi - lo) / 2;
            let hit = PROBE_OFFSETS.iter().find_map(|&d| {
                let p = mid as isize + d;
                if p < lo as isize || p > hi as isize { return None; }
                let (off, len, core) = lines[p as usize];
                let first_u16 = core.chars().next().map_or(1, |c| c.len_utf16() as isize).min(len);
                ax_bounds_for_range(el, keys, CFRange { location: vis.location + off, length: first_u16 }).map(|r| (p as usize, r.1, r.3))
            });
            let Some((p, fy, fh)) = hit else { break; };
            if fy + fh <= search_clip.1 {
                if p + 1 <= lo { break; }
                lo = p + 1;
            } else {
                if p >= hi { break; }
                hi = p;
            }
        }
        start_idx = lo.saturating_sub(2);
    }
    let (mut out, mut chars, mut misses, mut saw_bounds) = (Vec::new(), 0usize, 0usize, false);
    for &(off, core_u16, core) in lines.iter().skip(start_idx).take(MAX_SCAN_LINES as usize) {
        if out.len() >= line_cap || chars >= max_chars || Instant::now() >= deadline || is_canceled(cancel) { break; }
        let text = collapse(core);
        if text.is_empty() { continue; }
        match ax_bounds_for_range(el, keys, CFRange { location: vis.location + off, length: core_u16 }) {
            Some(rect) => {
                misses = 0;
                saw_bounds = true;
                if rect.1 + rect.3 <= search_clip.1 { continue; }
                if rect.1 >= search_clip.1 + search_clip.3 { break; }
                if rect.3 <= search_clip.3 + 24.0 {
                    push_clipped(&mut out, &mut chars, &text, rect, origin, view_clip, region_clip, max_chars);
                }
            }
            None => {
                misses += 1;
                if misses >= MAX_CONSECUTIVE_MISSES && !saw_bounds { break; }
            }
        }
    }
    if saw_bounds { TextAreaOutcome::Measured(out) } else { TextAreaOutcome::NoGeometry }
}

/// Splits the tail non-empty lines of a visible/scrollback buffer so giant Terminal `AXTextArea`
/// elements never degrade to the first 200 characters of ancient scrollback.
pub(crate) fn fallback_text_area_tail(
    raw: Option<String>, area_vis: (f64, f64, f64, f64), origin: (f64, f64), max_blocks: usize, max_chars: usize,
) -> Option<Vec<AxBlock>> {
    let text = raw?;
    let cap = max_blocks.min(MAX_AREA_LINES);
    if cap == 0 || max_chars == 0 || area_vis.2 < 4.0 || area_vis.3 < 4.0 { return None; }
    let mut picked: Vec<String> = Vec::new();
    let mut chars = 0usize;
    for line in text.lines().rev() {
        if picked.len() >= cap { break; }
        let clean = collapse(line);
        if clean.is_empty() { continue; }
        let clipped = clip_chars(&clean, 200);
        let len = clipped.chars().count();
        if len == 0 || chars + len > max_chars { break; }
        chars += len;
        picked.push(clipped);
    }
    if picked.is_empty() { return None; }
    picked.reverse();
    let count = picked.len();
    let (bx, base_y, bw, total_h) = (round1(area_vis.0 - origin.0), area_vis.1 - origin.1, round1(area_vis.2), area_vis.3);
    if count == 1 {
        return Some(vec![AxBlock {
            text: picked.remove(0), x: bx, y: round1(base_y), w: bw, h: round1(total_h), role: "AXTextArea".to_string(),
        }]);
    }
    let row_h = (total_h / count as f64).clamp(4.0, 28.0);
    let step = (total_h - row_h).max(0.0) / (count - 1) as f64;
    Some(picked.into_iter().enumerate().map(|(i, t)| {
        let y = base_y + step * i as f64;
        let h = row_h.min((base_y + total_h - y).max(4.0));
        AxBlock { text: t, x: bx, y: round1(y), w: bw, h: round1(h), role: "AXTextArea".to_string() }
    }).collect())
}

/// Reads visible lines of an `AXTextArea` with OS-reported glyph rectangles. Only falls back to
/// tail-split visible text when per-line bounds are genuinely unavailable (`NoGeometry`).
pub(crate) unsafe fn read_text_area_lines(
    el: AXEl, keys: &Keys, origin: (f64, f64), view_clip: (f64, f64, f64, f64),
    search_clip: (f64, f64, f64, f64), area_vis: (f64, f64, f64, f64), region_clip: Option<LassoRect>,
    max_blocks: usize, max_chars: usize, deadline: Instant, cancel: Option<&AtomicBool>,
) -> TextAreaOutcome {
    let line_cap = max_blocks.min(MAX_AREA_LINES);
    if line_cap == 0 || max_chars == 0 || Instant::now() >= deadline || is_canceled(cancel) { return TextAreaOutcome::NoGeometry; }
    let Some(vis) = attr_range(el, keys.visible_char_range) else { return TextAreaOutcome::NoGeometry };
    if vis.location < 0 || vis.length <= 0 { return TextAreaOutcome::NoGeometry; }
    let vis_len = vis.length.min(MAX_CF_CHARS);
    let vis_loc = if vis.length > MAX_CF_CHARS { vis.location.saturating_add(vis.length - vis_len) } else { vis.location };
    let vis_win = CFRange { location: vis_loc, length: vis_len };
    let vis_end = vis_loc.saturating_add(vis_len);
    if let TextAreaOutcome::Measured(lines) = by_visual_lines(el, keys, vis_win, vis_end, origin, view_clip, search_clip, region_clip, line_cap, max_chars, deadline, cancel) {
        return TextAreaOutcome::Measured(lines);
    }
    if let TextAreaOutcome::Measured(lines) = by_newlines_fallback(el, keys, vis_win, vis_len, origin, view_clip, search_clip, region_clip, line_cap, max_chars, deadline, cancel) {
        return TextAreaOutcome::Measured(lines);
    }
    if Instant::now() >= deadline || is_canceled(cancel) || clip_visible_and_match(area_vis, view_clip, region_clip).is_none() {
        return TextAreaOutcome::NoGeometry;
    }
    match fallback_text_area_tail(ax_string_for_range(el, keys, vis_win), area_vis, origin, line_cap, max_chars) {
        Some(lines) => TextAreaOutcome::Measured(lines),
        None => TextAreaOutcome::NoGeometry,
    }
}

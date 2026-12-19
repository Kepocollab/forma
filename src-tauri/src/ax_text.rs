//! Exact visible-line geometry reader for macOS `AXTextArea` elements.
//! Path A uses OS visual-line ranges (`AXVisibleCharacterRange` -> `AXLineForIndex` /
//! `AXRangeForLine` -> `AXStringForRange` -> `AXBoundsForRange`), handling soft wraps,
//! blank lines, custom fonts, container insets, and scrolling with zero hardcoded estimates.
//! Path B falls back to non-stripped `\n` UTF-16 ranges + `AXBoundsForRange` for engines
//! lacking line APIs (Chromium/Electron/WebKit). Returning `None` triggers Path C (the
//! real clipped `AXTextArea` frame).
#![cfg(target_os = "macos")]

use super::{clip_chars, collapse, AxBlock};
use crate::ax_ffi::{attr_range, ax_bounds_for_range, ax_line_for_index, ax_range_for_line, ax_string_for_range, AXEl, Keys};
use crate::macos_cf::{CFRange, MAX_CF_CHARS};
use std::time::Instant;

const MAX_AREA_LINES: usize = 40;
const MAX_LINE_HEIGHT: f64 = 120.0;
const MAX_CONSECUTIVE_MISSES: usize = 3;

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn push_clipped(
    out: &mut Vec<AxBlock>,
    chars: &mut usize,
    raw_text: &str,
    rect: (f64, f64, f64, f64),
    origin: (f64, f64),
    clip: (f64, f64, f64, f64),
    max_chars: usize,
) -> bool {
    let (fx, fy, fw, fh) = rect;
    let (cx, cy, cw, ch) = clip;
    let x0 = fx.max(cx);
    let y0 = fy.max(cy);
    let x1 = (fx + fw).min(cx + cw);
    let y1 = (fy + fh).min(cy + ch);
    if x1 - x0 < 4.0 || y1 - y0 < 4.0 {
        return false;
    }
    let text = clip_chars(raw_text, 200);
    let count = text.chars().count();
    if count == 0 || *chars + count > max_chars {
        return false;
    }
    *chars += count;
    out.push(AxBlock {
        text,
        x: round1(x0 - origin.0),
        y: round1(y0 - origin.1),
        w: round1(x1 - x0),
        h: round1(y1 - y0),
        role: "AXTextArea".to_string(),
    });
    true
}

unsafe fn by_visual_lines(
    el: AXEl,
    keys: &Keys,
    vis: CFRange,
    vis_end: isize,
    origin: (f64, f64),
    clip: (f64, f64, f64, f64),
    line_cap: usize,
    max_chars: usize,
    deadline: Instant,
) -> Option<Vec<AxBlock>> {
    let first = ax_line_for_index(el, keys, vis.location)?;
    let last = ax_line_for_index(el, keys, vis_end - 1)?;
    if last < first {
        return None;
    }
    let max_scan = first.saturating_add((line_cap * 3).max(40) as isize).min(last);
    let mut out = Vec::new();
    let mut chars = 0usize;
    let mut misses = 0usize;
    for line in first..=max_scan {
        if out.len() >= line_cap || chars >= max_chars || Instant::now() >= deadline {
            break;
        }
        let Some(r) = ax_range_for_line(el, keys, line) else { continue };
        if r.length <= 0 {
            continue;
        }
        let loc = r.location.max(vis.location);
        let end = r.location.saturating_add(r.length).min(vis_end);
        if end <= loc {
            continue;
        }
        let Some(raw) = ax_string_for_range(el, keys, CFRange { location: loc, length: end - loc }) else {
            misses += 1;
            if misses >= MAX_CONSECUTIVE_MISSES && out.is_empty() {
                break;
            }
            continue;
        };
        // Strip surrounding CR/LF before measuring: AppKit expands bounds across container for `\n`.
        let lead = raw.trim_start_matches(|c| c == '\r' || c == '\n');
        let lead_u16 = (raw.len() - lead.len()) as isize;
        let core = lead.trim_end_matches(|c| c == '\r' || c == '\n');
        let measure_len = (core.encode_utf16().count() as isize).min(end - loc - lead_u16);
        if measure_len <= 0 {
            continue;
        }
        let text = collapse(core);
        if text.is_empty() {
            continue;
        }
        let Some(rect) = ax_bounds_for_range(el, keys, CFRange { location: loc + lead_u16, length: measure_len }) else {
            misses += 1;
            if misses >= MAX_CONSECUTIVE_MISSES && out.is_empty() {
                break;
            }
            continue;
        };
        misses = 0;
        if rect.3 <= MAX_LINE_HEIGHT {
            push_clipped(&mut out, &mut chars, &text, rect, origin, clip, max_chars);
        }
    }
    (!out.is_empty()).then_some(out)
}

unsafe fn by_newlines_fallback(
    el: AXEl,
    keys: &Keys,
    vis: CFRange,
    vis_len: isize,
    origin: (f64, f64),
    clip: (f64, f64, f64, f64),
    line_cap: usize,
    max_chars: usize,
    deadline: Instant,
) -> Option<Vec<AxBlock>> {
    if Instant::now() >= deadline {
        return None;
    }
    let vis_text = ax_string_for_range(el, keys, CFRange { location: vis.location, length: vis_len })?;
    let mut out = Vec::new();
    let mut chars = 0usize;
    let mut offset: isize = 0;
    let mut misses = 0usize;
    // Preserve empty segments so UTF-16 offsets stay locked to the OS layout engine.
    for seg in vis_text.split('\n') {
        if out.len() >= line_cap || chars >= max_chars || Instant::now() >= deadline {
            break;
        }
        let seg_u16 = seg.encode_utf16().count() as isize;
        let core = seg.trim_end_matches('\r');
        let core_u16 = core.encode_utf16().count() as isize;
        if core_u16 > 0 && offset.saturating_add(core_u16) <= vis_len {
            let text = collapse(core);
            if !text.is_empty() {
                match ax_bounds_for_range(el, keys, CFRange { location: vis.location + offset, length: core_u16 }) {
                    Some(rect) if rect.3 <= clip.3 + 24.0 => {
                        misses = 0;
                        push_clipped(&mut out, &mut chars, &text, rect, origin, clip, max_chars);
                    }
                    None => {
                        misses += 1;
                        if misses >= MAX_CONSECUTIVE_MISSES && out.is_empty() {
                            break;
                        }
                    }
                    _ => {}
                }
            }
        }
        offset = offset.saturating_add(seg_u16 + 1);
    }
    (!out.is_empty()).then_some(out)
}

/// Reads visible lines of an `AXTextArea` with OS-reported glyph rectangles, or `None` to
/// fall back to the element's real clipped bounding box (never fabricated line estimates).
pub unsafe fn read_text_area_lines(
    el: AXEl,
    keys: &Keys,
    origin: (f64, f64),
    clip: (f64, f64, f64, f64),
    max_blocks: usize,
    max_chars: usize,
    deadline: Instant,
) -> Option<Vec<AxBlock>> {
    let line_cap = max_blocks.min(MAX_AREA_LINES);
    if line_cap == 0 || max_chars == 0 || Instant::now() >= deadline {
        return None;
    }
    let vis = attr_range(el, keys.visible_char_range)?;
    if vis.location < 0 || vis.length <= 0 {
        return None;
    }
    let vis_len = vis.length.min(MAX_CF_CHARS);
    let vis_end = vis.location.saturating_add(vis_len);
    by_visual_lines(el, keys, vis, vis_end, origin, clip, line_cap, max_chars, deadline)
        .or_else(|| by_newlines_fallback(el, keys, vis, vis_len, origin, clip, line_cap, max_chars, deadline))
}

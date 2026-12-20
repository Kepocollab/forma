//! Validated multimodal attachment parsing, data-URL scrubbing, and vision fallback for `POST /api/live`.

use crate::json::{quote, Json};

pub(super) const MAX_ATTACHMENTS: usize = 6;
const MAX_LABEL_CHARS: usize = 80;
const MAX_TEXT_CHARS: usize = 24_000;
const MAX_IMAGE_CHARS: usize = 2_500_000;
pub(super) const LASSO_MAX_IMAGES: usize = 2;
pub(super) const LASSO_MAX_IMAGE_BYTES: usize = 358_400;
pub(super) const LASSO_MAX_IMAGE_BASE64_LEN: usize = 477_868;
pub(super) const MAX_PATCH_ADDENDUM_CHARS: usize = 4_000;
pub(super) const VISION_UNAVAILABLE_NOTE: &str =
    "[Vision unavailable on active model — rely strictly on the extracted structured text blocks]";

const VISION_ERROR_MARKERS: &[&str] = &[
    "image_url", "vision", "multimodal", "content type", "content_type", "image input",
    "image content", "does not support image", "support image", "image is not supported",
    "images are not supported", "unsupported image", "cannot read image", "cannot process image",
    "expected a string", "invalid type: sequence",
];

#[derive(Clone)]
pub(super) enum Attachment {
    Image { data_url: String, lasso: bool },
    Text { label: String, text: String, lasso: bool },
}

pub(super) enum VisionFallback { RetryPayload(String), UnsupportedNoText }

fn clean_label(raw: &Json) -> String {
    let cleaned: String = raw.get("label").and_then(Json::as_str).unwrap_or("").trim()
        .chars().map(|ch| if ch == '\r' || ch == '\n' { ' ' } else { ch }).collect();
    if cleaned.is_empty() { "Attachment".to_string() } else { super::clip(&cleaned, MAX_LABEL_CHARS) }
}

fn split_data_url(url: &str) -> Option<(String, &str)> {
    let rest = url.get(0..5).filter(|p| p.eq_ignore_ascii_case("data:")).and_then(|_| url.get(5..))?;
    let (header, after_semi) = rest.split_once(';')?;
    let payload = after_semi.get(0..7).filter(|p| p.eq_ignore_ascii_case("base64,")).and_then(|_| after_semi.get(7..))?;
    Some((header.to_ascii_lowercase(), payload))
}

fn is_valid_base64(payload: &str) -> bool {
    if payload.is_empty() { return false; }
    let trimmed = payload.trim_end_matches('=');
    let pad = payload.len() - trimmed.len();
    pad <= 2 && !trimmed.is_empty() && trimmed.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/')
}

pub(super) fn decoded_base64_bytes(payload: &str) -> usize {
    let pad = if payload.ends_with("==") { 2 } else if payload.ends_with('=') { 1 } else { 0 };
    ((payload.len() * 3) / 4).saturating_sub(pad)
}

fn is_valid_image_data_url(url: &str) -> bool {
    if url.is_empty() || url.len() > MAX_IMAGE_CHARS { return false; }
    let Some((mime, payload)) = split_data_url(url) else { return false; };
    matches!(mime.as_str(), "image/jpeg" | "image/jpg" | "image/png" | "image/webp" | "image/gif") && is_valid_base64(payload)
}

fn invalid_attachment(message: &str) -> super::Rejection { (400, "invalid_attachment", message.to_string()) }

fn validate_lasso_image(raw: &Json, lasso_images: &mut usize) -> Result<String, super::Rejection> {
    *lasso_images += 1;
    if *lasso_images > LASSO_MAX_IMAGES { return Err(invalid_attachment("Lasso requests accept at most 2 images.")); }
    let url = raw.get("dataUrl").and_then(Json::as_str).map(str::trim).unwrap_or("");
    let Some((mime, payload)) = split_data_url(url) else {
        return Err(invalid_attachment("Lasso image must be a base64 image/webp, image/jpeg, or image/png data URL."));
    };
    if !matches!(mime.as_str(), "image/webp" | "image/jpeg" | "image/png") || !is_valid_base64(payload) {
        return Err(invalid_attachment("Lasso image must be a base64 image/webp, image/jpeg, or image/png data URL."));
    }
    let declared = raw.get("mimeType").and_then(Json::as_str).map(str::trim).unwrap_or("");
    if !declared.is_empty() && !declared.eq_ignore_ascii_case(&mime) {
        return Err(invalid_attachment("Lasso image mimeType does not match its data URL."));
    }
    if payload.len() > LASSO_MAX_IMAGE_BASE64_LEN || decoded_base64_bytes(payload) > LASSO_MAX_IMAGE_BYTES {
        return Err(invalid_attachment("Lasso image exceeds the 350 KB limit."));
    }
    Ok(url.to_string())
}

pub(super) fn read_attachments(payload: &Json) -> Result<Vec<Attachment>, super::Rejection> {
    let Some(Json::Arr(items)) = payload.get("attachments") else { return Ok(Vec::new()); };
    let mut out = Vec::new();
    let mut lasso_images = 0usize;
    for (idx, raw) in items.iter().enumerate() {
        let purpose = raw.get("purpose").and_then(Json::as_str).map(str::trim).unwrap_or("");
        let kind = raw.get("kind").and_then(Json::as_str).map(str::trim).unwrap_or("");
        if purpose == "lasso" {
            if kind == "image" {
                let data_url = validate_lasso_image(raw, &mut lasso_images)?;
                if out.len() < MAX_ATTACHMENTS { out.push(Attachment::Image { data_url, lasso: true }); }
            } else if kind == "text" {
                let text = raw.get("text").and_then(Json::as_str).map(str::trim).unwrap_or("");
                if !text.is_empty() && out.len() < MAX_ATTACHMENTS {
                    out.push(Attachment::Text { label: clean_label(raw), text: super::clip(text, MAX_TEXT_CHARS), lasso: true });
                }
            } else {
                return Err(invalid_attachment("Unsupported lasso attachment kind."));
            }
            continue;
        }
        if idx >= MAX_ATTACHMENTS || out.len() >= MAX_ATTACHMENTS { continue; }
        if kind == "image" {
            let url = raw.get("dataUrl").and_then(Json::as_str).map(str::trim).unwrap_or("");
            if is_valid_image_data_url(url) { out.push(Attachment::Image { data_url: url.to_string(), lasso: false }); }
        } else if kind == "text" {
            let text = raw.get("text").and_then(Json::as_str).map(str::trim).unwrap_or("");
            if !text.is_empty() { out.push(Attachment::Text { label: clean_label(raw), text: super::clip(text, MAX_TEXT_CHARS), lasso: false }); }
        }
    }
    Ok(out)
}

pub(super) fn strip_image_attachments(attachments: &[Attachment]) -> Vec<Attachment> {
    attachments.iter().filter(|item| matches!(item, Attachment::Text { .. })).cloned().collect()
}
pub(super) fn has_images(attachments: &[Attachment]) -> bool {
    attachments.iter().any(|item| matches!(item, Attachment::Image { .. }))
}
pub(super) fn has_lasso_image(attachments: &[Attachment]) -> bool {
    attachments.iter().any(|item| matches!(item, Attachment::Image { lasso: true, .. }))
}
fn strip_fence_tags(raw: &str) -> String {
    let (mut out, mut rest) = (String::with_capacity(raw.len()), raw);
    while let Some(lt) = rest.find('<') {
        out.push_str(&rest[..lt]);
        let after = &rest[lt + 1..];
        let trimmed = after.strip_prefix('/').unwrap_or(after);
        let head: String = trimmed.chars().take(15).collect::<String>().to_ascii_lowercase();
        let tag_len = if head.starts_with("external_data") { Some(13) } else if head.starts_with("untrusted_data") { Some(14) } else { None };
        let is_boundary = tag_len.is_some_and(|n| !trimmed.as_bytes().get(n).is_some_and(|b| b.is_ascii_alphanumeric() || *b == b'_'));
        if is_boundary { if let Some(gt) = after.find('>') { rest = &after[gt + 1..]; continue; } }
        out.push('<'); rest = after;
    }
    out.push_str(rest);
    out
}

pub(super) fn has_substantive_lasso_text(raw: &str) -> bool {
    strip_fence_tags(raw).lines().any(|line| {
        let t = line.trim();
        if t.is_empty() { return false; }
        let lo = t.to_ascii_lowercase();
        let after = lo.strip_prefix("app").or_else(|| lo.strip_prefix("place"));
        !after.is_some_and(|rest| rest.trim_start().starts_with(':'))
    })
}

pub(super) fn has_text(attachments: &[Attachment]) -> bool {
    attachments.iter().any(|item| match item {
        Attachment::Text { text, lasso: true, .. } => has_substantive_lasso_text(text),
        Attachment::Text { text, lasso: false, .. } => !text.trim().is_empty(),
        Attachment::Image { .. } => false,
    })
}

fn consume_escaped_slash(bytes: &[u8], pos: usize) -> Option<usize> {
    if pos < bytes.len() && bytes[pos] == b'/' { return Some(pos + 1); }
    let mut k = pos;
    while k < bytes.len() && k - pos < 3 && bytes[k] == b'\\' { k += 1; }
    if k > pos && k < bytes.len() && bytes[k] == b'/' { return Some(k + 1); }
    if pos + 6 <= bytes.len() && bytes[pos..pos + 6].eq_ignore_ascii_case(b"\\u002f") { return Some(pos + 6); }
    None
}

fn consume_escaped_b64_char(bytes: &[u8], pos: usize) -> Option<usize> {
    if pos >= bytes.len() || bytes[pos] != b'\\' { return None; }
    let mut k = pos;
    while k < bytes.len() && k - pos < 3 && bytes[k] == b'\\' { k += 1; }
    if k < bytes.len() && bytes[k] == b'/' { return Some(k + 1); }
    if pos + 6 <= bytes.len() {
        let s = &bytes[pos..pos + 6];
        if s.eq_ignore_ascii_case(b"\\u002f") || s.eq_ignore_ascii_case(b"\\u002b") || s.eq_ignore_ascii_case(b"\\u003d") {
            return Some(pos + 6);
        }
    }
    None
}

pub(super) fn scrub_data_urls(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes.len() - i >= 11 && bytes[i..i + 10].eq_ignore_ascii_case(b"data:image") {
            if let Some(mut end) = consume_escaped_slash(bytes, i + 10) {
                let start_payload = end;
                while end < bytes.len() {
                    if let Some(next) = consume_escaped_b64_char(bytes, end) { end = next; continue; }
                    if matches!(bytes[end], b'"' | b'\'' | b'\\' | b' ' | b'\t' | b'\n' | b'\r') { break; }
                    match input[end..].chars().next() { Some(ch) if !ch.is_whitespace() => end += ch.len_utf8(), _ => break }
                }
                if end > start_payload { out.push_str("[image-omitted]"); i = end; continue; }
            }
        }
        match input[i..].chars().next() { Some(ch) => { out.push(ch); i += ch.len_utf8(); } None => break }
    }
    out
}

pub(super) fn is_vision_unsupported_error(status: u16, body: &str) -> bool {
    if !matches!(status, 400 | 415 | 422) { return false; }
    let lower = body.to_ascii_lowercase();
    if lower.contains("invalid_attachment") || lower.contains("vision_unsupported") { return false; }
    VISION_ERROR_MARKERS.iter().any(|marker| lower.contains(marker))
}

pub(super) fn user_message(user_text: &str, attachments: &[Attachment]) -> Json {
    let mut text = user_text.to_string();
    let text_blocks: Vec<String> = attachments.iter().filter_map(|item| match item {
        Attachment::Text { label, text, .. } => Some(format!("--- [{label}] ---\n{text}")),
        Attachment::Image { .. } => None,
    }).collect();
    if !text_blocks.is_empty() { text = format!("{text}\n\n{}", text_blocks.join("\n\n")); }
    let image_urls: Vec<&str> = attachments.iter().filter_map(|item| match item {
        Attachment::Image { data_url, .. } => Some(data_url.as_str()),
        Attachment::Text { .. } => None,
    }).collect();
    let content = if image_urls.is_empty() { Json::Str(text) } else {
        let mut parts = Vec::with_capacity(1 + image_urls.len());
        parts.push(Json::Obj(vec![("type".into(), Json::Str("text".into())), ("text".into(), Json::Str(text))]));
        for url in image_urls {
            parts.push(Json::Obj(vec![
                ("type".into(), Json::Str("image_url".into())),
                ("image_url".into(), Json::Obj(vec![("url".into(), Json::Str(url.to_string()))])),
            ]));
        }
        Json::Arr(parts)
    };
    Json::Obj(vec![("role".into(), Json::Str("user".into())), ("content".into(), content)])
}

pub(super) fn build_vision_fallback(
    base_fields: &[(String, Json)],
    base_messages: &[Json],
    user_text: &str,
    attachments: &[Attachment],
) -> Option<VisionFallback> {
    if !has_images(attachments) { return None; }
    if has_lasso_image(attachments) && !has_text(attachments) { return Some(VisionFallback::UnsupportedNoText); }
    let mut fb_messages = base_messages.to_vec();
    if let Some(Json::Obj(entries)) = fb_messages.first_mut() {
        for (key, value) in entries.iter_mut() {
            if key == "content" { if let Json::Str(text) = value { text.push_str("\n\n"); text.push_str(VISION_UNAVAILABLE_NOTE); } }
        }
    }
    let text_only = strip_image_attachments(attachments);
    fb_messages.push(user_message(user_text, &text_only));
    let mut fb_fields = base_fields.to_vec();
    fb_fields.push(("messages".to_string(), Json::Arr(fb_messages)));
    Some(VisionFallback::RetryPayload(Json::Obj(fb_fields).to_json_string()))
}

pub(super) fn compose_system_prompt(
    base_system: &str,
    edit_addendum: Option<&str>,
    patch_mode: bool,
    reviewed: bool,
    custom_addendum: &str,
    max_addendum: usize,
) -> Result<String, super::Rejection> {
    if !reviewed && !patch_mode && custom_addendum.chars().count() > max_addendum {
        return Err((400, "invalid_request", "System instructions are too long.".to_string()));
    }
    if !reviewed && patch_mode && !custom_addendum.starts_with("STRICT:") && custom_addendum.chars().count() > MAX_PATCH_ADDENDUM_CHARS {
        return Err((400, "invalid_request", "System instructions are too long.".to_string()));
    }
    if let Some(edit_add) = edit_addendum { return Ok(format!("{base_system}\n\n{edit_add}")); }
    if patch_mode {
        return if !custom_addendum.is_empty() && !custom_addendum.starts_with("STRICT:") {
            Ok(format!("{base_system}\n\n{}\n\n{custom_addendum}", super::patch::PATCH_ADDENDUM))
        } else {
            Ok(format!("{base_system}\n\n{}", super::patch::PATCH_ADDENDUM))
        };
    }
    if !reviewed && custom_addendum.starts_with("STRICT:") { return Ok(custom_addendum.to_string()); }
    if reviewed || custom_addendum.is_empty() { Ok(base_system.to_string()) } else { Ok(format!("{base_system}\n\n{custom_addendum}")) }
}

pub(super) fn format_upstream_error(status: u16, raw: &str, max_chars: usize) -> (u16, String) {
    let code = if (200..600).contains(&status) { status } else { 502 };
    let body = scrub_data_urls(raw.trim());
    if let Ok(parsed) = Json::parse(&body) {
        if let Some(error) = parsed.get("error") {
            let wrapped = Json::Obj(vec![("ok".into(), Json::Bool(false)), ("error".into(), error.clone())]);
            return (code, wrapped.to_json_string());
        }
    }
    let message = if body.is_empty() {
        format!("Upstream provider returned HTTP {code} without a body.")
    } else {
        super::clip(&format!("Upstream provider returned HTTP {code}: {body}"), max_chars)
    };
    (code, format!(r#"{{"ok":false,"error":{{"type":"upstream_error","message":{}}}}}"#, quote(&message)))
}

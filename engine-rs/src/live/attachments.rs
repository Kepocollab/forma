//! Validated multimodal attachment parsing for `POST /api/live` (mirrors `api/live.ts`).

use crate::json::Json;

pub(super) const MAX_ATTACHMENTS: usize = 6;
const MAX_LABEL_CHARS: usize = 80;
const MAX_TEXT_CHARS: usize = 24_000;
const MAX_IMAGE_CHARS: usize = 2_500_000;

pub(super) enum Attachment {
    Image { data_url: String },
    Text { label: String, text: String },
}

fn clean_label(raw: &Json) -> String {
    let cleaned: String = raw
        .get("label")
        .and_then(Json::as_str)
        .unwrap_or("")
        .trim()
        .chars()
        .map(|ch| if ch == '\r' || ch == '\n' { ' ' } else { ch })
        .collect();
    if cleaned.is_empty() {
        "Attachment".to_string()
    } else {
        super::clip(&cleaned, MAX_LABEL_CHARS)
    }
}

fn is_valid_image_data_url(url: &str) -> bool {
    if url.is_empty() || url.len() > MAX_IMAGE_CHARS {
        return false;
    }
    let Some(rest) = url.get(0..5).filter(|p| p.eq_ignore_ascii_case("data:")).and_then(|_| url.get(5..)) else {
        return false;
    };
    let Some((header, payload)) = rest.split_once(";base64,") else {
        return false;
    };
    let mime_ok = matches!(
        header.to_ascii_lowercase().as_str(),
        "image/jpeg" | "image/jpg" | "image/png" | "image/webp" | "image/gif"
    );
    mime_ok
        && !payload.is_empty()
        && payload.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
}

pub(super) fn read_attachments(payload: &Json) -> Vec<Attachment> {
    let Some(Json::Arr(items)) = payload.get("attachments") else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for raw in items.iter().take(MAX_ATTACHMENTS) {
        let kind = raw.get("kind").and_then(Json::as_str).map(str::trim).unwrap_or("");
        if kind == "image" {
            let url = raw.get("dataUrl").and_then(Json::as_str).map(str::trim).unwrap_or("");
            if is_valid_image_data_url(url) {
                out.push(Attachment::Image { data_url: url.to_string() });
            }
        } else if kind == "text" {
            let text = raw.get("text").and_then(Json::as_str).map(str::trim).unwrap_or("");
            if !text.is_empty() {
                out.push(Attachment::Text { label: clean_label(raw), text: super::clip(text, MAX_TEXT_CHARS) });
            }
        }
    }
    out
}

pub(super) fn user_message(user_text: &str, attachments: &[Attachment]) -> Json {
    let mut text = user_text.to_string();
    let text_blocks: Vec<String> = attachments
        .iter()
        .filter_map(|item| match item {
            Attachment::Text { label, text } => Some(format!("--- [{label}] ---\n{text}")),
            Attachment::Image { .. } => None,
        })
        .collect();
    if !text_blocks.is_empty() {
        text = format!("{text}\n\n{}", text_blocks.join("\n\n"));
    }
    let image_urls: Vec<&str> = attachments
        .iter()
        .filter_map(|item| match item {
            Attachment::Image { data_url } => Some(data_url.as_str()),
            Attachment::Text { .. } => None,
        })
        .collect();
    let content = if image_urls.is_empty() {
        Json::Str(text)
    } else {
        let mut parts = Vec::with_capacity(1 + image_urls.len());
        parts.push(Json::Obj(vec![
            ("type".to_string(), Json::Str("text".to_string())),
            ("text".to_string(), Json::Str(text)),
        ]));
        for url in image_urls {
            parts.push(Json::Obj(vec![
                ("type".to_string(), Json::Str("image_url".to_string())),
                (
                    "image_url".to_string(),
                    Json::Obj(vec![("url".to_string(), Json::Str(url.to_string()))]),
                ),
            ]));
        }
        Json::Arr(parts)
    };
    Json::Obj(vec![
        ("role".to_string(), Json::Str("user".to_string())),
        ("content".to_string(), content),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_image_and_text_attachments_and_rejects_bad_urls() {
        let png = "data:image/png;base64,iVBORw0KGgo=";
        let payload = Json::parse(&format!(
            r#"{{"attachments":[
                {{"kind":"image","label":"receipt.png","dataUrl":"{png}"}},
                {{"kind":"image","label":"bad","dataUrl":"https://evil.test/x.png"}},
                {{"kind":"image","label":"svg","dataUrl":"data:image/svg+xml;base64,PHN2Zz4="}},
                {{"kind":"image","label":"ws","dataUrl":"data:image/png;base64,abc def"}},
                {{"kind":"text","label":"note.txt\nline2","text":"Coffee 4.50"}}
            ]}}"#
        ))
        .unwrap();
        let parsed = read_attachments(&payload);
        assert_eq!(parsed.len(), 2);
        let msg = user_message("Split this receipt", &parsed).to_json_string();
        assert!(msg.contains(r#""type":"image_url""#), "{msg}");
        assert!(msg.contains(png), "{msg}");
        assert!(msg.contains("--- [note.txt line2] ---\\nCoffee 4.50"), "{msg}");
        assert!(!msg.contains("evil.test"));
        assert!(!msg.contains("svg+xml"));
    }

    #[test]
    fn keeps_plain_string_content_when_no_images() {
        let payload = Json::parse(r#"{"attachments":[{"kind":"text","label":"a.csv","text":"x,y\n1,2"}]}"#).unwrap();
        let parsed = read_attachments(&payload);
        let msg = user_message("Chart it", &parsed);
        assert!(matches!(msg.get("content"), Some(Json::Str(s)) if s.contains("--- [a.csv] ---\nx,y\n1,2")));
    }
}

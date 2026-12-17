//! Minimal `forma://...?prompt=&lang=&theme=` deep-link parsing for launch payloads.
use serde_json::{json, Value};

fn hex_digit(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_digit(bytes[i + 1]), hex_digit(bytes[i + 2])) {
                out.push(hi * 16 + lo);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Extracts sanitized launch options from `forma://...?...` deep links.
pub fn parse_deep_link(url: &str) -> Value {
    let Some((_, rest)) = url.split_once('?') else {
        return json!({});
    };
    let query = rest.split('#').next().unwrap_or(rest);
    let mut out = serde_json::Map::new();
    for pair in query.split('&') {
        let Some((key, raw)) = pair.split_once('=') else {
            continue;
        };
        let value = percent_decode(raw);
        match key {
            "prompt" if !value.trim().is_empty() => {
                out.insert("prompt".into(), json!(value.trim().chars().take(4000).collect::<String>()));
            }
            "lang" if value == "fr" || value == "en" => {
                out.insert("lang".into(), json!(value));
            }
            "theme" if value == "light" || value == "dark" => {
                out.insert("theme".into(), json!(value));
            }
            _ => {}
        }
    }
    Value::Object(out)
}

pub fn parse_launch_arg(args: &[String]) -> Value {
    args.iter()
        .find(|arg| arg.starts_with("forma://"))
        .map(|arg| parse_deep_link(arg))
        .unwrap_or_else(|| json!({}))
}


#[cfg(test)]
mod tests {
    use super::parse_deep_link;

    #[test]
    fn parses_and_sanitizes_deep_link_payloads() {
        let parsed = parse_deep_link("forma://open?prompt=fais%20un%20budget&lang=fr&theme=dark&junk=1");
        assert_eq!(parsed["prompt"], "fais un budget");
        assert_eq!(parsed["lang"], "fr");
        assert_eq!(parsed["theme"], "dark");
        assert!(parsed.get("junk").is_none());
        assert_eq!(parse_deep_link("forma://open?lang=de&theme=blue"), serde_json::json!({}));
        assert_eq!(parse_deep_link("forma://open"), serde_json::json!({}));
    }
}

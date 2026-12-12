//! Shared numeric/text scanning for prompt customization.
//!
//! Supports `4,500`, `4 500`, `4500`, `450k`, decimals and `%`, English and French
//! unit words, plus destination extraction after `to` / `in` / `au` / `en` / `à`.

#[derive(Clone, Copy)]
pub(super) struct Num {
    pub(super) value: f64,
    pub(super) start: usize,
    pub(super) end: usize,
    pub(super) percent: bool,
}

pub(super) const DAYS: [&str; 8] = ["day", "days", "jour", "jours", "night", "nights", "nuit", "nuits"];
pub(super) const PEOPLE: [&str; 9] = ["people", "person", "persons", "personnes", "travelers", "travellers", "voyageurs", "adults", "pax"];
pub(super) const MONTHS: [&str; 3] = ["month", "months", "mois"];
pub(super) const YEARS: [&str; 4] = ["year", "years", "an", "ans"];

fn thousands_separator(tail: &str) -> Option<usize> {
    let separator = tail.chars().next()?;
    if !matches!(separator, ',' | ' ' | '\u{a0}' | '\u{202f}') {
        return None;
    }
    let width = separator.len_utf8();
    let digits = tail[width..].bytes().take(4).take_while(u8::is_ascii_digit).count();
    (digits == 3).then_some(width)
}

pub(super) fn scan_numbers(text: &str) -> Vec<Num> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        if !bytes[index].is_ascii_digit() {
            index += 1;
            continue;
        }
        let start = index;
        let mut raw = String::new();
        while index < bytes.len() {
            let byte = bytes[index];
            if byte.is_ascii_digit() {
                raw.push(byte as char);
                index += 1;
            } else if let Some(width) = thousands_separator(&text[index..]) {
                index += width;
            } else {
                break;
            }
        }
        if index + 1 < bytes.len() && matches!(bytes[index], b'.' | b',') && bytes[index + 1].is_ascii_digit() {
            raw.push('.');
            index += 1;
            while index < bytes.len() && bytes[index].is_ascii_digit() {
                raw.push(bytes[index] as char);
                index += 1;
            }
        }
        let mut value = raw.parse::<f64>().unwrap_or(0.0);
        if index < bytes.len() && (bytes[index] == b'k' || bytes[index] == b'K') {
            value *= 1000.0;
            index += 1;
        }
        let mut look = index;
        while look < bytes.len() && bytes[look] == b' ' {
            look += 1;
        }
        out.push(Num { value, start, end: index, percent: look < bytes.len() && bytes[look] == b'%' });
    }
    out
}

pub(super) fn before(text: &str, start: usize, count: usize) -> String {
    let mut chars: Vec<char> = text[..start].chars().rev().take(count).collect();
    chars.reverse();
    chars.into_iter().collect::<String>().to_lowercase()
}

pub(super) fn after(text: &str, end: usize, count: usize) -> String {
    text[end..]
        .chars()
        .take_while(|ch| !ch.is_ascii_digit())
        .take(count)
        .collect::<String>()
        .to_lowercase()
}

pub(super) fn has_word(text: &str, words: &[&str]) -> bool {
    text.split(|ch: char| !ch.is_alphanumeric())
        .any(|token| !token.is_empty() && words.iter().any(|word| token.eq_ignore_ascii_case(word)))
}

pub(super) fn followed(text: &str, number: &Num, words: &[&str]) -> bool {
    has_word(&after(text, number.end, 20), words)
}

pub(super) fn preceded(text: &str, number: &Num, words: &[&str]) -> bool {
    has_word(&before(text, number.start, 24), words)
}

pub(super) fn currency_before(text: &str, number: &Num) -> bool {
    text[..number.start]
        .chars()
        .rev()
        .take(2)
        .any(|ch| matches!(ch, '$' | '€' | '£' | '¥'))
}

pub(super) fn currency(text: &str) -> &'static str {
    if text.contains('€') {
        "€"
    } else if text.contains('£') {
        "£"
    } else if text.contains('¥') {
        "¥"
    } else {
        "$"
    }
}

pub(super) fn set_statement(program: &str, name: &str, line: &str) -> String {
    let prefix = format!("{name} = ");
    let mut out = String::with_capacity(program.len() + line.len());
    for existing in program.lines() {
        out.push_str(if existing.starts_with(&prefix) { line } else { existing });
        out.push('\n');
    }
    out
}

pub(super) fn apply_currency(program: &str, symbol: &str) -> String {
    if symbol == "$" {
        program.to_string()
    } else {
        program.replace("\"$\"", &format!("\"{symbol}\""))
    }
}

pub(super) fn retitle(program: &str, base_title: &str, title: &str) -> String {
    program.replacen(
        &format!("SurfaceHeader(\"{base_title}\""),
        &format!("SurfaceHeader(\"{title}\""),
        1,
    )
}

pub(super) fn whole(value: f64) -> i64 {
    value.round() as i64
}

pub(super) fn clamp(value: i64, min: i64, max: i64) -> i64 {
    value.max(min).min(max)
}

pub(super) fn ceil_to(value: f64, step: f64) -> i64 {
    ((value / step).ceil() * step) as i64
}

pub(super) fn grouped(value: i64) -> String {
    let digits = value.abs().to_string();
    let mut out = String::new();
    for (index, ch) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    if value < 0 { format!("-{out}") } else { out }
}

pub(super) fn money_like(text: &str, number: &Num) -> bool {
    currency_before(text, number)
        || preceded(text, number, &["budget", "under", "sous", "total", "cap", "max", "moins", "spend", "cost"])
        || followed(text, number, &["budget", "total", "dollars", "euros", "pounds", "usd", "eur"])
}

pub(super) fn destination(prompt: &str) -> Option<String> {
    let words: Vec<&str> = prompt.split_whitespace().collect();
    let stop: [&str; 16] = ["the", "a", "an", "my", "our", "this", "next", "le", "la", "les", "un", "une", "des", "trip", "day", "week"];
    let title_case = |clean: &str| -> Option<String> {
        let mut chars = clean.chars();
        let first = chars.next()?.to_uppercase().collect::<String>();
        Some(format!("{first}{}", chars.as_str()))
    };
    for (index, word) in words.iter().enumerate() {
        let key = word.trim_matches(|ch: char| !ch.is_alphabetic()).to_lowercase();
        if matches!(key.as_str(), "to" | "in" | "au" | "en" | "à") {
            let Some(next) = words.get(index + 1) else { continue };
            let clean = next.trim_matches(|ch: char| !ch.is_alphabetic());
            if clean.len() >= 2 && !stop.contains(&clean.to_lowercase().as_str()) {
                return title_case(clean);
            }
        }
        if matches!(key.as_str(), "trip" | "vacation" | "voyage" | "getaway" | "holiday") && index > 0 {
            let prev = words[index - 1].trim_matches(|ch: char| !ch.is_alphabetic());
            if prev.len() >= 3 && !stop.contains(&prev.to_lowercase().as_str()) {
                return title_case(prev);
            }
        }
    }
    None
}


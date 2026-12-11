//! Server-Sent Events framing for OpenUI Lang program lines.

use crate::json::quote;
use std::io::{self, Write};
use std::thread::sleep;
use std::time::Duration;

/// Streaming delay is clamped so a client can never stall the demo.
pub const MAX_DELAY_MS: u64 = 40;

pub struct Meta<'a> {
    pub id: &'a str,
    pub title: &'a str,
    pub total_lines: usize,
}

/// `None`, NaN, infinities and negatives all collapse to zero delay.
pub fn clamp_delay(delay_ms: Option<f64>) -> u64 {
    match delay_ms {
        Some(value) if value.is_finite() && value > 0.0 => {
            (value.round() as u64).min(MAX_DELAY_MS)
        }
        _ => 0,
    }
}

pub fn meta_event(meta: &Meta<'_>) -> String {
    format!(
        "event: meta\ndata: {{\"scenarioId\":{},\"title\":{},\"engine\":\"rust-sse\",\"totalLines\":{}}}\n\n",
        quote(meta.id),
        quote(meta.title),
        meta.total_lines
    )
}

pub fn line_event(line: &str) -> String {
    format!("event: line\ndata: {{\"line\":{}}}\n\n", quote(line))
}

pub fn done_event() -> String {
    "event: done\ndata: {\"ok\":true}\n\n".to_string()
}

/// Stream every program line as its own SSE event, flushing each one.
/// The final line does not pay the delay before `done` is sent.
pub fn write_program<W: Write>(writer: &mut W, program: &str, delay_ms: u64) -> io::Result<()> {
    let mut lines = program.lines().peekable();
    while let Some(line) = lines.next() {
        writer.write_all(line_event(line).as_bytes())?;
        writer.flush()?;
        if delay_ms > 0 && lines.peek().is_some() {
            sleep(Duration::from_millis(delay_ms));
        }
    }
    writer.write_all(done_event().as_bytes())?;
    writer.flush()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json::Json;

    fn data_payload(frame: &str) -> Json {
        let data = frame
            .lines()
            .find_map(|line| line.strip_prefix("data: "))
            .expect("sse frame carries one data line");
        Json::parse(data).expect("sse data is valid json")
    }

    #[test]
    fn meta_payload_is_valid_json() {
        let frame = meta_event(&Meta {
            id: "savings",
            title: "Savings & Runway \"Simulator\"",
            total_lines: 30,
        });
        assert!(frame.starts_with("event: meta\n"));
        assert!(frame.ends_with("\n\n"));
        let json = data_payload(&frame);
        assert_eq!(json.get("scenarioId").and_then(Json::as_str), Some("savings"));
        assert_eq!(
            json.get("title").and_then(Json::as_str),
            Some("Savings & Runway \"Simulator\"")
        );
        assert_eq!(json.get("engine").and_then(Json::as_str), Some("rust-sse"));
        assert_eq!(json.get("totalLines").and_then(Json::as_f64), Some(30.0));
    }

    #[test]
    fn line_payload_escapes_quotes_and_slashes() {
        let raw = r#"root = Surface([header]) // "quoted" \ path"#;
        let frame = line_event(raw);
        assert!(frame.starts_with("event: line\n"));
        let json = data_payload(&frame);
        assert_eq!(json.get("line").and_then(Json::as_str), Some(raw));
    }

    #[test]
    fn done_payload_is_valid_json() {
        let frame = done_event();
        assert_eq!(frame, "event: done\ndata: {\"ok\":true}\n\n");
        assert_eq!(
            data_payload(&frame).get("ok"),
            Some(&Json::Bool(true))
        );
    }

    #[test]
    fn delay_is_clamped_to_safe_bounds() {
        assert_eq!(clamp_delay(None), 0);
        assert_eq!(clamp_delay(Some(f64::NAN)), 0);
        assert_eq!(clamp_delay(Some(f64::INFINITY)), 0);
        assert_eq!(clamp_delay(Some(-4.0)), 0);
        assert_eq!(clamp_delay(Some(0.0)), 0);
        assert_eq!(clamp_delay(Some(18.0)), 18);
        assert_eq!(clamp_delay(Some(500.0)), MAX_DELAY_MS);
    }

    #[test]
    fn program_streams_one_event_per_line() {
        let mut out = Vec::new();
        write_program(&mut out, "root = Surface([a])\na = MetricTile(\"x\", 1)\n", 0)
            .expect("stream to memory");
        let text = String::from_utf8(out).expect("utf-8 stream");
        assert_eq!(text.matches("event: line\n").count(), 2);
        assert_eq!(text.matches("event: done\n").count(), 1);
        assert!(text.ends_with("event: done\ndata: {\"ok\":true}\n\n"));
        for frame in text.split("\n\n").filter(|frame| !frame.is_empty()) {
            data_payload(frame);
        }
    }
}

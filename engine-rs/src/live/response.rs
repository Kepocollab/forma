//! Inspect real upstream headers before opening Forma's SSE response.

use std::io::{self, BufRead, Read, Write};
use std::sync::{Condvar, Mutex};
use std::time::Duration;

use crate::json::{quote, Json};

/// Return the final HTTP status and whether it explicitly carries SSE.
pub(super) fn headers(reader: &mut impl BufRead) -> io::Result<(u16, bool)> {
    let mut line = String::new();
    let mut status = 0;
    let mut event_stream = false;
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            return Ok((0, false));
        }
        let line = line.trim_end_matches(['\r', '\n']);
        if let Some(rest) = line.strip_prefix("HTTP/") {
            status = rest.split_whitespace().nth(1).and_then(|code| code.parse().ok()).unwrap_or(0);
            event_stream = false;
        } else if line.is_empty() {
            if !(100..200).contains(&status) {
                return Ok((status, event_stream));
            }
        } else if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("content-type") {
                let mime = value.split(';').next().unwrap_or("").trim();
                event_stream = mime.eq_ignore_ascii_case("text/event-stream");
            }
        }
    }
}

pub(super) fn relay(reader: &mut impl BufRead, stream: &mut (impl Write + Send)) -> io::Result<()> {
    relay_inner(reader, stream, false, false)
}

pub(super) fn relay_reviewed(reader: &mut impl BufRead, stream: &mut (impl Write + Send)) -> io::Result<()> {
    relay_inner(&mut reader.take(192 * 1024), stream, true, true)
}

pub(super) fn relay_approved_program(reader: &mut impl BufRead, stream: &mut (impl Write + Send)) -> io::Result<()> {
    relay_inner(&mut reader.take(1024 * 1024), stream, true, false)
}

fn write_ping(sink: &Mutex<&mut (impl Write + Send)>) {
    if let Ok(mut guard) = sink.lock() {
        let _ = guard.write_all(b"event: ping\ndata: {}\n\n");
        let _ = guard.flush();
    }
}

fn relay_inner(reader: &mut impl BufRead, stream: &mut (impl Write + Send), reviewed: bool, strict_field: bool) -> io::Result<()> {
    let sink = Mutex::new(stream);
    let state = Mutex::new(false);
    let signal = Condvar::new();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            let mut finished = state.lock().unwrap_or_else(|poison| poison.into_inner());
            while !*finished {
                let (next, timed_out) = signal.wait_timeout(finished, Duration::from_secs(4)).unwrap_or_else(|poison| poison.into_inner());
                finished = next;
                if *finished { break; }
                if timed_out.timed_out() { write_ping(&sink); }
            }
        });
        let result = relay_loop(reader, &sink, reviewed, strict_field);
        if let Ok(mut finished) = state.lock() { *finished = true; }
        signal.notify_all();
        result
    })
}

fn relay_loop(reader: &mut impl BufRead, sink: &Mutex<&mut (impl Write + Send)>, reviewed: bool, strict_field: bool) -> io::Result<()> {
    let (mut data, mut line, mut has_content) = (String::new(), String::new(), false);
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            if !data.is_empty() && emit(sink, &data, &mut has_content, reviewed, strict_field)? { return Ok(()); }
            let mut stream = sink.lock().unwrap_or_else(|poison| poison.into_inner());
            if strict_field && !has_content { return reviewed_error(&mut *stream); }
            if has_content {
                stream.write_all(b"event: done\ndata: {\"ok\":true}\n\n")?;
                return stream.flush();
            }
            return empty_error(&mut *stream);
        }
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            if !data.is_empty() && emit(sink, &data, &mut has_content, reviewed, strict_field)? { return Ok(()); }
            data.clear();
        } else if let Some(rest) = trimmed.strip_prefix("data:") {
            if !data.is_empty() { data.push('\n'); }
            data.push_str(rest.strip_prefix(' ').unwrap_or(rest));
        }
    }
}

fn empty_error(stream: &mut impl Write) -> io::Result<()> {
    stream.write_all(b"event: error\ndata: {\"error\":{\"type\":\"empty_stream\",\"message\":\"The configured provider sent no interface content.\"}}\n\n")?;
    stream.flush()
}

fn reviewed_error(stream: &mut impl Write) -> io::Result<()> {
    stream.write_all(b"event: error\ndata: {\"error\":{\"type\":\"stream_interrupted\",\"message\":\"The AI did not finish the text suggestion.\"}}\n\n")?;
    stream.flush()
}

fn stop_with_error(stream: &mut impl Write) -> io::Result<bool> {
    reviewed_error(stream)?;
    Ok(true)
}

fn emit(sink: &Mutex<&mut (impl Write + Send)>, data: &str, has_content: &mut bool, reviewed: bool, strict_field: bool) -> io::Result<bool> {
    let mut stream = sink.lock().unwrap_or_else(|poison| poison.into_inner());
    if data == "[DONE]" {
        if *has_content {
            stream.write_all(b"event: done\ndata: {\"ok\":true}\n\n")?;
            stream.flush()?;
        } else {
            empty_error(&mut *stream)?;
        }
        return Ok(true);
    }
    let Ok(parsed) = Json::parse(data) else {
        // Ignore non-JSON keep-alive data lines without failing the stream.
        return Ok(false);
    };
    if let Some(error) = parsed.get("error").filter(|value| !reviewed || **value != Json::Null) {
        let frame = format!("event: error\ndata: {{\"error\":{}}}\n\n", error.to_json_string());
        stream.write_all(frame.as_bytes())?;
        stream.flush()?;
        return Ok(true);
    }
    if let Some(content) = chunk_content(&parsed) {
        let frame = format!("event: delta\ndata: {{\"delta\":{}}}\n\n", quote(content));
        stream.write_all(frame.as_bytes())?;
        stream.flush()?;
        *has_content |= !content.trim().is_empty();
    } else if has_reasoning_delta(&parsed) {
        stream.write_all(b"event: ping\ndata: {}\n\n")?;
        stream.flush()?;
    }
    if reviewed && first_choice(&parsed).and_then(|choice| choice.get("finish_reason")).and_then(Json::as_str)
        .is_some_and(|reason| !reason.is_empty() && reason != "stop" && (strict_field || reason != "length" || !*has_content)) {
        return stop_with_error(&mut *stream);
    }
    Ok(false)
}

fn first_choice(parsed: &Json) -> Option<&Json> {
    let Some(Json::Arr(choices)) = parsed.get("choices") else { return None };
    choices.first()
}

fn chunk_content(parsed: &Json) -> Option<&str> {
    let choice = first_choice(parsed)?;
    choice
        .get("delta").and_then(|delta| delta.get("content"))
        .or_else(|| choice.get("message").and_then(|message| message.get("content")))
        .and_then(Json::as_str)
        .filter(|content| !content.is_empty())
}

fn has_reasoning_delta(parsed: &Json) -> bool {
    let Some(choice) = first_choice(parsed) else { return false };
    let Some(delta) = choice.get("delta") else { return false };
    delta.get("reasoning").or_else(|| delta.get("reasoning_content"))
        .and_then(Json::as_str)
        .is_some_and(|text| !text.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn header_uses_final_status_and_mime_not_interim_response() {
        let mut reply = &b"HTTP/1.1 100 Continue\r\n\r\nHTTP/2 200 OK\r\ncOnTeNt-TyPe: text/event-stream; charset=utf-8\r\n\r\nbody"[..];
        assert_eq!(headers(&mut reply).unwrap(), (200, true));
        assert_eq!(reply, b"body");
    }

    #[test]
    fn non_sse_success_is_distinct_from_a_stream() {
        let mut reply = &b"HTTP/2 200 OK\r\nContent-Type: application/json\r\n\r\n{}"[..];
        assert_eq!(headers(&mut reply).unwrap(), (200, false));
    }

    #[test]
    fn only_a_stream_with_content_can_report_success() {
        for input in ["", "data: [DONE]\n\n", "data: {\"choices\":[{\"delta\":{\"role\":\"assistant\"}}]}\n\ndata: [DONE]\n\n"] {
            let mut out = Vec::new();
            relay(&mut input.as_bytes(), &mut out).unwrap();
            let out = String::from_utf8(out).unwrap();
            assert!(out.contains("event: error") && out.contains("empty_stream"));
            assert!(!out.contains("event: done"));
        }
    }
}

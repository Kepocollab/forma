//! Inspect real upstream headers before opening Forma's SSE response.

use std::io::{self, BufRead, Read, Write};
use std::sync::{Condvar, Mutex};
use std::time::Duration;

use super::curl::CurlStop;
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

#[cfg(test)]
pub(super) fn relay(reader: &mut impl BufRead, stream: &mut (impl Write + Send)) -> io::Result<()> {
    relay_inner(reader, stream, false, false, None, None)
}

#[cfg(test)]
pub(super) fn relay_reviewed(reader: &mut impl BufRead, stream: &mut (impl Write + Send)) -> io::Result<()> {
    relay_inner(&mut reader.take(192 * 1024), stream, true, true, None, None)
}

#[cfg(test)]
#[allow(dead_code)]
pub(super) fn relay_approved_program(reader: &mut impl BufRead, stream: &mut (impl Write + Send)) -> io::Result<()> {
    relay_inner(&mut reader.take(1024 * 1024), stream, true, false, None, None)
}

pub(super) fn relay_with_curl(
    reader: &mut impl BufRead,
    stream: &mut (impl Write + Send),
    reviewed: bool,
    strict_field: bool,
    max_bytes: Option<u64>,
    stop: CurlStop,
    on_eof: &mut dyn FnMut() -> Option<(&'static str, String)>,
) -> io::Result<()> {
    match max_bytes {
        Some(limit) => relay_inner(&mut reader.take(limit), stream, reviewed, strict_field, Some(stop), Some(on_eof)),
        None => relay_inner(reader, stream, reviewed, strict_field, Some(stop), Some(on_eof)),
    }
}

fn write_ping(sink: &Mutex<&mut (impl Write + Send)>) -> bool {
    let Ok(mut guard) = sink.lock() else { return false; };
    guard.write_all(b"event: ping\ndata: {}\n\n").is_ok() && guard.flush().is_ok()
}

struct RelayEnd {
    finished: bool,
    has_content: bool,
    client_gone: bool,
}

fn relay_inner(
    reader: &mut impl BufRead,
    stream: &mut (impl Write + Send),
    reviewed: bool,
    strict_field: bool,
    stop: Option<CurlStop>,
    on_eof: Option<&mut dyn FnMut() -> Option<(&'static str, String)>>,
) -> io::Result<()> {
    let sink = Mutex::new(stream);
    let state = Mutex::new(false);
    let signal = Condvar::new();
    let ping_stop = stop.clone();
    let end = std::thread::scope(|scope| {
        scope.spawn(|| {
            let mut finished = state.lock().unwrap_or_else(|poison| poison.into_inner());
            while !*finished {
                let (next, timed_out) = signal.wait_timeout(finished, Duration::from_secs(4)).unwrap_or_else(|poison| poison.into_inner());
                finished = next;
                if *finished { break; }
                if timed_out.timed_out() && !write_ping(&sink) {
                    if let Some(ref handle) = ping_stop { handle.stop_on_disconnect(); }
                    break;
                }
            }
        });
        let result = relay_loop(reader, &sink, reviewed, strict_field, stop.as_ref());
        if let Ok(mut finished) = state.lock() { *finished = true; }
        signal.notify_all();
        result
    })?;
    if end.finished || end.client_gone { return Ok(()); }
    let mut out = sink.lock().unwrap_or_else(|poison| poison.into_inner());
    if let Some(check) = on_eof {
        if let Some((kind, message)) = check() {
            return emit_error(&mut *out, kind, &message);
        }
    }
    if strict_field && !end.has_content { return reviewed_error(&mut *out); }
    if end.has_content {
        out.write_all(b"event: done\ndata: {\"ok\":true}\n\n")?;
        return out.flush();
    }
    empty_error(&mut *out)
}

fn relay_loop(
    reader: &mut impl BufRead,
    sink: &Mutex<&mut (impl Write + Send)>,
    reviewed: bool,
    strict_field: bool,
    stop: Option<&CurlStop>,
) -> io::Result<RelayEnd> {
    let (mut data, mut line, mut has_content) = (String::new(), String::new(), false);
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            let client_gone = stop.is_some_and(CurlStop::client_gone);
            if !client_gone && !data.is_empty() && emit(sink, &data, &mut has_content, reviewed, strict_field)? {
                return Ok(RelayEnd { finished: true, has_content, client_gone });
            }
            return Ok(RelayEnd { finished: false, has_content, client_gone });
        }
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            if !data.is_empty() && emit(sink, &data, &mut has_content, reviewed, strict_field)? {
                return Ok(RelayEnd { finished: true, has_content, client_gone: false });
            }
            data.clear();
        } else if let Some(rest) = trimmed.strip_prefix("data:") {
            if !data.is_empty() { data.push('\n'); }
            data.push_str(rest.strip_prefix(' ').unwrap_or(rest));
        }
    }
}

fn emit_error(stream: &mut impl Write, kind: &str, message: &str) -> io::Result<()> {
    let frame = format!("event: error\ndata: {{\"error\":{{\"type\":{},\"message\":{}}}}}\n\n", quote(kind), quote(message));
    stream.write_all(frame.as_bytes())?;
    stream.flush()
}

fn empty_error(stream: &mut impl Write) -> io::Result<()> {
    emit_error(stream, "empty_stream", "The configured provider sent no interface content.")
}

fn reviewed_error(stream: &mut impl Write) -> io::Result<()> {
    emit_error(stream, "stream_interrupted", "The AI did not finish the text suggestion.")
}

fn stop_with_error(stream: &mut impl Write, reviewed: bool) -> io::Result<bool> {
    if reviewed { reviewed_error(stream)?; }
    else { emit_error(stream, "stream_interrupted", "The AI did not finish the response.")?; }
    Ok(true)
}

fn emit(sink: &Mutex<&mut (impl Write + Send)>, data: &str, has_content: &mut bool, reviewed: bool, strict_field: bool) -> io::Result<bool> {
    let mut stream = sink.lock().unwrap_or_else(|poison| poison.into_inner());
    if data.trim() == "[DONE]" {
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
    if let Some(error) = parsed.get("error").filter(|value| **value != Json::Null) {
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
    if let Some(reason) = first_choice(&parsed).and_then(|choice| choice.get("finish_reason")).and_then(Json::as_str) {
        let bad = if reviewed {
            !reason.is_empty() && reason != "stop" && (strict_field || reason != "length" || !*has_content)
        } else {
            reason == "content_filter" || (reason == "length" && !*has_content)
        };
        if bad { return stop_with_error(&mut *stream, reviewed); }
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
        .or_else(|| choice.get("text"))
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

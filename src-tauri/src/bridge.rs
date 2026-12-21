use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::AppHandle;

use crate::{overlay, platform, VERSION};

const BIND_ADDR: &str = "127.0.0.1:4323";
const MAX_HEADERS: usize = 16 * 1024;
const MAX_HEADER_LINES: usize = 64;
const MAX_BODY: usize = 64 * 1024;

pub fn start(app: AppHandle) {
    let listener = match TcpListener::bind(BIND_ADDR) {
        Ok(listener) => listener,
        Err(err) => {
            eprintln!("[bridge] cannot bind {BIND_ADDR}: {err}; continuing without bridge");
            return;
        }
    };

    thread::spawn(move || {
        for stream in listener.incoming() {
            match stream {
                Ok(stream) => {
                    let app = app.clone();
                    thread::spawn(move || {
                        if let Err(err) = handle(stream, &app) {
                            eprintln!("[bridge] request error: {err}");
                        }
                    });
                }
                Err(err) => eprintln!("[bridge] accept error: {err}"),
            }
        }
    });
}

struct Request {
    method: String,
    path: String,
    origin: Option<String>,
    body: Vec<u8>,
}

type ParseErr = (u16, &'static str, &'static str);

enum ReadResult {
    Request(Request),
    Reject(ParseErr),
    Eof,
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|window| window == b"\r\n\r\n")
}

fn parse_head(head: &str) -> Result<(String, String, Option<String>, usize), ParseErr> {
    let mut lines = head.lines();
    let Some(request_line) = lines.next() else {
        return Err((400, "Bad Request", "invalid_request"));
    };
    let mut parts = request_line.split_whitespace();
    let (Some(method), Some(target)) = (parts.next(), parts.next()) else {
        return Err((400, "Bad Request", "invalid_request"));
    };
    let (mut origin, mut content_length, mut count) = (None, None::<usize>, 0usize);
    for line in lines {
        count += 1;
        if count > MAX_HEADER_LINES {
            return Err((431, "Request Header Fields Too Large", "headers_too_many"));
        }
        let Some((name, value)) = line.split_once(':') else { continue; };
        match name.trim().to_ascii_lowercase().as_str() {
            "origin" if origin.is_none() => {
                let v = value.trim();
                if !v.is_empty() { origin = Some(v.to_string()); }
            }
            "content-length" => {
                let raw = value.trim();
                if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
                    return Err((400, "Bad Request", "invalid_content_length"));
                }
                let parsed = raw.parse::<usize>().map_err(|_| (413, "Payload Too Large", "payload_too_large"))?;
                if parsed > MAX_BODY {
                    return Err((413, "Payload Too Large", "payload_too_large"));
                }
                if content_length.is_some_and(|prev| prev != parsed) {
                    return Err((400, "Bad Request", "conflicting_content_length"));
                }
                content_length = Some(parsed);
            }
            _ => {}
        }
    }
    let path = target.split('?').next().unwrap_or(target).to_string();
    Ok((method.to_string(), path, origin, content_length.unwrap_or(0)))
}

fn read_request<R: Read>(stream: &mut R) -> io::Result<ReadResult> {
    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        if let Some(pos) = find_header_end(&buf) { break pos; }
        if buf.len() >= MAX_HEADERS {
            return Ok(ReadResult::Reject((431, "Request Header Fields Too Large", "headers_too_large")));
        }
        let read = stream.read(&mut chunk)?;
        if read == 0 { return Ok(ReadResult::Eof); }
        buf.extend_from_slice(&chunk[..read]);
    };
    let head = String::from_utf8_lossy(&buf[..header_end]);
    let (method, path, origin, content_length) = match parse_head(&head) {
        Ok(parsed) => parsed,
        Err(err) => return Ok(ReadResult::Reject(err)),
    };
    let body_start = header_end + 4;
    let Some(body_end) = body_start.checked_add(content_length) else {
        return Ok(ReadResult::Reject((413, "Payload Too Large", "payload_too_large")));
    };
    while buf.len() < body_end {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            return Ok(ReadResult::Reject((400, "Bad Request", "truncated_body")));
        }
        buf.extend_from_slice(&chunk[..read]);
    }
    let body = buf[body_start..body_end].to_vec();
    Ok(ReadResult::Request(Request { method, path, origin, body }))
}

const PUBLIC_ORIGINS: [&str; 1] = ["https://forma-tau-ten.vercel.app"];

fn origin_allowed(origin: &str) -> bool {
    if matches!(origin, "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost") || PUBLIC_ORIGINS.contains(&origin) {
        return true;
    }
    let local_port = |prefix: &str| {
        origin.strip_prefix(prefix).is_some_and(|port| {
            !port.is_empty() && port.len() <= 5 && port.bytes().all(|b| b.is_ascii_digit()) && port.parse::<u16>().is_ok_and(|p| p != 0)
        })
    };
    local_port("http://127.0.0.1:") || local_port("http://localhost:")
}

fn write_cors_head(status_line: &str, origin: Option<&str>, extra: &str) -> String {
    let mut head = format!("{status_line}\r\nConnection: close\r\nVary: Origin\r\n");
    if let Some(origin) = origin {
        head.push_str(&format!(
            "Access-Control-Allow-Origin: {origin}\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Allow-Headers: content-type\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
        ));
    }
    head.push_str(extra);
    head
}

fn send(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    body: &str,
    origin: Option<&str>,
) -> io::Result<()> {
    let status_line = format!("HTTP/1.1 {status} {reason}");
    if body.is_empty() && status == 204 {
        let head = write_cors_head(&status_line, origin, "\r\n");
        return stream.write_all(head.as_bytes());
    }
    let extra = format!(
        "Content-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: {}\r\n\r\n",
        body.len()
    );
    let head = write_cors_head(&status_line, origin, &extra);
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}

const MAX_DRAIN_BYTES: usize = 256 * 1024;
const DRAIN_TIMEOUT_MS: u64 = 50;

fn drain_before_close(stream: &mut TcpStream) {
    let _ = stream.shutdown(std::net::Shutdown::Write);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(DRAIN_TIMEOUT_MS)));
    let deadline = std::time::Instant::now() + Duration::from_millis(DRAIN_TIMEOUT_MS);
    let mut sink = [0u8; 4096];
    let mut drained = 0usize;
    while drained < MAX_DRAIN_BYTES && std::time::Instant::now() < deadline {
        match stream.read(&mut sink) {
            Ok(0) | Err(_) => break,
            Ok(n) => drained += n,
        }
    }
}

fn sanitize_launch_payload(body: &[u8]) -> Value {
    let mut payload: Value = serde_json::from_slice(body).unwrap_or_else(|_| json!({}));
    if let Some(map) = payload.as_object_mut() { map.remove("coverSeq"); payload } else { json!({}) }
}

fn handle(mut stream: TcpStream, app: &AppHandle) -> io::Result<()> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));

    let request = match read_request(&mut stream)? {
        ReadResult::Request(req) => req,
        ReadResult::Reject((status, reason, code)) => {
            let body = format!(r#"{{"ok":false,"error":"{code}"}}"#);
            let res = send(&mut stream, status, reason, &body, None);
            drain_before_close(&mut stream);
            return res;
        }
        ReadResult::Eof => return Ok(()),
    };
    // Reject any foreign browser origin outright (including /launch and /state):
    // loopback requests without Origin (tray/curl/tests) stay allowed.
    if request.origin.as_deref().is_some_and(|value| !origin_allowed(value)) {
        return send(&mut stream, 403, "Forbidden", r#"{"ok":false,"error":"forbidden_origin"}"#, None);
    }
    let origin = request.origin.as_deref().filter(|value| origin_allowed(value));

    match (request.method.as_str(), request.path.as_str()) {
        ("OPTIONS", _) => send(&mut stream, 204, "No Content", "", origin),
        ("GET", "/health") => {
            let body = json!({
                "ok": true,
                "platform": platform(),
                "version": VERSION
            })
            .to_string();
            send(&mut stream, 200, "OK", &body, origin)
        }
        ("GET", "/state") => {
            let body = overlay::diag(app).to_string();
            send(&mut stream, 200, "OK", &body, origin)
        }
        ("POST", "/launch") => {
            overlay::enter_overlay(app, sanitize_launch_payload(&request.body));
            send(&mut stream, 200, "OK", r#"{"ok":true}"#, origin)
        }
        _ => send(
            &mut stream,
            404,
            "Not Found",
            r#"{"ok":false,"error":"not_found"}"#,
            origin,
        ),
    }
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;
    use super::{origin_allowed, parse_head, read_request, sanitize_launch_payload, ReadResult, MAX_BODY, MAX_HEADER_LINES};

    #[test]
    fn allows_loopback_tauri_and_vercel_origins_only() {
        for origin in ["tauri://localhost", "http://tauri.localhost", "http://127.0.0.1:5179", "http://localhost:4178", "https://forma-tau-ten.vercel.app"] {
            assert!(origin_allowed(origin), "should allow {origin}");
        }
        for origin in ["https://evil.test", "tauri://localhost.evil.test", "http://127.0.0.1.evil.test", "https://vercel.app", "https://evil.vercel.app", "https://forma-tau-ten.vercel.app.evil.test", "http://localhost:", "http://127.0.0.1:0", "http://localhost:0", "http://127.0.0.1:65536", "http://localhost:65536"] {
            assert!(!origin_allowed(origin), "should reject {origin}");
        }
    }

    #[test]
    fn hardens_header_count_content_length_origin_and_truncated_body() {
        let ok = parse_head("POST /launch HTTP/1.1\r\nContent-Length: 42").unwrap();
        assert_eq!(ok.3, 42);
        let dup = parse_head("POST /launch HTTP/1.1\r\nOrigin: https://evil.test\r\nOrigin: http://127.0.0.1:5179").unwrap();
        assert_eq!(dup.2.as_deref(), Some("https://evil.test"));
        let blank_first = parse_head("POST /launch HTTP/1.1\r\nOrigin:  \r\nOrigin: http://127.0.0.1:5179\r\nOrigin: https://evil.test").unwrap();
        assert_eq!(blank_first.2.as_deref(), Some("http://127.0.0.1:5179"));
        let too_big = format!("POST /launch HTTP/1.1\r\nContent-Length: {}", MAX_BODY + 1);
        assert_eq!(parse_head(&too_big).unwrap_err().0, 413);
        assert_eq!(parse_head("POST /launch HTTP/1.1\r\nContent-Length: nope").unwrap_err().0, 400);
        assert_eq!(parse_head("POST /launch HTTP/1.1\r\nContent-Length: 1\r\nContent-Length: 2").unwrap_err().0, 400);
        let mut many = String::from("GET /health HTTP/1.1");
        for i in 0..=MAX_HEADER_LINES { many.push_str(&format!("\r\nX-{i}: v")); }
        assert_eq!(parse_head(&many).unwrap_err().0, 431);
        let trunc = read_request(&mut Cursor::new(b"POST /launch HTTP/1.1\r\nContent-Length: 10\r\n\r\nhi")).unwrap();
        assert!(matches!(trunc, ReadResult::Reject((400, "Bad Request", "truncated_body"))));
        let full = read_request(&mut Cursor::new(b"POST /launch HTTP/1.1\r\nContent-Length: 2\r\n\r\n{}")).unwrap();
        assert!(matches!(full, ReadResult::Request(ref r) if r.body == b"{}"));
        let stripped = sanitize_launch_payload(br#"{"prompt":"hi","coverSeq":999,"theme":"dark"}"#);
        assert!(stripped.get("coverSeq").is_none());
        assert_eq!(stripped.get("prompt").and_then(|v| v.as_str()), Some("hi"));
        assert_eq!(sanitize_launch_payload(b"[1,2,3]"), serde_json::json!({}));
    }
}

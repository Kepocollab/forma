//! Minimal HTTP/1.1 request reader and response writers (std only).
//!
//! Every response is `Connection: close`; SSE bodies stream until done.
//! CORS is echoed only for explicit loopback origins, never `*`.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;

pub const MAX_BODY: usize = 1_048_576;
const MAX_HEAD: usize = 16_384;

pub struct Request {
    pub method: String,
    pub path: String,
    pub body: String,
    pub origin: Option<String>,
}

pub struct Head {
    pub method: String,
    pub path: String,
    pub content_length: usize,
    pub origin: Option<String>,
}

fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

/// Read one request: request line plus headers, then exactly
/// `Content-Length` body bytes. Missing length means an empty body.
pub fn read_request(stream: &TcpStream) -> io::Result<Request> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut raw = String::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "connection closed before a request arrived"));
        }
        raw.push_str(&line);
        if line == "\r\n" || line == "\n" {
            break;
        }
        if raw.len() > MAX_HEAD {
            return Err(invalid("request head too large"));
        }
    }

    let head = parse_head(&raw).map_err(invalid)?;
    let mut body = vec![0u8; head.content_length];
    if head.content_length > 0 {
        reader.read_exact(&mut body)?;
    }
    Ok(Request {
        method: head.method,
        path: head.path,
        body: String::from_utf8_lossy(&body).into_owned(),
        origin: head.origin,
    })
}

/// Parse a raw request head (`METHOD target HTTP/1.1` plus headers).
pub fn parse_head(raw: &str) -> Result<Head, String> {
    let mut lines = raw.lines();
    let request_line = lines.next().ok_or_else(|| "empty request".to_string())?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().ok_or_else(|| "missing method".to_string())?;
    let target = parts.next().ok_or_else(|| "missing target".to_string())?;
    let path = target.split('?').next().unwrap_or(target).to_string();
    if method.is_empty() || path.is_empty() {
        return Err("malformed request line".to_string());
    }

    let mut content_length = 0usize;
    let mut origin = None;
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            let name = name.trim();
            if name.eq_ignore_ascii_case("content-length") {
                content_length = value
                    .trim()
                    .parse::<usize>()
                    .map_err(|_| "invalid content-length".to_string())?;
            } else if name.eq_ignore_ascii_case("origin") && origin.is_none() {
                let value = value.trim();
                if !value.is_empty() {
                    origin = Some(value.to_string());
                }
            }
        }
    }
    if content_length > MAX_BODY {
        return Err("request body too large".to_string());
    }
    Ok(Head { method: method.to_string(), path, content_length, origin })
}

const LOOPBACK_ORIGINS: [&str; 6] = [
    "http://localhost",
    "https://localhost",
    "http://127.0.0.1",
    "https://127.0.0.1",
    "http://[::1]",
    "https://[::1]",
];
const TAURI_ORIGINS: [&str; 3] = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];

/// True only for a bare loopback origin with an optional non-zero port, or an exact bare Tauri webview origin.
pub fn is_local_origin(origin: &str) -> bool {
    if TAURI_ORIGINS.contains(&origin) { return true; }
    let Some(rest) = LOOPBACK_ORIGINS
        .iter()
        .find_map(|base| origin.strip_prefix(*base))
    else {
        return false;
    };
    if rest.is_empty() {
        return true;
    }
    let Some(port) = rest.strip_prefix(':') else {
        return false;
    };
    !port.is_empty()
        && port.len() <= 5
        && port.bytes().all(|byte| byte.is_ascii_digit())
        && port.parse::<u16>().is_ok_and(|value| value != 0)
}

/// `Vary: Origin` always; `Access-Control-Allow-Origin` only for loopback.
fn cors_headers(cors_origin: Option<&str>) -> String {
    let mut headers = String::from("Vary: Origin\r\n");
    if let Some(origin) = cors_origin.filter(|origin| is_local_origin(origin)) {
        headers.push_str(&format!("Access-Control-Allow-Origin: {origin}\r\n"));
    }
    headers
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        409 => "Conflict",
        413 => "Payload Too Large",
        429 => "Too Many Requests",
        500 => "Internal Server Error",
        502 => "Bad Gateway",
        503 => "Service Unavailable",
        _ => "Internal Server Error",
    }
}

pub fn write_json(
    stream: &mut TcpStream,
    status: u16,
    body: &str,
    cors_origin: Option<&str>,
) -> io::Result<()> {
    let head = format!(
        "HTTP/1.1 {} {}\r\n\
         Content-Type: application/json; charset=utf-8\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         {}\
         Connection: close\r\n\r\n",
        status,
        reason(status),
        body.len(),
        cors_headers(cors_origin)
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}

/// CORS preflight: 204 with no body.
pub fn write_no_content(stream: &mut TcpStream, cors_origin: Option<&str>) -> io::Result<()> {
    let head = format!(
        "HTTP/1.1 204 No Content\r\n\
         {}\
         Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type\r\n\
         Access-Control-Max-Age: 86400\r\n\
         Content-Length: 0\r\n\
         Connection: close\r\n\r\n",
        cors_headers(cors_origin)
    );
    stream.write_all(head.as_bytes())?;
    stream.flush()
}

/// First SSE bytes: headers only, flushed before the meta event.
pub fn begin_sse(stream: &mut TcpStream, cors_origin: Option<&str>) -> io::Result<()> {
    begin_sse_with_receipt(stream, cors_origin, None)
}

pub(crate) fn sse_head(cors_origin: Option<&str>, creation_revision: Option<&str>) -> String {
    let receipt = creation_revision.filter(|value| (20..=128).contains(&value.len()) &&
        value.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_')))
        .map(|value| format!("X-Forma-Creation-Revision: {value}\r\nAccess-Control-Expose-Headers: X-Forma-Creation-Revision\r\n"))
        .unwrap_or_default();
    format!(
        "HTTP/1.1 200 OK\r\n\
         Content-Type: text/event-stream; charset=utf-8\r\n\
         Cache-Control: no-cache, no-transform\r\n\
         Connection: close\r\n\
         X-Accel-Buffering: no\r\n\
         {}{}\r\n",
        cors_headers(cors_origin), receipt
    )
}

pub(crate) fn begin_sse_with_receipt(stream: &mut TcpStream, cors_origin: Option<&str>, creation_revision: Option<&str>) -> io::Result<()> {
    stream.write_all(sse_head(cors_origin, creation_revision).as_bytes())?;
    stream.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_get_request() {
        let head = parse_head("GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            .expect("valid get");
        assert_eq!(head.method, "GET");
        assert_eq!(head.path, "/api/health");
        assert_eq!(head.content_length, 0);
        assert_eq!(head.origin, None);
    }

    #[test]
    fn parses_post_target_and_body_length() {
        let head = parse_head(
            "POST /api/stream?trace=1 HTTP/1.1\r\nHost: x\r\ncontent-length: 42\r\n\r\n",
        )
        .expect("valid post");
        assert_eq!(head.method, "POST");
        assert_eq!(head.path, "/api/stream");
        assert_eq!(head.content_length, 42);
    }

    #[test]
    fn rejects_malformed_heads() {
        assert!(parse_head("").is_err());
        assert!(parse_head("GET\r\n\r\n").is_err());
        assert!(parse_head("POST /api/stream HTTP/1.1\r\ncontent-length: nope\r\n\r\n").is_err());
        let huge = format!(
            "POST /api/stream HTTP/1.1\r\ncontent-length: {}\r\n\r\n",
            MAX_BODY + 1
        );
        assert!(parse_head(&huge).is_err());
    }

    #[test]
    fn parses_origin_header_case_insensitively() {
        let head = parse_head(
            "OPTIONS /api/live HTTP/1.1\r\nHost: x\r\nOrigin: http://localhost:5173\r\n\r\n",
        )
        .expect("valid options");
        assert_eq!(head.origin.as_deref(), Some("http://localhost:5173"));
        let lower = parse_head("GET / HTTP/1.1\r\norigin:  https://127.0.0.1:8443  \r\n\r\n")
            .expect("valid get");
        assert_eq!(lower.origin.as_deref(), Some("https://127.0.0.1:8443"));
        let empty = parse_head("GET / HTTP/1.1\r\nOrigin:   \r\n\r\n").expect("empty origin");
        assert_eq!(empty.origin, None);
        assert_eq!(parse_head("GET / HTTP/1.1\r\n\r\n").expect("no origin").origin, None);
    }

    #[test]
    fn accepts_bare_and_ported_loopback_origins() {
        for origin in [
            "http://localhost", "https://localhost", "http://localhost:5173", "http://127.0.0.1", "https://127.0.0.1:8443",
            "http://[::1]", "https://[::1]:3000", "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost",
        ] {
            assert!(is_local_origin(origin), "should accept {origin}");
        }
    }

    #[test]
    fn rejects_foreign_spoofed_and_malformed_origins() {
        for origin in [
            "*", "null", "", "https://evil.com", "http://localhost.evil.com", "http://127.0.0.1/path", "http://user@localhost",
            "http://localhost:", "http://localhost:0", "http://localhost:65536", "http://localhost:123456", "http://localhost:12ab",
            "ftp://localhost", "HTTP://LOCALHOST", " http://localhost", "tauri://localhost.evil.com", "tauri://localhost:1234",
            "http://tauri.localhost/path", "http://tauri.localhost:1234", "https://tauri.localhost/", " https://tauri.localhost",
            "http://tauri.localhost.evil.com", "http://evil.tauri.localhost", "tauri://localhost/", "TAURI://localhost",
        ] {
            assert!(!is_local_origin(origin), "should reject {origin}");
        }
    }
}

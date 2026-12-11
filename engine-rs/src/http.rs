//! Minimal HTTP/1.1 request reader and response writers (std only).
//!
//! Every response is `Connection: close`; SSE bodies stream until done,
//! with CORS enabled so the Vite dev server can call the engine directly.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;

pub const MAX_BODY: usize = 1_048_576;
const MAX_HEAD: usize = 16_384;

pub struct Request {
    pub method: String,
    pub path: String,
    pub body: String,
}

pub struct Head {
    pub method: String,
    pub path: String,
    pub content_length: usize,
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
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "connection closed before a request arrived",
            ));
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
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                content_length = value
                    .trim()
                    .parse::<usize>()
                    .map_err(|_| "invalid content-length".to_string())?;
            }
        }
    }
    if content_length > MAX_BODY {
        return Err("request body too large".to_string());
    }
    Ok(Head {
        method: method.to_string(),
        path,
        content_length,
    })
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
        413 => "Payload Too Large",
        429 => "Too Many Requests",
        500 => "Internal Server Error",
        502 => "Bad Gateway",
        503 => "Service Unavailable",
        _ => "Internal Server Error",
    }
}

pub fn write_json(stream: &mut TcpStream, status: u16, body: &str) -> io::Result<()> {
    let head = format!(
        "HTTP/1.1 {} {}\r\n\
         Content-Type: application/json; charset=utf-8\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Connection: close\r\n\r\n",
        status,
        reason(status),
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}

/// CORS preflight: 204 with no body.
pub fn write_no_content(stream: &mut TcpStream) -> io::Result<()> {
    let head = "HTTP/1.1 204 No Content\r\n\
                Access-Control-Allow-Origin: *\r\n\
                Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS\r\n\
                Access-Control-Allow-Headers: Content-Type\r\n\
                Access-Control-Max-Age: 86400\r\n\
                Content-Length: 0\r\n\
                Connection: close\r\n\r\n";
    stream.write_all(head.as_bytes())?;
    stream.flush()
}

/// First SSE bytes: headers only, flushed before the meta event.
pub fn begin_sse(stream: &mut TcpStream) -> io::Result<()> {
    let head = "HTTP/1.1 200 OK\r\n\
                Content-Type: text/event-stream; charset=utf-8\r\n\
                Cache-Control: no-cache, no-transform\r\n\
                Connection: close\r\n\
                X-Accel-Buffering: no\r\n\
                Access-Control-Allow-Origin: *\r\n\r\n";
    stream.write_all(head.as_bytes())?;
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
}

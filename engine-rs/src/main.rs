//! forma-engine — zero-dependency OpenUI Lang SSE streaming & local bridge engine.
//!
//! `cargo run --manifest-path engine-rs/Cargo.toml`
//! Binds 127.0.0.1:4319 (override with FORMA_RUST_PORT).

mod disk;
mod disk_scan;
mod disk_scan_labels;
mod env_config;
mod git;
mod git_discover;
mod guard;
mod github;
mod github_cfg;
mod github_oauth;
mod google_api;
mod google_oauth;
mod http;
mod json;
mod live;
mod monid;
mod process_util;
mod provider_models;
#[cfg(test)]
mod sse;
mod system;
mod system_brands;
mod system_icons;
mod system_parse;

use std::env;
use std::io;
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

const DEFAULT_PORT: u16 = 4319;
const NOT_FOUND: &str = r#"{"ok":false,"error":"not_found"}"#;
const METHOD_NOT_ALLOWED: &str = r#"{"ok":false,"error":"method_not_allowed"}"#;

fn main() {
    let port = env::var("FORMA_RUST_PORT")
        .ok()
        .and_then(|value| value.trim().parse::<u16>().ok())
        .unwrap_or(DEFAULT_PORT);
    let listener = match TcpListener::bind(("127.0.0.1", port)) {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("forma-engine: cannot bind 127.0.0.1:{port}: {error}");
            std::process::exit(1);
        }
    };
    guard::watch_parent_from_env();
    println!(
        "forma-engine v{} listening on http://127.0.0.1:{port}",
        env!("CARGO_PKG_VERSION")
    );
    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                std::thread::spawn(move || {
                    if let Err(error) = handle(stream) {
                        eprintln!("forma-engine: connection error: {error}");
                    }
                });
            }
            Err(error) => eprintln!("forma-engine: accept error: {error}"),
        }
    }
}

/// Peek the HTTP/1.1 request line without consuming bytes so `http::read_request`
/// stays intact while endpoints can inspect `?query` parameters.
fn peek_query(stream: &TcpStream) -> Option<String> {
    let mut buf = [0u8; 8192];
    for attempt in 0..8 {
        let n = stream.peek(&mut buf).ok()?;
        if n == 0 {
            return None;
        }
        if let Some(pos) = buf[..n].iter().position(|&b| b == b'\n') {
            let line = std::str::from_utf8(&buf[..pos]).ok()?;
            let target = line.split_whitespace().nth(1)?;
            return target.split_once('?').map(|(_, q)| q.to_string());
        }
        if n == buf.len() {
            break;
        }
        if attempt < 7 {
            std::thread::sleep(Duration::from_millis(1));
        }
    }
    None
}

fn handle(mut stream: TcpStream) -> io::Result<()> {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let query = peek_query(&stream);
    let request = http::read_request(&stream)?;
    if let Some(res) = guard::screen(&mut stream, &request) {
        return res;
    }
    let cors_origin = request.origin.as_deref().filter(|origin| http::is_local_origin(origin));
    if request.method != "OPTIONS" {
        if let Some(res) = git::handle_route(&mut stream, &request.method, &request.path, query.as_deref(), &request.body, cors_origin) {
            return res;
        }
        if let Some(res) = github::handle_route(&mut stream, &request.method, &request.path, query.as_deref(), &request.body, cors_origin) {
            return res;
        }
        if let Some(res) = google_api::handle_route(&mut stream, &request.method, &request.path, query.as_deref(), &request.body, cors_origin) {
            return res;
        }
        if request.method == "GET" && request.path == "/api/system/disk" {
            return disk::handle_disk_status_with_query(&mut stream, query.as_deref(), cors_origin);
        }
        if request.path == "/api/system/icon" {
            return if request.method == "GET" {
                system_icons::handle_icon_request(&mut stream, query.as_deref(), cors_origin)
            } else {
                http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED, cors_origin)
            };
        }
        if let Some(res) = system::handle_route(&mut stream, &request.method, &request.path, &request.body, cors_origin) {
            return res;
        }
    }
    match (request.method.as_str(), request.path.as_str()) {
        ("OPTIONS", _) => http::write_no_content(&mut stream, cors_origin),
        ("GET", "/api/health") | ("GET", "/") => {
            http::write_json(&mut stream, 200, &health_json(), cors_origin)
        }
        ("GET", "/api/live/status") => live::handle_status(&mut stream, cors_origin),
        ("POST", "/api/live") => live::handle_stream(&mut stream, &request.body, cors_origin),
        ("POST", "/api/live/config") => {
            live::handle_set_config(&mut stream, &request.body, cors_origin)
        }
        ("DELETE", "/api/live/config") => live::handle_clear_config(&mut stream, cors_origin),
        ("GET", "/api/monid/status") => monid::handle_status(&mut stream, cors_origin),
        ("POST", "/api/monid/config") => monid::handle_config(&mut stream, &request.body, cors_origin),
        ("DELETE", "/api/monid/config") => monid::handle_clear_config(&mut stream, cors_origin),
        ("POST", "/api/monid/discover") => monid::handle_discover(&mut stream, &request.body, cors_origin),
        ("POST", "/api/monid/inspect") => monid::handle_inspect(&mut stream, &request.body, cors_origin),
        ("POST", "/api/monid/run") => monid::handle_run(&mut stream, &request.body, cors_origin),
        ("GET", path) if path.starts_with("/api/monid/runs/") => {
            monid::handle_run_get(&mut stream, &path["/api/monid/runs/".len()..], cors_origin)
        }
        ("POST", path) if path.starts_with("/api/monid/runs/") && path.ends_with("/stop") => {
            let inner = &path["/api/monid/runs/".len()..path.len() - "/stop".len()];
            monid::handle_run_stop(&mut stream, inner, cors_origin)
        }
        (_, "/api/live") | (_, "/api/live/status") | (_, "/api/live/config") => {
            http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED, cors_origin)
        }
        (_, "/api/monid/status")
        | (_, "/api/monid/discover")
        | (_, "/api/monid/inspect")
        | (_, "/api/monid/run")
        | (_, "/api/monid/config") => {
            http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED, cors_origin)
        }
        _ => http::write_json(&mut stream, 404, NOT_FOUND, cors_origin),
    }
}

fn health_json() -> String {
    format!(
        r#"{{"ok":true,"engine":"forma-rust","version":"{}"}}"#,
        env!("CARGO_PKG_VERSION")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_payload_matches_the_public_contract() {
        assert_eq!(
            health_json(),
            r#"{"ok":true,"engine":"forma-rust","version":"1.0.2"}"#
        );
    }
}

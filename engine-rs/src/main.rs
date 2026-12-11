//! forma-engine — zero-dependency OpenUI Lang SSE streaming engine.
//!
//! `cargo run --manifest-path engine-rs/Cargo.toml`
//! Binds 127.0.0.1:4319 (override with FORMA_RUST_PORT).

mod http;
mod json;
mod scenarios;
mod sse;
mod workspaces;

use std::env;
use std::io::{self, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

const DEFAULT_PORT: u16 = 4319;
const WORKSPACES_PREFIX: &str = "/api/workspaces/";
const BAD_REQUEST: &str = r#"{"ok":false,"error":"invalid_json"}"#;
const NOT_FOUND: &str = r#"{"ok":false,"error":"not_found"}"#;
const UNKNOWN_PATCH: &str = r#"{"ok":false,"error":"unknown_patch"}"#;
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
    let data_dir = env::var("FORMA_DATA_DIR")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(".forma-data"));
    let store = Arc::new(workspaces::WorkspaceStore::new(data_dir));
    println!(
        "forma-engine v{} listening on http://127.0.0.1:{port}",
        env!("CARGO_PKG_VERSION")
    );
    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                let store = Arc::clone(&store);
                std::thread::spawn(move || {
                    if let Err(error) = handle(stream, &store) {
                        eprintln!("forma-engine: connection error: {error}");
                    }
                });
            }
            Err(error) => eprintln!("forma-engine: accept error: {error}"),
        }
    }
}

fn handle(mut stream: TcpStream, store: &workspaces::WorkspaceStore) -> io::Result<()> {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let request = http::read_request(&stream)?;
    match (request.method.as_str(), request.path.as_str()) {
        ("OPTIONS", _) => http::write_no_content(&mut stream),
        ("GET", "/api/health") | ("GET", "/") => {
            http::write_json(&mut stream, 200, &health_json())
        }
        ("GET", "/api/scenarios") => {
            http::write_json(&mut stream, 200, &scenarios::scenarios_json())
        }
        ("GET", "/api/workspaces") => http::write_json(&mut stream, 200, &store.list_json()),
        ("POST", "/api/workspaces") => {
            respond_store(&mut stream, store.upsert_from_body(&request.body))
        }
        ("DELETE", path) if path.starts_with(WORKSPACES_PREFIX) => {
            let id = &path[WORKSPACES_PREFIX.len()..];
            respond_store(&mut stream, store.delete(id))
        }
        ("POST", "/api/stream") => stream_scenario(&mut stream, &request.body),
        ("POST", "/api/patch") => stream_patch(&mut stream, &request.body),
        (_, "/api/workspaces") => http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED),
        (_, "/api/stream") | (_, "/api/patch") => {
            http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED)
        }
        _ => http::write_json(&mut stream, 404, NOT_FOUND),
    }
}

fn respond_store(
    stream: &mut TcpStream,
    result: Result<String, &'static str>,
) -> io::Result<()> {
    match result {
        Ok(body) => http::write_json(stream, 200, &body),
        Err(_) => http::write_json(stream, 400, BAD_REQUEST),
    }
}

fn health_json() -> String {
    format!(
        r#"{{"ok":true,"engine":"forma-rust","version":"{}","scenarios":{}}}"#,
        env!("CARGO_PKG_VERSION"),
        scenarios::SCENARIOS.len()
    )
}

fn delay_for(payload: &json::Json, default_ms: f64) -> u64 {
    let requested = payload
        .get("delayMs")
        .and_then(json::Json::as_f64)
        .unwrap_or(default_ms);
    sse::clamp_delay(Some(requested))
}

fn stream_scenario(stream: &mut TcpStream, body: &str) -> io::Result<()> {
    let Some(payload) = json::Json::parse(body).ok() else {
        return http::write_json(stream, 400, BAD_REQUEST);
    };
    let scenario_id = payload
        .get("scenarioId")
        .and_then(json::Json::as_str)
        .unwrap_or("");
    let prompt = payload
        .get("prompt")
        .and_then(json::Json::as_str)
        .unwrap_or("");
    let delay = delay_for(&payload, 18.0);
    let (id, title, program) = scenarios::resolve_program(scenario_id, prompt);
    stream_program(stream, id, title, program, delay)
}

fn stream_patch(stream: &mut TcpStream, body: &str) -> io::Result<()> {
    let Some(payload) = json::Json::parse(body).ok() else {
        return http::write_json(stream, 400, BAD_REQUEST);
    };
    let patch_id = payload
        .get("patchId")
        .and_then(json::Json::as_str)
        .unwrap_or("");
    let delay = delay_for(&payload, 14.0);
    match scenarios::resolve_patch(patch_id) {
        Some((id, title, program)) => stream_program(stream, id, title, program, delay),
        None => http::write_json(stream, 404, UNKNOWN_PATCH),
    }
}

fn stream_program(
    stream: &mut TcpStream,
    id: &str,
    title: &str,
    program: &str,
    delay: u64,
) -> io::Result<()> {
    http::begin_sse(stream)?;
    let meta = sse::meta_event(&sse::Meta {
        id,
        title,
        total_lines: program.lines().count(),
    });
    stream.write_all(meta.as_bytes())?;
    stream.flush()?;
    sse::write_program(stream, program, delay)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_payload_matches_the_public_contract() {
        assert_eq!(
            health_json(),
            r#"{"ok":true,"engine":"forma-rust","version":"0.1.0","scenarios":3}"#
        );
    }
}

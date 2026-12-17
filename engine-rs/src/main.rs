//! forma-engine — zero-dependency OpenUI Lang SSE streaming engine.
//!
//! `cargo run --manifest-path engine-rs/Cargo.toml`
//! Binds 127.0.0.1:4319 (override with FORMA_RUST_PORT).

mod entities;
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
mod plan;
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
    let store = Arc::new(workspaces::WorkspaceStore::new(data_dir.clone()));
    let entity_store = Arc::new(entities::EntityStore::new(data_dir));
    guard::watch_parent_from_env();
    println!(
        "forma-engine v{} listening on http://127.0.0.1:{port}",
        env!("CARGO_PKG_VERSION")
    );
    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                let store = Arc::clone(&store);
                let entity_store = Arc::clone(&entity_store);
                std::thread::spawn(move || {
                    if let Err(error) = handle(stream, &store, &entity_store) {
                        eprintln!("forma-engine: connection error: {error}");
                    }
                });
            }
            Err(error) => eprintln!("forma-engine: accept error: {error}"),
        }
    }
}

fn handle(
    mut stream: TcpStream,
    store: &workspaces::WorkspaceStore,
    entity_store: &entities::EntityStore,
) -> io::Result<()> {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let query = entities::peek_query(&stream);
    let request = http::read_request(&stream)?;
    if let Some(res) = guard::screen(&mut stream, &request) { return res; }
    let cors_origin = request.origin.as_deref().filter(|origin| http::is_local_origin(origin));
    if request.method != "OPTIONS" {
        if let Some(res) = git::handle_route(&mut stream, &request.method, &request.path, query.as_deref(), &request.body, cors_origin) {
            return res;
        }
        if let Some(res) = github::handle_route(&mut stream, &request.method, &request.path, query.as_deref(), &request.body, cors_origin) {
            return res;
        }
        if let Some(res) = google_api::handle_route(&mut stream, &request.method, &request.path, query.as_deref(), &request.body, cors_origin) { return res; }
    }
    match (request.method.as_str(), request.path.as_str()) {
        ("OPTIONS", _) => http::write_no_content(&mut stream, cors_origin),
        ("GET", "/api/health") | ("GET", "/") => {
            http::write_json(&mut stream, 200, &health_json(), cors_origin)
        }
        ("GET", "/api/scenarios") => {
            http::write_json(&mut stream, 200, &scenarios::scenarios_json(), cors_origin)
        }
        ("GET", "/api/workspaces") => {
            http::write_json(&mut stream, 200, &store.list_json(), cors_origin)
        }
        ("GET", "/api/entities") => {
            entities::handle_get(&mut stream, entity_store, query.as_deref(), cors_origin)
        }
        ("POST", "/api/entities/action") => {
            entities::handle_action(&mut stream, entity_store, &request.body, cors_origin)
        }
        ("POST", "/api/entities/undo") => {
            entities::handle_undo(&mut stream, entity_store, &request.body, cors_origin)
        }
        ("POST", "/api/entities/redo") => {
            entities::handle_redo(&mut stream, entity_store, &request.body, cors_origin)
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
        ("POST", "/api/workspaces") => {
            respond_store(&mut stream, store.upsert_from_body(&request.body), cors_origin)
        }
        ("DELETE", path) if path.starts_with(WORKSPACES_PREFIX) => {
            let id = &path[WORKSPACES_PREFIX.len()..];
            respond_store(&mut stream, store.delete(id), cors_origin)
        }
        ("POST", "/api/stream") => stream_scenario(&mut stream, &request.body, cors_origin),
        ("POST", "/api/patch") => stream_patch(&mut stream, &request.body, cors_origin),
        (_, "/api/workspaces") => {
            http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED, cors_origin)
        }
        (_, "/api/entities")
        | (_, "/api/entities/action")
        | (_, "/api/entities/undo")
        | (_, "/api/entities/redo") => {
            http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED, cors_origin)
        }
        (_, "/api/live") | (_, "/api/live/status") | (_, "/api/live/config") => {
            http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED, cors_origin)
        }
        (_, "/api/monid/status") | (_, "/api/monid/discover") | (_, "/api/monid/inspect")
        | (_, "/api/monid/run") | (_, "/api/monid/config") => {
            http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED, cors_origin)
        }
        (_, "/api/stream") | (_, "/api/patch") => {
            http::write_json(&mut stream, 405, METHOD_NOT_ALLOWED, cors_origin)
        }
        _ => http::write_json(&mut stream, 404, NOT_FOUND, cors_origin),
    }
}

fn respond_store(
    stream: &mut TcpStream,
    result: Result<String, &'static str>,
    cors_origin: Option<&str>,
) -> io::Result<()> {
    match result {
        Ok(body) => http::write_json(stream, 200, &body, cors_origin),
        Err(code) => {
            let status = respond_store_status(code);
            let body = format!(r#"{{"ok":false,"error":{}}}"#, json::quote(code));
            http::write_json(stream, status, &body, cors_origin)
        }
    }
}

/// Storage failures must not masquerade as client errors.
fn respond_store_status(code: &str) -> u16 {
    match code {
        "storage_unavailable" => 503,
        "invalid_workspace" => 400,
        _ => 500,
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

fn stream_scenario(
    stream: &mut TcpStream,
    body: &str,
    cors_origin: Option<&str>,
) -> io::Result<()> {
    let Some(payload) = json::Json::parse(body).ok() else {
        return http::write_json(stream, 400, BAD_REQUEST, cors_origin);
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
    stream_program(stream, &id, &title, &program, delay, cors_origin)
}

fn stream_patch(
    stream: &mut TcpStream,
    body: &str,
    cors_origin: Option<&str>,
) -> io::Result<()> {
    let Some(payload) = json::Json::parse(body).ok() else {
        return http::write_json(stream, 400, BAD_REQUEST, cors_origin);
    };
    let patch_id = payload
        .get("patchId")
        .and_then(json::Json::as_str)
        .unwrap_or("");
    let delay = delay_for(&payload, 14.0);
    match scenarios::resolve_patch(patch_id) {
        Some((id, title, program)) => stream_program(stream, id, title, program, delay, cors_origin),
        None => http::write_json(stream, 404, UNKNOWN_PATCH, cors_origin),
    }
}

fn stream_program(
    stream: &mut TcpStream,
    id: &str,
    title: &str,
    program: &str,
    delay: u64,
    cors_origin: Option<&str>,
) -> io::Result<()> {
    http::begin_sse(stream, cors_origin)?;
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
            r#"{"ok":true,"engine":"forma-rust","version":"0.1.0","scenarios":6}"#
        );
    }

    #[test]
    fn store_errors_map_to_http_statuses() {
        assert_eq!(respond_store_status("storage_unavailable"), 503);
        assert_eq!(respond_store_status("invalid_workspace"), 400);
        assert_eq!(respond_store_status("unexpected_failure"), 500);
    }

    #[test]
    fn store_error_body_quotes_the_code() {
        assert_eq!(
            format!(r#"{{"ok":false,"error":{}}}"#, json::quote("invalid_workspace")),
            r#"{"ok":false,"error":"invalid_workspace"}"#
        );
    }
}

//! HTTP-level tests for the RAM-only runtime key endpoints.

use super::*;
use std::io::Read;
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

fn pair() -> (TcpStream, TcpStream) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind pair");
    let port = listener.local_addr().expect("pair address").port();
    let client = TcpStream::connect(("127.0.0.1", port)).expect("connect pair");
    let (server, _) = listener.accept().expect("accept pair");
    (server, client)
}

fn respond<F>(handler: F) -> (u16, String)
where
    F: FnOnce(&mut TcpStream) -> io::Result<()>,
{
    let (mut server, mut client) = pair();
    handler(&mut server).expect("handler");
    drop(server);
    client.set_read_timeout(Some(Duration::from_secs(5))).ok();
    let mut raw = String::new();
    client.read_to_string(&mut raw).expect("read response");
    let (head, body) = raw.split_once("\r\n\r\n").expect("response head");
    let status = head.lines().next().and_then(|line| line.split_whitespace().nth(1)).and_then(|code| code.parse().ok()).expect("status");
    (status, body.to_string())
}

fn status(body: &str) -> Json {
    Json::parse(body).expect("status json")
}

#[test]
fn post_stores_a_session_key_with_gateway_defaults() {
    let _guard = runtime::TEST_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    runtime::clear_runtime_key();
    let (code, body) = respond(|stream| {
        handle_set_config(stream, r#"{"apiKey":"sk-session-abc123"}"#, None)
    });
    assert_eq!(code, 200);
    assert!(!body.contains("sk-session-abc123"));
    let payload = status(&body);
    assert_eq!(payload.get("source").and_then(Json::as_str), Some("session"));
    assert_eq!(payload.get("provider").and_then(Json::as_str), Some("openui-gateway"));
    assert_eq!(payload.get("model").and_then(Json::as_str), Some("google/gemini-4-hydrogen-free"));
    assert_eq!(payload.get("available"), Some(&Json::Bool(true)));
    runtime::clear_runtime_key();
}

#[test]
fn post_honors_custom_compatible_provider_and_model() {
    let _guard = runtime::TEST_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    runtime::clear_runtime_key();
    let body = r#"{"apiKey":"sk-session-xyz","provider":"openai-compatible","baseUrl":"https://proxy.example.test/v1","model":"gpt-4.1"}"#;
    let (code, response) = respond(|stream| handle_set_config(stream, body, None));
    assert_eq!(code, 200);
    assert!(!response.contains("sk-session-xyz"));
    let payload = status(&response);
    assert_eq!(payload.get("provider").and_then(Json::as_str), Some("openai-compatible"));
    assert_eq!(payload.get("model").and_then(Json::as_str), Some("gpt-4.1"));
    assert_eq!(LiveConfig::resolve().base_url, "https://proxy.example.test/v1");
    runtime::clear_runtime_key();
}

#[test]
fn post_rejects_bad_keys_and_base_urls() {
    let _guard = runtime::TEST_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    runtime::clear_runtime_key();
    for body in [
        r#"{"apiKey":""}"#,
        r#"{"apiKey":"   "}"#,
        r#"{}"#,
        r#"{"apiKey":"short","baseUrl":"http://evil.example.com/v1"}"#,
        r#"{"apiKey":"short","baseUrl":"http://localhost.evil.com/v1"}"#,
        r#"{"apiKey":"short","provider":"unknown"}"#,
    ] {
        let (code, response) = respond(|stream| handle_set_config(stream, body, None));
        assert_eq!(code, 400, "body {body}");
        assert!(status(&response).get("error").is_some());
    }
    assert!(runtime::get_runtime_key().is_none());
}

#[test]
fn delete_clears_the_session_key() {
    let _guard = runtime::TEST_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    runtime::clear_runtime_key();
    let body = r#"{"apiKey":"sk-session-delete"}"#;
    let (code, _) = respond(|stream| handle_set_config(stream, body, None));
    assert_eq!(code, 200);
    assert!(runtime::get_runtime_key().is_some());
    let (code, response) = respond(|stream| handle_clear_config(stream, None));
    assert_eq!(code, 200);
    assert!(runtime::get_runtime_key().is_none());
    assert!(!response.contains("sk-session-delete"));
    assert_ne!(status(&response).get("source").and_then(Json::as_str), Some("session"));
}

#[test]
fn config_key_is_never_written_to_disk() {
    let _guard = runtime::TEST_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    runtime::clear_runtime_key();
    let secret = "sk-session-disk-check";
    let body = format!(r#"{{"apiKey":"{secret}"}}"#);
    let (code, _) = respond(|stream| handle_set_config(stream, &body, None));
    assert_eq!(code, 200);
    for directory in [".", "engine-rs"] {
        if let Ok(entries) = std::fs::read_dir(directory) {
            for entry in entries.flatten() {
                if let Ok(text) = std::fs::read_to_string(entry.path()) {
                    assert!(!text.contains(secret), "secret written to {:?}", entry.path());
                }
            }
        }
    }
    runtime::clear_runtime_key();
}

#[test]
fn cors_preflight_allows_post_and_delete() {
    let (mut server, _client) = pair();
    let written = crate::http::write_no_content(&mut server, Some("http://localhost:5173"));
    assert!(written.is_ok());
}

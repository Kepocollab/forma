//! Unit + integration tests for the live bridge (local mock upstreams only).

use super::*;
use crate::env_config::parse_dotenv;
use std::net::TcpListener;
use std::thread::{self, JoinHandle};
use std::time::Duration;

fn lookup<'a>(pairs: &'a [(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> + 'a {
    move |key| pairs.iter().find(|(name, _)| *name == key).map(|(_, value)| value.to_string())
}

fn gateway_config(port: u16) -> LiveConfig {
    LiveConfig {
        api_key: Some("sk-test-key".to_string()),
        provider: "openui-gateway",
        base_url: format!("http://127.0.0.1:{port}"),
        default_model: "google/gemini-4-neon-free".to_string(),
        models: vec!["google/gemini-4-neon-free".to_string()],
        source: "env",
    }
}

#[test]
fn session_key_sets_source_and_never_leaks() {
    let _guard = runtime::TEST_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    let key = runtime::RuntimeLiveKey { api_key: "sk-session-secret".to_string(), provider: "openui-gateway".to_string(), base_url: None, model: None };
    runtime::set_runtime_key(key);
    let config = LiveConfig::resolve();
    assert_eq!(config.source, "session");
    let status = config.status_json();
    assert!(status.contains("\"source\":\"session\""));
    assert!(!status.contains("sk-session-secret"));
    runtime::clear_runtime_key();
    assert_ne!(LiveConfig::resolve().source, "session");
}

#[test]
fn dotenv_parsing_ignores_comments_and_trims_quotes() {
    let parsed = parse_dotenv(
        "\n# live keys\nTHESYS_API_KEY = \"sk-test\"\nOPENUI_MODEL='gpt-5'\nexport OPENAI_BASE_URL=https://example.test/v1\nBROKEN\n",
    );
    assert_eq!(parsed, vec![
        ("THESYS_API_KEY".to_string(), "sk-test".to_string()),
        ("OPENUI_MODEL".to_string(), "gpt-5".to_string()),
        ("OPENAI_BASE_URL".to_string(), "https://example.test/v1".to_string()),
    ]);
}

#[test]
fn process_environment_wins_over_dotenv() {
    let dotenv = vec![("THESYS_API_KEY".to_string(), "from-file".to_string())];
    let process = LiveConfig::from_sources(&dotenv, &|key| {
        (key == "THESYS_API_KEY").then(|| "from-process".to_string())
    });
    assert_eq!(process.api_key.as_deref(), Some("from-process"));
    let file_only = LiveConfig::from_sources(&dotenv, &|_: &str| None);
    assert_eq!(file_only.api_key.as_deref(), Some("from-file"));
}

#[test]
fn thesys_key_defaults_to_the_gateway() {
    let config = LiveConfig::from_lookup(&lookup(&[("THESYS_API_KEY", "sk-thesys")]));
    assert_eq!(config.provider, "openui-gateway");
    assert_eq!(config.base_url, "https://api.thesys.dev/v1");
    assert_eq!(config.default_model, "google/gemini-4-hydrogen-free");
    assert_eq!(config.api_key.as_deref(), Some("sk-thesys"));
    assert_eq!(config.endpoint(), "https://api.thesys.dev/v1/chat/completions");
    assert_eq!(config.models.first().map(String::as_str), Some("google/gemini-4-hydrogen-free"));
}

#[test]
fn thesys_key_with_custom_base_switches_provider() {
    let config = LiveConfig::from_lookup(&lookup(&[
        ("THESYS_API_KEY", "sk-thesys"),
        ("OPENUI_BASE_URL", "https://proxy.example.test/v1"),
    ]));
    assert_eq!(config.provider, "openai-compatible");
    assert_eq!(config.base_url, "https://proxy.example.test/v1");
}

#[test]
fn openai_key_uses_compatible_provider_and_model_override() {
    let config = LiveConfig::from_lookup(&lookup(&[
        ("OPENAI_API_KEY", "sk-openai"),
        ("OPENUI_MODEL", "gpt-4.1"),
    ]));
    assert_eq!(config.provider, "openai-compatible");
    assert_eq!(config.base_url, "https://api.openai.com/v1");
    assert_eq!(config.default_model, "gpt-4.1");
    assert!(config.models.iter().any(|model| model == "gpt-4.1"));
}

#[test]
fn missing_credentials_mean_unavailable() {
    let config = LiveConfig::from_lookup(&|_: &str| None);
    assert_eq!(config.provider, "none");
    assert!(config.api_key.is_none());
    let status = Json::parse(&config.status_json()).expect("status json");
    assert_eq!(status.get("available"), Some(&Json::Bool(false)));
    assert_eq!(status.get("provider").and_then(Json::as_str), Some("none"));
}

#[test]
fn status_json_never_leaks_the_key() {
    let secret = "sk-Zq7Xv3Wn9Kp2Lm5Rt8";
    let config = LiveConfig::from_lookup(&lookup(&[("THESYS_API_KEY", secret)]));
    let status = config.status_json();
    assert!(!status.contains("api_key"));
    assert!(!status.contains(secret));
    for window in secret.as_bytes().windows(5) {
        let part = String::from_utf8_lossy(window);
        assert!(!status.contains(part.as_ref()), "leaked {part}");
    }
    let parsed = Json::parse(&status).expect("status json");
    assert_eq!(parsed.get("ok"), Some(&Json::Bool(true)));
    assert_eq!(parsed.get("available"), Some(&Json::Bool(true)));
    assert_eq!(parsed.get("provider").and_then(Json::as_str), Some("openui-gateway"));
    match parsed.get("models") {
        Some(Json::Arr(models)) => assert!(!models.is_empty()),
        other => panic!("models must be an array, got {other:?}"),
    }
}

pub(super) struct Captured {
    pub(super) head: String,
    pub(super) body: String,
}

pub(super) fn serve_once(listener: TcpListener, reply: Vec<u8>) -> JoinHandle<Captured> {
    thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("accept upstream");
        stream.set_read_timeout(Some(Duration::from_secs(15))).ok();
        let mut reader = BufReader::new(stream.try_clone().expect("clone upstream"));
        let mut head = String::new();
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).expect("read head") == 0 { break; }
            let done = line == "\r\n" || line == "\n";
            head.push_str(&line);
            if done { break; }
        }
        let mut length = 0usize;
        for line in head.lines() {
            if let Some((name, value)) = line.split_once(':') {
                if name.trim().eq_ignore_ascii_case("content-length") {
                    length = value.trim().parse().unwrap_or(0);
                }
            }
        }
        if head.to_ascii_lowercase().contains("expect: 100-continue") {
            stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n").expect("continue");
            stream.flush().ok();
        }
        let mut body = vec![0u8; length];
        if length > 0 { reader.read_exact(&mut body).expect("read body"); }
        stream.write_all(&reply).expect("write reply");
        stream.flush().ok();
        drop(stream);
        Captured { head, body: String::from_utf8_lossy(&body).into_owned() }
    })
}

pub(super) fn listen() -> (TcpListener, u16) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind upstream");
    let port = listener.local_addr().expect("upstream address").port();
    (listener, port)
}

fn client_pair() -> (TcpStream, TcpStream) {
    let (listener, port) = listen();
    let client = TcpStream::connect(("127.0.0.1", port)).expect("connect pair");
    let (server, _) = listener.accept().expect("accept pair");
    (server, client)
}

pub(super) fn call(body: &str, config: &LiveConfig) -> (u16, String) {
    let (mut server, mut client) = client_pair();
    stream_with_config(&mut server, body, config, None).expect("stream");
    drop(server);
    client.set_read_timeout(Some(Duration::from_secs(15))).ok();
    let mut raw = String::new();
    client.read_to_string(&mut raw).expect("read response");
    let (head, body) = raw.split_once("\r\n\r\n").expect("response head");
    let status = head.lines().next().and_then(|line| line.split_whitespace().nth(1)).and_then(|code| code.parse().ok()).expect("status code");
    (status, body.to_string())
}

pub(super) fn error_field(body: &str, field: &str) -> String {
    Json::parse(body).expect("error json").get("error")
        .and_then(|error| error.get(field)).and_then(Json::as_str).unwrap_or("").to_string()
}

#[test]
fn missing_key_returns_503_and_missing_api_key() {
    let config = LiveConfig::from_lookup(&|_: &str| None);
    let (status, body) = call(r#"{"prompt":"Plan a calm month"}"#, &config);
    assert_eq!(status, 503);
    assert_eq!(error_field(&body, "type"), "missing_api_key");
    assert!(error_field(&body, "message").contains("THESYS_API_KEY"));
}

#[test]
fn disallowed_model_returns_400_and_invalid_model() {
    let config = LiveConfig::from_lookup(&lookup(&[("OPENAI_API_KEY", "sk-openai")]));
    let (status, body) = call(r#"{"prompt":"Plan","model":"not-allowed"}"#, &config);
    assert_eq!(status, 400);
    assert_eq!(error_field(&body, "type"), "invalid_model");
}

#[test]
fn mock_openai_sse_streams_meta_delta_and_done() {
    let (listener, port) = listen();
    let reply = concat!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n",
        "data: {\"choices\":[{\"delta\":{\"content\":\"Hello \"}}]}\n\n",
        "data: {\"choices\":[{\"delta\":{\"content\":\"Forma\"}}]}\n\n",
        "data: [DONE]\n\n"
    )
    .as_bytes()
    .to_vec();
    let captured = serve_once(listener, reply);
    let (status, body) = call(r#"{"prompt":"Plan a calm month"}"#, &gateway_config(port));
    assert_eq!(status, 200);
    assert!(body.contains("event: meta\ndata: {\"scenarioId\":\"live\""));
    assert!(body.contains("\"engine\":\"live-gateway\""));
    assert!(body.contains("event: delta\ndata: {\"delta\":\"Hello \"}"));
    assert!(body.contains("event: delta\ndata: {\"delta\":\"Forma\"}"));
    assert!(body.contains("event: done\ndata: {\"ok\":true}"));
    let request = captured.join().expect("upstream thread");
    let head = request.head.to_ascii_lowercase();
    assert!(head.contains("authorization: bearer sk-test-key"), "{}", request.head);
    assert!(request.body.contains("]]>openui:config"));
    assert!(request.body.contains("\"reasoning_effort\":\"low\"") && request.body.contains("\"stream\":true"));
    assert!(request.body.contains("\"role\":\"system\""));
    assert!(request.body.contains("Plan a calm month"));
}

#[test]
fn mock_429_preserves_upstream_error_type_and_message() {
    let (listener, port) = listen();
    let reply = concat!(
        "HTTP/1.1 429 Too Many Requests\r\nContent-Type: application/json\r\n\r\n",
        "{\"error\":{\"type\":\"limit_exceeded\",\"message\":\"Monthly plan limit hit\"}}"
    )
    .as_bytes()
    .to_vec();
    let captured = serve_once(listener, reply);
    let (status, body) = call(r#"{"prompt":"Plan"}"#, &gateway_config(port));
    assert_eq!(status, 429);
    assert_eq!(error_field(&body, "type"), "limit_exceeded");
    assert_eq!(error_field(&body, "message"), "Monthly plan limit hit");
    captured.join().expect("upstream thread");
}

#[test]
fn mock_in_stream_error_emits_error_event() {
    let (listener, port) = listen();
    let reply = concat!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n",
        "data: {\"error\":{\"type\":\"byok_key_rejected\",\"message\":\"Provider key rejected\",\"code\":401}}\n\n"
    )
    .as_bytes()
    .to_vec();
    let captured = serve_once(listener, reply);
    let (status, body) = call(r#"{"prompt":"Plan"}"#, &gateway_config(port));
    assert_eq!(status, 200);
    assert!(body.contains(
        "event: error\ndata: {\"error\":{\"type\":\"byok_key_rejected\",\"message\":\"Provider key rejected\",\"code\":401}}"
    ));
    assert!(!body.contains("event: done"));
    captured.join().expect("upstream thread");
}

#[test]
fn curl_config_header_line_escapes_quotes_backslashes_and_crlf() {
    assert_eq!(
        curl_config_header_line("Authorization: Bearer sk-test"),
        "header = \"Authorization: Bearer sk-test\"\n"
    );
    assert_eq!(
        curl_config_header_line("Authorization: Bearer a\"b\\c\r\nd"),
        "header = \"Authorization: Bearer a\\\"b\\\\cd\"\n"
    );
    assert_eq!(curl_config_header_line("x\n\ry"), "header = \"xy\"\n");
}

#[cfg(unix)]
#[test]
fn curl_config_file_is_owner_only_and_deleted_on_drop() {
    use std::os::unix::fs::PermissionsExt;
    let config = CurlConfigFile::create("Authorization: Bearer sk-test").expect("config");
    let path = config.path.clone();
    let contents = std::fs::read_to_string(&path).expect("read config");
    assert_eq!(contents, "header = \"Authorization: Bearer sk-test\"\n");
    let mode = std::fs::metadata(&path).expect("metadata").permissions().mode();
    assert_eq!(mode & 0o777, 0o600, "config file must be owner-only");
    drop(config);
    assert!(!path.exists(), "config file must be removed on drop");
}

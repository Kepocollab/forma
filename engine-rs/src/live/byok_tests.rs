//! Unit + local-mock integration tests for per-request `{ byok }` parity.

use super::tests::{call, error_field, listen, serve_once};
use super::*;

fn sse_ok_reply() -> Vec<u8> {
    concat!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n",
        "data: {\"choices\":[{\"delta\":{\"content\":\"Hello \"}}]}\n\n",
        "data: {\"choices\":[{\"delta\":{\"content\":\"BYOK\"}}]}\n\n",
        "data: [DONE]\n\n"
    )
    .as_bytes()
    .to_vec()
}

#[test]
fn per_request_byok_succeeds_without_server_key_and_keeps_global_ram_untouched() {
    let _guard = runtime::TEST_LOCK.lock().unwrap_or_else(|poison| poison.into_inner());
    runtime::clear_runtime_key();
    let (listener, port) = listen();
    let captured = serve_once(listener, sse_ok_reply());
    let unconfigured = LiveConfig::from_lookup(&|_: &str| None);
    assert!(unconfigured.api_key.is_none());
    let payload = format!(
        r#"{{"prompt":"Plan a calm week","byok":{{"apiKey":"sk-byok-test","provider":"openai-compatible","baseUrl":"http://127.0.0.1:{port}","model":"custom-byok-model"}}}}"#
    );
    let (status, body) = call(&payload, &unconfigured);
    assert_eq!(status, 200, "body: {body}");
    assert!(body.contains("event: meta\ndata: {\"scenarioId\":\"live\""));
    assert!(body.contains("event: delta\ndata: {\"delta\":\"Hello \"}"));
    assert!(body.contains("event: delta\ndata: {\"delta\":\"BYOK\"}"));
    assert!(body.contains("event: done\ndata: {\"ok\":true}"));
    let request = captured.join().expect("upstream thread");
    let head = request.head.to_ascii_lowercase();
    assert!(head.starts_with("post /chat/completions "), "{}", request.head);
    assert!(head.contains("authorization: bearer sk-byok-test"), "{}", request.head);
    assert!(request.body.contains("\"model\":\"custom-byok-model\""), "{}", request.body);
    assert!(!request.body.contains("]]>openui:config"));
    assert!(runtime::get_runtime_key().is_none(), "per-request byok must not mutate global RAM key");
}

#[test]
fn per_request_byok_overrides_server_endpoint_and_api_key() {
    let (listener, port) = listen();
    let captured = serve_once(listener, sse_ok_reply());
    let server = LiveConfig {
        api_key: Some("sk-server-key".to_string()),
        provider: "openai-compatible",
        base_url: "https://api.openai.com/v1".to_string(),
        default_model: "gpt-6-luna".to_string(),
        models: vec!["gpt-6-luna".to_string()],
        source: "env",
    };
    let payload = format!(
        r#"{{"prompt":"Compare two cameras","model":"google/gemini-4-neon-free","byok":{{"apiKey":"sk-byok-override","provider":"openui-gateway","baseUrl":"http://127.0.0.1:{port}","model":"google/gemini-4-neon-free"}}}}"#
    );
    let (status, body) = call(&payload, &server);
    assert_eq!(status, 200, "body: {body}");
    let request = captured.join().expect("upstream thread");
    let head = request.head.to_ascii_lowercase();
    assert!(head.contains("authorization: bearer sk-byok-override"), "{}", request.head);
    assert!(!head.contains("sk-server-key"), "{}", request.head);
    assert!(request.body.contains("\"model\":\"google/gemini-4-neon-free\""));
    assert!(request.body.contains("]]>openui:config"));
}

#[test]
fn per_request_byok_rejects_disallowed_base_urls() {
    let unconfigured = LiveConfig::from_lookup(&|_: &str| None);
    for bad_url in [
        "http://evil.example/v1",
        "file:///etc/passwd",
        "http://localhost.evil.example/v1",
        "ftp://example.com/v1",
    ] {
        let payload = format!(
            r#"{{"prompt":"Plan","byok":{{"apiKey":"sk-byok-test","baseUrl":"{bad_url}"}}}}"#
        );
        let (status, body) = call(&payload, &unconfigured);
        assert_eq!(status, 400, "url {bad_url}: {body}");
        assert_eq!(error_field(&body, "type"), "invalid_base_url", "url {bad_url}");
    }
}

#[test]
fn per_request_byok_validates_api_key_provider_and_null_fallback() {
    let unconfigured = LiveConfig::from_lookup(&|_: &str| None);
    let long_key = "k".repeat(513);
    for body in [
        r#"{"prompt":"Plan","byok":{}}"#.to_string(),
        r#"{"prompt":"Plan","byok":{"apiKey":"   "}}"#.to_string(),
        format!(r#"{{"prompt":"Plan","byok":{{"apiKey":"{long_key}"}}}}"#),
        r#"{"prompt":"Plan","byok":"not-an-object"}"#.to_string(),
    ] {
        let (status, resp) = call(&body, &unconfigured);
        assert_eq!(status, 400, "{body}");
        assert_eq!(error_field(&resp, "type"), "invalid_api_key", "{body}");
    }
    let (status, resp) = call(
        r#"{"prompt":"Plan","byok":{"apiKey":"sk-byok-test","provider":"unknown"}}"#,
        &unconfigured,
    );
    assert_eq!(status, 400);
    assert_eq!(error_field(&resp, "type"), "invalid_provider");
    let (status, resp) = call(r#"{"prompt":"Plan","byok":null}"#, &unconfigured);
    assert_eq!(status, 503);
    assert_eq!(error_field(&resp, "type"), "missing_api_key");
}

#[test]
fn per_request_byok_never_overrides_approved_routes() {
    let server = LiveConfig {
        api_key: Some("sk-server-key".to_string()),
        provider: "openai-compatible",
        base_url: "https://api.openai.com/v1".to_string(),
        default_model: "gpt-4.1-mini".to_string(),
        models: vec!["gpt-4.1-mini".to_string()],
        source: "env",
    };
    let route = Json::parse(&server.status_json())
        .expect("status")
        .get("reviewedRoute")
        .cloned()
        .expect("reviewedRoute");
    let byok = Json::Obj(vec![
        ("apiKey".into(), Json::Str("sk-byok-test".into())),
        ("provider".into(), Json::Str("openai-compatible".into())),
        ("baseUrl".into(), Json::Str("https://api.openai.com/v1".into())),
    ]);
    let approved_field = Json::Obj(vec![
        ("approvedField".into(), Json::Obj(vec![
            ("route".into(), route.clone()),
            ("value".into(), Json::Str("6 ml".into())),
            ("instruction".into(), Json::Str("Write mL".into())),
        ])),
        ("currentCode".into(), Json::Null),
        ("model".into(), Json::Null),
        ("byok".into(), byok.clone()),
    ]).to_json_string();
    let err = prepare(&approved_field, &server).err().expect("reject approvedField + byok");
    assert_eq!((err.0, err.1), (400, "reviewed_request_invalid"));
    let approved_creation = Json::Obj(vec![
        ("approvedCreation".into(), Json::Obj(vec![
            ("route".into(), route),
            ("prompt".into(), Json::Str("Draft a calm guide.".into())),
        ])),
        ("currentCode".into(), Json::Null),
        ("model".into(), Json::Null),
        ("byok".into(), byok),
    ]).to_json_string();
    let err = prepare(&approved_creation, &server).err().expect("reject approvedCreation + byok");
    assert_eq!((err.0, err.1), (409, "reviewed_route_changed"));
}

#[test]
fn byok_custom_model_validation_clip_lines_and_opencode_model_override() {
    let unconfigured = LiveConfig::from_lookup(&|_: &str| None);
    let ok_req = r#"{"prompt":"Plan","model":"vendor/custom-model-v2","byok":{"apiKey":"demo-byok-key","provider":"openai-compatible","baseUrl":"https://api.openai.com/v1"}}"#;
    let (_, upstream, _, _, _, _) = prepare(ok_req, &unconfigured).expect("custom BYOK model accepted");
    assert!(upstream.contains("\"model\":\"vendor/custom-model-v2\""));

    let too_long = "m".repeat(129);
    let long_req = format!(r#"{{"prompt":"Plan","model":"{too_long}","byok":{{"apiKey":"demo-byok-key","provider":"openai-compatible"}}}}"#);
    assert_eq!(prepare(&long_req, &unconfigured).err().map(|e| (e.0, e.1)), Some((400, "invalid_model")));
    let ctrl_req = r#"{"prompt":"Plan","model":"bad\nmodel","byok":{"apiKey":"demo-byok-key","provider":"openai-compatible"}}"#;
    assert_eq!(prepare(ctrl_req, &unconfigured).err().map(|e| (e.0, e.1)), Some((400, "invalid_model")));
    let byok_long = format!(r#"{{"prompt":"Plan","byok":{{"apiKey":"demo-byok-key","provider":"openai-compatible","model":"{too_long}"}}}}"#);
    assert_eq!(prepare(&byok_long, &unconfigured).err().map(|e| (e.0, e.1)), Some((400, "invalid_model")));
    let byok_ctrl = r#"{"prompt":"Plan","byok":{"apiKey":"demo-byok-key","provider":"openai-compatible","model":"bad\nmodel"}}"#;
    assert_eq!(prepare(byok_ctrl, &unconfigured).err().map(|e| (e.0, e.1)), Some((400, "invalid_model")));

    assert_eq!(MAX_CODE_CHARS, 16_000);
    assert_eq!(clip_lines("a = 1\nb = 2\nc = 3", 10), "a = 1");
    assert_eq!(clip_lines("a = 1\nb = 2\nc = 3", 11), "a = 1\nb = 2");
    assert_eq!(clip_lines("nobreaks12345", 8), "nobreaks");

    let oc = LiveConfig::from_lookup(&|k: &str| match k {
        "OPENCODE_API_KEY" => Some("demo-oc".into()),
        "OPENCODE_BASE_URL" => Some("https://api.opencode.ai/v1".into()),
        "OPENUI_MODEL" => Some("custom-oc-model".into()),
        _ => None,
    });
    assert_eq!(oc.default_model, "custom-oc-model");
    assert_eq!(oc.models, vec!["custom-oc-model"]);
}

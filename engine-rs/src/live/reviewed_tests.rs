//! Reviewed-route checks. Credentials and text are fictional.
use super::*;

#[test]
fn reviewed_status_is_safe_and_stable_without_exposing_the_credential() {
    let config = reviewed_fixture();
    let status_text = config.status_json();
    let status = Json::parse(&status_text).expect("status JSON");
    assert_eq!(status.get("supportsApprovedField"), Some(&Json::Bool(true)));
    let route = status.get("reviewedRoute").expect("known public reviewed route");
    assert_eq!(route.get("origin").and_then(Json::as_str), Some("https://api.openai.com"));
    assert_eq!(route.get("provider").and_then(Json::as_str), Some("openai-compatible"));
    assert_eq!(route.get("source").and_then(Json::as_str), Some("env"));
    assert_eq!(route.get("model").and_then(Json::as_str), Some("gpt-4.1-mini"));
    assert!(route.get("revision").and_then(Json::as_str).is_some_and(|token| token.len() >= 20));
    assert!(matches!(route, Json::Obj(fields) if fields.len()==5));
    assert_eq!(config.status_json(), status_text);
    assert!(!status_text.contains(REVIEWED_KEY_A));
}

#[test]
fn reviewed_status_does_not_publish_internal_or_noncanonical_endpoints() {
    for endpoint in [
        "http://127.0.0.1:4321/private",
        "https://tenant-id.example.test/v1",
        "https://api.openai.com/v1/private",
        "https://user:secret@api.openai.com/v1",
        "https://api.openai.com/v1?key=private",
    ] {
        let mut config = reviewed_fixture();
        config.base_url = endpoint.to_owned();
        let raw = config.status_json();
        assert!(!raw.contains("private") && !raw.contains("tenant-id"));
        let values = Json::parse(&raw).expect("status JSON");
        assert_eq!(values.get("available"), Some(&Json::Bool(true)));
        assert!(values.get("reviewedRoute").is_none());
    }
}

#[test]
fn reviewed_route_rejects_rotated_model_credential_source_and_endpoint_before_curl() {
    for change in 0..5 {
        let original = reviewed_fixture();
        let approved = status_route_or_baseline(&original);
        let mut selected = reviewed_fixture();
        match change {
            0 => selected.api_key = Some(REVIEWED_KEY_B.to_owned()),
            1 => selected.source = "session",
            2 => selected.base_url = "https://api.openai.com/v1/other".to_owned(),
            3 => selected.default_model = "gpt-4.1".to_owned(),
            _ => selected.api_key = None,
        }
        let (status, code, _) = prepare(&reviewed_body(approved, None), &selected).err().expect("must reject before curl");
        assert_eq!((status, code), (409, "reviewed_route_changed"));
    }
}

#[test]
fn reviewed_requests_never_accept_browser_byok_or_unreviewed_context() {
    for (key, extra_value) in [
        ("currentCode", Json::Str("UNAPPROVED_CODE".to_owned())),
        ("liveState", Json::parse(r#"{"other":"UNAPPROVED_STATE"}"#).unwrap()),
        ("history", Json::parse(r#"[{"role":"user","content":"UNAPPROVED_HISTORY"}]"#).unwrap()),
        ("byok", Json::parse(r#"{"apiKey":"fake-browser-token","baseUrl":"https://api.openai.com/v1"}"#).unwrap()),
        ("model", Json::Str("gpt-4.1".to_owned())),
        ("mode", Json::Str("patch".to_owned())),
        ("prompt", Json::Str(r#"{"value":"6 ml","instruction":"Polish","context":"UNAPPROVED_CONTEXT"}"#.to_owned())),
        ("prompt", Json::Str("An arbitrary prompt with a whole workspace.".to_owned())),
    ] {
        let config = reviewed_fixture();
        let route = status_route_or_baseline(&config);
        let (status, code, _) = prepare(&reviewed_body(route, Some((key, extra_value))), &config).err().expect("must reject before curl");
        assert_eq!((status, code), (400, "reviewed_request_invalid"));
    }
}

#[test]
fn reviewed_prepare_uses_a_dedicated_prompt_and_no_context() {
    let config = reviewed_fixture();
    let approved = status_route_or_baseline(&config);
    let (authorization, raw, title, scenario, reviewed, _) = prepare(&reviewed_body(approved, None), &config).expect("reviewed request");
    assert_eq!(reviewed, Some(reviewed::Kind::Field));
    assert_eq!(authorization, format!("Authorization: Bearer {REVIEWED_KEY_A}"));
    let upstream = Json::parse(&raw).expect("provider request JSON");
    assert_eq!(upstream.get("model").and_then(Json::as_str), Some("gpt-4.1-mini"));
    let Some(Json::Arr(messages)) = upstream.get("messages") else { panic!("expected messages"); };
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0].get("role").and_then(Json::as_str), Some("system"));
    let system = messages[0].get("content").and_then(Json::as_str).expect("edit-only system");
    assert!(system.contains("SurfaceHeader"));
    assert!(!system.contains("ProjectPlan") && !system.contains("6 ml"));
    assert_eq!(messages[1].get("role").and_then(Json::as_str), Some("user"));
    let user = messages[1].get("content").and_then(Json::as_str).expect("approved user fields");
    assert_eq!(Json::parse(user).unwrap(), Json::parse(REVIEWED_INPUT).unwrap());
    assert!(!title.contains("indigo") && !title.contains("instruction") && !scenario.contains("indigo"));
}

#[test]
fn reviewed_stream_never_reports_a_truncated_literal_as_success() {
    let delta = format!("data: {}\n\n", Json::Obj(vec![("choices".into(), Json::Arr(vec![Json::Obj(vec![
        ("delta".into(), Json::Obj(vec![("content".into(), Json::Str("root = Surface([result])\nresult = SurfaceHeader(\"6 mL\")".to_owned()))])),
        ("finish_reason".into(), Json::Str("length".to_owned())),
    ])]))]).to_json_string());
    let mut lost = Vec::new();
    response::relay_reviewed(&mut delta.as_bytes(), &mut lost).unwrap();
    let lost = String::from_utf8(lost).unwrap();
    assert!(lost.contains("event: error") && !lost.contains("event: done"));
    let mut forced_done = Vec::new();
    let input = format!("{delta}data: [DONE]\n\n");
    response::relay_reviewed(&mut input.as_bytes(), &mut forced_done).unwrap();
    let forced_done = String::from_utf8(forced_done).unwrap();
    assert!(forced_done.contains("event: error") && !forced_done.contains("event: done"));
}

const REVIEWED_INPUT: &str = r#"{"value":"6 ml « indigo »","instruction":"Écris mL sans changer le nombre."}"#;
const REVIEWED_KEY_A: &str = concat!("sk-", "fixture-a-84203a562fe78456c73018b232ae6d40");
const REVIEWED_KEY_B: &str = concat!("sk-", "fixture-b-8bb43268a28624a019bd732add33c767");

fn reviewed_fixture() -> LiveConfig {
    LiveConfig {
        api_key: Some(REVIEWED_KEY_A.to_owned()),
        provider: "openai-compatible",
        base_url: "https://api.openai.com/v1".into(),
        default_model: "gpt-4.1-mini".into(),
        models: vec!["gpt-4.1-mini".into()],
        source: "env",
    }
}

fn status_route_or_baseline(config: &LiveConfig) -> Json {
    Json::parse(&config.status_json()).expect("status JSON").get("reviewedRoute").cloned().unwrap_or_else(||
        Json::parse(r#"{"origin":"https://api.openai.com","provider":"openai-compatible","source":"env","model":"gpt-4.1-mini","revision":"synthetic-revision-before-implementation"}"#).unwrap())
}

fn reviewed_body(route: Json, alternative: Option<(&str, Json)>) -> String {
    let Json::Obj(mut approved) = Json::parse(REVIEWED_INPUT).expect("fixture") else { panic!("source text"); };
    approved.push(("route".into(), route));
    let mut fields = vec![
        ("approvedField".to_owned(), Json::Obj(approved)),
        ("currentCode".to_owned(), Json::Null),
        ("model".to_owned(), Json::Null),
    ];
    if let Some((key, value)) = alternative {
        if let Some(field) = fields.iter_mut().find(|(name, _)| name == key) {
            field.1 = value;
        } else {
            fields.push((key.to_string(), value));
        }
    }
    Json::Obj(fields).to_json_string()
}

#[test]
fn reviewed_status_stays_valid_for_the_exact_config_after_another_status_lookup() {
    let original = reviewed_fixture();
    let approved = status_route_or_baseline(&original);
    let mut unrelated = reviewed_fixture();
    unrelated.api_key = Some(REVIEWED_KEY_B.to_owned());
    let _ = unrelated.status_json();
    assert_eq!(status_route_or_baseline(&original), approved);
    assert!(prepare(&reviewed_body(approved, None), &original).is_ok());
}

#[test]
fn reviewed_payload_without_an_approval_does_not_use_ordinary_generation() {
    let config = reviewed_fixture();
    for prompt in [
        REVIEWED_INPUT.to_owned(),
        format!("Rewrite exactly one selected plain-text field.\n{REVIEWED_INPUT}"),
    ] {
        let body = Json::Obj(vec![("prompt".into(), Json::Str(prompt))]).to_json_string();
        let (status, kind, _) = prepare(&body, &config).err().expect("no provider call for an unreviewed field");
        assert_eq!((status, kind), (400, "reviewed_request_invalid"));
    }
}

#[test]
fn reviewed_field_never_forwards_a_valid_legacy_request_at_the_root() {
    let config = reviewed_fixture();
    let legacy = Json::Obj(vec![
        ("reviewedRoute".into(), status_route_or_baseline(&config)),
        ("prompt".into(), Json::Str(REVIEWED_INPUT.to_owned())),
        ("currentCode".into(), Json::Null),
        ("model".into(), Json::Null),
    ]).to_json_string();
    let (status, kind, _) = prepare(&legacy, &config).err().expect("legacy field must not open the provider");
    assert_eq!((status, kind), (400, "reviewed_request_invalid"));
}

#[test]
fn reviewed_field_refuses_invalid_or_extra_information_inside_the_approved_field() {
    let config = reviewed_fixture();
    let approved = status_route_or_baseline(&config);
    for (key, text) in [
        ("context", "UNAPPROVED_NEIGHBOUR".to_owned()),
        ("value", "a".repeat(481)),
        ("instruction", "\0".to_owned()),
    ] {
        let raw = reviewed_body(approved.clone(), None);
        let Json::Obj(mut body) = Json::parse(&raw).expect("request") else { panic!("body"); };
        let Some((_, Json::Obj(fields))) = body.iter_mut().find(|(name, _)| name == "approvedField") else { panic!("field"); };
        if let Some(field) = fields.iter_mut().find(|(name, _)| name == key) { field.1 = Json::Str(text); }
        else { fields.push((key.into(), Json::Str(text))); }
        let (status, kind, _) = prepare(&Json::Obj(body).to_json_string(), &config).err().expect("invalid field");
        assert_eq!((status, kind), (400, "reviewed_request_invalid"));
    }
}
